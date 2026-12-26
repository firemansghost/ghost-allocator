/**
 * GhostRegime Engine
 * Main orchestration for replay and computed modes
 */

import { scheduledWindowFailure } from './windowIntegrity';
import { recordWindowShadow } from './windowShadow';
import { formatISO, parseISO, isBefore } from 'date-fns';
import type {
  GhostRegimeRow,
  GhostRegimeServeMetadata,
  GhostRegimeSessionStatus,
  MarketDataPoint,
  SatelliteData,
  RegimeType,
  SignalReceipt,
} from './types';
import {
  CUTOVER_DATE_UTC,
  MARKET_SYMBOLS,
  MODEL_VERSION,
  TIEBREAK_RULE,
  GHOSTREGIME_MARKET_FETCH_CALENDAR_DAYS,
} from './config';
import { loadReplayHistory } from './replayLoader';
import { defaultMarketDataProvider } from './marketData';
import { computeOptionBVotes, classifyRegime, mapToRiskRegime, applyStressOverride } from './regimeCore';
import {
  processSatellites,
  resolveSatelliteData,
  ACTIVE_SATELLITE_CONFIGS,
  DefaultSatelliteDataProvider,
  satelliteReceiptPresentation,
  type SatelliteConfig,
} from './satellites';
import { computeAllVamsStates, computeVamsScore } from './vams';
import { computeAllocations } from './allocations';
import { detectFlipWatch, priorUniqueTradingRegime } from './flipWatch';
import { getStorageAdapter, scheduledHistoryBlocksPersist } from './persistence';
import {
  getDataForSymbol,
  calculateTR,
  calculateRatioTR,
  computeAsofDate,
  hasSufficientData,
  getLastNObservations,
  TR_21,
  TR_63,
} from './dataWindows';
import type { RiskAxis, InflAxis } from './types';
import {
  checkCoreSymbolStatus,
  GHOSTREGIME_HISTORY_REQUIREMENTS,
  formatStaleHistoryHumanSummary,
} from './diagnostics';
import type { ProviderDiagnostics } from './marketData';
import { attachServeMetadata } from './serveMetadata';
import { getPersistSnapshotRejection } from './persistGate';
import {
  evaluateScheduledRefreshPreflight,
  isPersistedRowSchemaOutdated,
} from './scheduledRefresh';
import {
  filterMarketDataOnOrBeforeSession,
  persistedSnapshotIdentity,
  formatTargetSessionDate,
  marketPointDateKey,
  targetSessionInclusiveEnd,
  validateTargetSessionCompleteness,
  wouldSkipHistoryAppend,
} from './targetSession';

/** Structured fields attached to stale rows and NOT_READY errors for observability */
function buildStaleObservationPayload(
  diagnostics: ReturnType<typeof checkCoreSymbolStatus>,
  providerDiagnostics: ProviderDiagnostics,
  asofDate: Date | null,
  fetchStart: Date,
  fetchEnd: Date,
  staleReason: string
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    history_requirements: { ...GHOSTREGIME_HISTORY_REQUIREMENTS },
    provider_diagnostics: providerDiagnostics,
    market_asof_date: asofDate ? formatTargetSessionDate(asofDate) : null,
    fetch_window: {
      start: marketPointDateKey(fetchStart),
      end: marketPointDateKey(fetchEnd),
    },
  };
  if (staleReason === 'INSUFFICIENT_HISTORY' || staleReason === 'MISSING_CORE_SERIES') {
    base.stale_detail = formatStaleHistoryHumanSummary(
      staleReason,
      diagnostics,
      providerDiagnostics
    );
  } else if (staleReason === 'MARKET_DATA_UNAVAILABLE') {
    base.stale_detail =
      'No market rows returned for the configured fetch window (see core_symbol_status and provider_diagnostics).';
  } else if (staleReason === 'MISSING_TIEBREAK_INPUT') {
    base.stale_detail =
      'Inflation tie-break requires PDBC (or DBC proxy) data at as-of; see core_symbol_status and provider_diagnostics.';
  }
  return base;
}

/**
 * Compute GhostRegime for a specific date (asof_date)
 */
export async function computeGhostRegime(
  asofDate: Date,
  marketData: MarketDataPoint[],
  satelliteData: SatelliteData[],
  previousRegime: RegimeType | null = null,
  runDateUtc?: Date
): Promise<GhostRegimeRow> {
  // Check if asof_date is before/at cutover (should use replay, but this is computed mode)
  const cutoverDate = CUTOVER_DATE_UTC;
  if (isBefore(asofDate, cutoverDate) || asofDate.getTime() === cutoverDate.getTime()) {
    // This shouldn't happen in computed mode, but handle gracefully
    throw new Error('Date is at or before cutover - use replay mode');
  }

  // Compute Option B votes with asof_date
  // Note: includeDebug is passed from getGhostRegimeToday via computeGhostRegime parameter
  const includeDebug = (runDateUtc as any)?._includeDebug || false;
  const proxyUsed = (runDateUtc as any)?._proxyUsed;
  const votes = computeOptionBVotes(marketData, asofDate, includeDebug, proxyUsed);
  // Capture pre-tiebreak scores (risk tie-breaker is applied in computeOptionBVotes)
  // If tie-breaker was used, pre-tiebreak score was 0
  const riskTotalScorePreTiebreak = votes.risk_tiebreaker_used ? 0 : votes.risk_score;
  let riskScore = votes.risk_score;
  let inflCoreScore = votes.infl_score;
  
  // Determine risk_axis and infl_axis
  const riskAxis: RiskAxis = riskScore > 0 ? 'RiskOn' : 'RiskOff';
  const inflAxis: InflAxis = inflCoreScore > 0 ? 'Inflation' : 'Disinflation';

  // Process active score-fed satellites only (R5B: P2 Commodity/PDBC TR21 is catalog-only)
  const inflSatScore = processSatellites(satelliteData, ACTIVE_SATELLITE_CONFIGS, asofDate);
  const inflTotalScorePreTiebreak = inflCoreScore + inflSatScore;
  
  // Tie-breaker for inflation: if infl_total_score_pre_tiebreak == 0, use sign of TR_21(PDBC)
  let inflTotalScore = inflTotalScorePreTiebreak;
  let inflTiebreakerUsed = false;
  let inflTiebreakDetail: any = undefined;
  let inflTiebreakReceipt: SignalReceipt | undefined;
  
  if (inflTotalScorePreTiebreak === 0) {
    // Tie-breaker: use sign of TR_21(PDBC). Horizon, GTE_ZERO, and fail-closed unchanged.
    const pdbcData = getDataForSymbol(marketData, MARKET_SYMBOLS.PDBC);
    const filteredPdbcData = asofDate ? pdbcData.filter(d => d.date <= asofDate) : pdbcData;
    
    // Truthful series: native PDBC, or DBC when that authorized proxy was used
    const pdbcProxy = proxyUsed?.[MARKET_SYMBOLS.PDBC];
    const seriesUsed = pdbcProxy || MARKET_SYMBOLS.PDBC;
    
    if (filteredPdbcData.length >= TR_21) {
      // Get window for TR_21 calculation
      const window = getLastNObservations(filteredPdbcData, TR_21);
      if (window.length < 2) {
        throw new Error('MISSING_TIEBREAK_INPUT');
      }
      
      const first = window[0];
      const last = window[window.length - 1];
      
      if (first.close === 0) {
        throw new Error('MISSING_TIEBREAK_INPUT');
      }
      
      const pdbcTR21 = (last.close - first.close) / first.close;
      
      // Ensure TR_21 is actually computed (not silently 0 due to missing data)
      const validDataPoints = filteredPdbcData.filter(d => d.close > 0 && !isNaN(d.close));
      if (validDataPoints.length >= TR_21 && !isNaN(pdbcTR21) && isFinite(pdbcTR21)) {
        // Apply tie-break rule (GTE_ZERO or GT_ZERO)
        const isInflationary = TIEBREAK_RULE === 'GT_ZERO' ? pdbcTR21 > 0 : pdbcTR21 >= 0;
        inflTotalScore = isInflationary ? 1 : -1;
        inflTiebreakerUsed = true;

        inflTiebreakReceipt = {
          key: 'infl_tiebreak',
          label: `Inflation tie-breaker (${seriesUsed} TR21)`,
          vote: inflTotalScore,
          direction: inflTotalScore > 0 ? 'Inflation' : 'Disinflation',
          note: `Tie-breaker applied; source: ${seriesUsed} TR21; rule: ${TIEBREAK_RULE}`,
        };
        
        if (includeDebug && votes.debug_votes) {
          inflTiebreakDetail = {
            reason: 'score_zero',
            input_value: pdbcTR21, // Full precision
            input_value_display: pdbcTR21.toFixed(6), // Rounded to 6 decimals
            input_sign: isInflationary ? 1 : -1,
            series_used: seriesUsed,
            window: TR_21,
            start_date: marketPointDateKey(first.date),
            end_date: marketPointDateKey(last.date),
            start_close: first.close,
            end_close: last.close,
            computed_from: 'close_to_close',
            tie_rule: TIEBREAK_RULE,
          };
          votes.debug_votes.inflation.tiebreak = inflTiebreakDetail;
        }
      } else {
        // Insufficient valid data for tie-break - mark as stale
        throw new Error('MISSING_TIEBREAK_INPUT');
      }
    } else {
      // Insufficient data for tie-break - mark as stale
      throw new Error('MISSING_TIEBREAK_INPUT');
    }
  } else if (includeDebug && votes.debug_votes) {
    inflTiebreakDetail = { reason: 'not_applicable' };
    votes.debug_votes.inflation.tiebreak = inflTiebreakDetail;
  }
  
  // Update infl_axis after satellites and tie-breaker
  const finalInflAxis: InflAxis = inflTotalScore > 0 ? 'Inflation' : 'Disinflation';

  // Classify regime
  let regime = classifyRegime(riskScore, inflTotalScore);
  let riskRegime = mapToRiskRegime(regime);

  // Apply stress override
  const vixData = getDataForSymbol(marketData, MARKET_SYMBOLS.VIX);
  const hygData = getDataForSymbol(marketData, MARKET_SYMBOLS.HYG);
  const iefData = getDataForSymbol(marketData, MARKET_SYMBOLS.IEF);
  
  // Filter to asof_date
  let filteredVixData = vixData;
  let filteredHygData = hygData;
  let filteredIefData = iefData;
  if (asofDate) {
    filteredVixData = vixData.filter(d => d.date <= asofDate);
    filteredHygData = hygData.filter(d => d.date <= asofDate);
    filteredIefData = iefData.filter(d => d.date <= asofDate);
  }
  
  if (filteredVixData.length > 0 && filteredHygData.length >= TR_63 && filteredIefData.length >= TR_63) {
    const latestVix = filteredVixData[filteredVixData.length - 1].close;
    const hygIefRatio = calculateRatioTR(filteredHygData, filteredIefData, TR_63, asofDate);
    riskRegime = applyStressOverride(latestVix, hygIefRatio, riskRegime);
    
    // Reclassify if risk regime changed
    if (riskRegime === 'RISK OFF' && (regime === 'GOLDILOCKS' || regime === 'REFLATION')) {
      regime = inflTotalScore > 0 ? 'INFLATION' : 'DEFLATION';
    }
  }

  // Compute VAMS states with asof_date
  const vamsStates = computeAllVamsStates(marketData, MARKET_SYMBOLS.BTC_USD, asofDate);
  const stocksVamsScore = computeVamsScore(marketData, 'SPY', asofDate);
  const goldVamsScore = computeVamsScore(marketData, 'GLD', asofDate);
  const btcVamsScore = computeVamsScore(marketData, MARKET_SYMBOLS.BTC_USD, asofDate);

  // Compute allocations
  const allocations = computeAllocations(regime, vamsStates);

  // Flip Watch is transition telemetry only — after regime, VAMS, and allocations.
  // It does not delay, gate, or alter the classified regime or allocations.
  const flipWatchStatus = detectFlipWatch(
    regime,
    previousRegime,
    riskScore,
    inflTotalScore
  );

  // Build signal receipts (metadata only, for transparency/education)
  // Start with core receipts from votes
  const riskReceipts: SignalReceipt[] = votes.risk_receipts ? [...votes.risk_receipts] : [];
  const inflationReceipts: SignalReceipt[] = votes.inflation_receipts ? [...votes.inflation_receipts] : [];
  
  // Add satellite receipts to inflation
  const satelliteReceipts = buildSatelliteReceipts(satelliteData, ACTIVE_SATELLITE_CONFIGS, asofDate);
  inflationReceipts.push(...satelliteReceipts);
  
  // Ordinary P3 provenance: emit whenever the tie-break actually ran (not debug-gated)
  if (inflTiebreakerUsed && inflTiebreakReceipt) {
    inflationReceipts.push(inflTiebreakReceipt);
  }

  // Build row
  const row: GhostRegimeRow = {
    date: formatTargetSessionDate(asofDate),
    run_date_utc: marketPointDateKey(runDateUtc ?? new Date()),
    regime,
    risk_regime: riskRegime,
    risk_score: riskScore,
    infl_score: inflTotalScore,
    infl_core_score: inflCoreScore,
    infl_sat_score: inflSatScore,
    infl_total_score_pre_tiebreak: inflTotalScorePreTiebreak,
    risk_total_score_pre_tiebreak: riskTotalScorePreTiebreak,
    risk_axis: riskAxis,
    infl_axis: finalInflAxis,
    risk_tiebreaker_used: votes.risk_tiebreaker_used,
    infl_tiebreaker_used: inflTiebreakerUsed,
    stocks_vams_state: vamsStates.stocks,
    gold_vams_state: vamsStates.gold,
    btc_vams_state: vamsStates.btc,
    stocks_vams_score: stocksVamsScore,
    gold_vams_score: goldVamsScore,
    btc_vams_score: btcVamsScore,
    stocks_target: allocations.stocks_target,
    gold_target: allocations.gold_target,
    btc_target: allocations.btc_target,
    stocks_scale: allocations.stocks_scale,
    gold_scale: allocations.gold_scale,
    btc_scale: allocations.btc_scale,
    stocks_actual: allocations.stocks_actual,
    gold_actual: allocations.gold_actual,
    btc_actual: allocations.btc_actual,
    cash: allocations.cash,
    flip_watch_status: flipWatchStatus,
    source: 'computed',
    stale: false,
    risk_receipts: riskReceipts,
    inflation_receipts: inflationReceipts,
  };

  // Add debug votes if requested
  if (includeDebug && votes.debug_votes) {
    row.debug_votes = {
      risk: votes.debug_votes.risk,
      inflation: votes.debug_votes.inflation,
      infl_total_score_pre_tiebreak: inflTotalScorePreTiebreak,
    } as any; // Type assertion needed due to structure differences
  }

  return row;
}

/**
 * Build satellite receipts for inflation axis
 * Processes satellites individually to get per-signal contributions
 */
function buildSatelliteReceipts(
  satelliteData: SatelliteData[],
  satelliteConfigs: SatelliteConfig[],
  asofDate: Date
): SignalReceipt[] {
  const receipts: SignalReceipt[] = [];

  for (const config of satelliteConfigs) {
    const data = satelliteData.find((d) => d.series === config.series);
    if (!data) continue;

    // Check TTL
    if (data.age_days > config.ttl_days) {
      continue; // Expired
    }

    // Calculate raw vote (same logic as processSatellites)
    let rawVote = 0;
    const threshold = config.thresholds;

    if (config.signal_definition.includes('tr_')) {
      if (threshold.inflation_vote_gte !== undefined && data.value >= threshold.inflation_vote_gte) {
        rawVote = 1;
      } else if (
        threshold.disinflation_vote_lte !== undefined &&
        data.value <= threshold.disinflation_vote_lte
      ) {
        rawVote = -1;
      }
    } else if (config.signal_definition.includes('level_index')) {
      if (threshold.inflation_vote_gte !== undefined && data.value >= threshold.inflation_vote_gte) {
        rawVote = 1;
      } else if (
        threshold.disinflation_vote_lte !== undefined &&
        data.value <= threshold.disinflation_vote_lte
      ) {
        rawVote = -1;
      }
    } else if (config.signal_definition.includes('delta_') || config.signal_definition.includes('_pp')) {
      if (threshold.inflation_vote_gte_pp !== undefined && data.value >= threshold.inflation_vote_gte_pp) {
        rawVote = 1;
      } else if (
        threshold.disinflation_vote_lte_pp !== undefined &&
        data.value <= threshold.disinflation_vote_lte_pp
      ) {
        rawVote = -1;
      }
    }

    // Apply decay formula: effective_vote = raw_vote * vote_weight * (0.5 ^ (age_days / half_life_days))
    const decayFactor = Math.pow(0.5, data.age_days / config.half_life_days);
    const effectiveVote = rawVote * config.vote_weight * decayFactor;

    // Only include if non-zero
    if (effectiveVote !== 0) {
      const presentation = satelliteReceiptPresentation(config, data);
      receipts.push({
        key: `satellite_${config.series.replace(/\s+/g, '_').toLowerCase()}`,
        label: presentation.label,
        vote: effectiveVote, // Fractional vote (after decay)
        direction: effectiveVote > 0 ? 'Inflation' : 'Disinflation',
        note: presentation.note,
      });
    }
  }

  return receipts;
}

/**
 * Get GhostRegime for today
 */
export async function getGhostRegimeToday(
  includeDebug: boolean = false,
  force: boolean = false,
  scheduledRefresh: boolean = false
): Promise<GhostRegimeRow> {
  const runDateUtc = new Date();
  const runDateKey = marketPointDateKey(runDateUtc);
  const cutoverDate = CUTOVER_DATE_UTC;

  // Check if run date is before/at cutover - use replay
  if (isBefore(runDateUtc, cutoverDate) || runDateUtc.getTime() === cutoverDate.getTime()) {
    const replayHistory = loadReplayHistory();
    const todayRow = replayHistory.find((r) => r.date === runDateKey);
    if (todayRow) {
      return attachServeMetadata(todayRow, {
        runDateUtc,
        force,
        refresh_outcome: 'replay_cutover',
        persisted_snapshot_preserved: true,
      });
    }
  }

  // Try to read from storage first
  const storage = getStorageAdapter();
  // Scheduled publication uses strict tip reads (missing ≠ read failure).
  // Public / force / debug keep permissive readLatest to avoid contract churn.
  let latest: GhostRegimeRow | null;
  if (scheduledRefresh && !includeDebug && !force) {
    const tip = await storage.readLatestStrict();
    if (tip.status === 'error') {
      const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
        diagnostics?: Record<string, unknown>;
      };
      notReadyError.diagnostics = {
        stale_reason: 'STORAGE_LATEST_READ_FAILED',
        storage_read_reason: tip.reason,
        asof_date_attempted: null,
      };
      throw notReadyError;
    }
    latest = tip.status === 'ok' ? tip.row : null;
  } else {
    latest = await storage.readLatest();
  }

  // R2: ordinary public read is persisted-state only — never a refresh trigger
  if (!includeDebug && !force && !scheduledRefresh) {
    if (latest) {
      return attachServeMetadata(
        {
          ...latest,
          run_date_utc: runDateKey,
          data_source: 'persisted',
          engine_version: MODEL_VERSION,
          build_commit:
            process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown',
        },
        {
          runDateUtc,
          force: false,
          refresh_outcome: 'served_persisted_snapshot',
          persisted_snapshot_preserved: true,
        }
      );
    }
    const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
      diagnostics?: Record<string, unknown>;
    };
    notReadyError.diagnostics = {
      stale_reason: 'NO_PERSISTED_SNAPSHOT',
      asof_date_attempted: null,
    };
    throw notReadyError;
  }

  // Scheduled cron: session-aware preflight (completed US equity session, not 4-day age gate)
  let scheduledTargetSession: string | null = null;
  let scheduledAllowSameDateRecovery = false;
  if (scheduledRefresh && !includeDebug && !force) {
    const preflight = evaluateScheduledRefreshPreflight(latest, runDateUtc);
    scheduledTargetSession = preflight.eligibleSessionDate ?? null;
    scheduledAllowSameDateRecovery = preflight.allowSameDateRecovery === true;

    if (preflight.failClosedWithoutFetch) {
      const staleReason =
        preflight.denyReason === 'future_dated_persisted'
          ? 'FUTURE_DATED_PERSISTED'
          : preflight.denyReason === 'calendar_unsupported'
            ? 'CALENDAR_UNSUPPORTED'
            : preflight.denyReason === 'invalid_persisted_date'
              ? 'INVALID_PERSISTED_DATE'
              : preflight.denyReason === 'no_eligible_session'
                ? 'NO_ELIGIBLE_SESSION'
                : 'SCHEDULED_PREFLIGHT_FAIL_CLOSED';

      if (latest) {
        return attachServeMetadata(
          {
            ...latest,
            run_date_utc: runDateKey,
            data_source: 'persisted',
            stale: true,
            stale_reason: staleReason,
            engine_version: MODEL_VERSION,
            build_commit:
              process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown',
          },
          {
            runDateUtc,
            force: false,
            scheduled: true,
            refresh_outcome: 'scheduled_stale_carry_forward',
            persisted_snapshot_preserved: true,
            stale_reason: staleReason,
            latest_eligible_session: preflight.eligibleSessionDate ?? null,
            session_status: preflight.sessionStatus as GhostRegimeSessionStatus | undefined,
          }
        );
      }

      const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
        diagnostics?: Record<string, unknown>;
      };
      notReadyError.diagnostics = {
        stale_reason: staleReason,
        asof_date_attempted: preflight.eligibleSessionDate ?? null,
        scheduled_preflight_deny: preflight.denyReason,
      };
      throw notReadyError;
    }

    if (preflight.shouldSkipFetch && latest) {
      return attachServeMetadata(
        {
          ...latest,
          run_date_utc: runDateKey,
          data_source: 'persisted',
          engine_version: MODEL_VERSION,
          build_commit:
            process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown',
        },
        {
          runDateUtc,
          force: false,
          scheduled: true,
          refresh_outcome: 'scheduled_served_persisted_no_fetch',
          persisted_snapshot_preserved: true,
          latest_eligible_session: preflight.eligibleSessionDate ?? null,
          session_status: preflight.sessionStatus as GhostRegimeSessionStatus | undefined,
        }
      );
    }

    // All scheduled computation paths require an explicitly resolved eligible session.
    if (!scheduledTargetSession) {
      if (latest) {
        return attachServeMetadata(
          {
            ...latest,
            run_date_utc: runDateKey,
            data_source: 'persisted',
            stale: true,
            stale_reason: 'NO_ELIGIBLE_SESSION',
            engine_version: MODEL_VERSION,
            build_commit:
              process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown',
          },
          {
            runDateUtc,
            force: false,
            scheduled: true,
            refresh_outcome: 'scheduled_stale_carry_forward',
            persisted_snapshot_preserved: true,
            stale_reason: 'NO_ELIGIBLE_SESSION',
            latest_eligible_session: null,
            session_status: 'no_eligible_session',
          }
        );
      }
      const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
        diagnostics?: Record<string, unknown>;
      };
      notReadyError.diagnostics = {
        stale_reason: 'NO_ELIGIBLE_SESSION',
        asof_date_attempted: null,
      };
      throw notReadyError;
    }
  }

  // Core symbols for diagnostics
  const coreSymbols = [
    MARKET_SYMBOLS.SPY,
    MARKET_SYMBOLS.HYG,
    MARKET_SYMBOLS.IEF,
    MARKET_SYMBOLS.EEM,
    MARKET_SYMBOLS.PDBC,
    MARKET_SYMBOLS.TIP, // TIP needed for TIP/IEF ratio
    MARKET_SYMBOLS.TLT,
    MARKET_SYMBOLS.UUP,
    MARKET_SYMBOLS.VIX,
  ];

  // First compute-attempt context for the outer catch — never refetch just to rebuild diagnostics
  let firstFetchStart: Date | undefined;
  let firstFetchEnd: Date | undefined;
  let writesCompleted = false;
  // A thrown write can still have reached storage. Track acknowledgements, never infer rollback.
  let pendingWrite: 'LATEST_WRITE_UNCONFIRMED' | 'HISTORY_APPEND_UNCONFIRMED' |
    'METADATA_WRITE_UNCONFIRMED' | undefined;
  let firstMarketData: MarketDataPoint[] | undefined;
  let firstProviderDiagnostics: ProviderDiagnostics | undefined;
  let firstAsofDate: Date | null | undefined;
  let firstDiagnostics: ReturnType<typeof checkCoreSymbolStatus> | undefined;

  // Compute for today
  try {
    // Fetch market data - need at least 400 trading days for VAMS (TR_252 + vol_63)
    // 400 trading days ≈ 1.6 years, so fetch 600 calendar days to ensure coverage
    const endDate = new Date();
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - GHOSTREGIME_MARKET_FETCH_CALENDAR_DAYS);
    firstFetchStart = startDate;
    firstFetchEnd = endDate;

    const allSymbols = Object.values(MARKET_SYMBOLS);
    let marketData = await defaultMarketDataProvider.getHistoricalPrices(
      allSymbols,
      startDate,
      endDate,
      scheduledTargetSession ?? undefined
    );
    firstMarketData = marketData;

    // Get provider diagnostics (resolved IDs, errors)
    const providerDiagnostics = defaultMarketDataProvider.getDiagnostics();
    firstProviderDiagnostics = providerDiagnostics;

    if (marketData.length === 0) {
      // Return stale data if available, or 503
      if (latest) {
        // Build diagnostics even with no data
        const diagnostics = checkCoreSymbolStatus(marketData, null, providerDiagnostics);
        return attachServeMetadata(
          {
            ...latest,
            run_date_utc: runDateKey,
            stale: true,
            stale_reason: 'MARKET_DATA_UNAVAILABLE',
            missing_core_symbols: diagnostics.missingSymbols.length > 0 ? diagnostics.missingSymbols : coreSymbols,
            core_symbol_status: diagnostics.status,
            ...buildStaleObservationPayload(
              diagnostics,
              providerDiagnostics,
              null,
              startDate,
              endDate,
              'MARKET_DATA_UNAVAILABLE'
            ),
          },
          {
            runDateUtc,
            force,
            refresh_outcome: 'market_data_unavailable_carry_forward',
            persisted_snapshot_preserved: true,
            stale_reason: 'MARKET_DATA_UNAVAILABLE',
            providerDiagnostics,
          }
        );
      }
      // No latest available - throw error with diagnostics attached
      const diagnostics = checkCoreSymbolStatus(marketData, null, providerDiagnostics);
      const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
        diagnostics?: Record<string, unknown>;
      };
      notReadyError.diagnostics = {
        asof_date_attempted: null,
        missing_core_symbols: diagnostics.missingSymbols.length > 0 ? diagnostics.missingSymbols : coreSymbols,
        core_symbol_status: diagnostics.status,
        ...buildStaleObservationPayload(
          diagnostics,
          providerDiagnostics,
          null,
          startDate,
          endDate,
          'MARKET_DATA_UNAVAILABLE'
        ),
      };
      throw notReadyError;
    }

    // Compute asof_date as minimum of last available dates across core instruments
    let asofDate = computeAsofDate(marketData, coreSymbols);
    firstAsofDate = asofDate;
    
    // Check core symbol status and build diagnostics
    let diagnostics = checkCoreSymbolStatus(marketData, asofDate, providerDiagnostics);
    firstDiagnostics = diagnostics;
    
    // VAMS history check is now handled in checkCoreSymbolStatus (requires ≥400 obs)
    
    if (!asofDate || !diagnostics.allOk) {
      // Missing or insufficient core/VAMS data - return last persisted row with diagnostics
      if (latest) {
        const staleReason = !asofDate 
          ? 'MISSING_CORE_SERIES' 
          : 'INSUFFICIENT_HISTORY';
        return attachServeMetadata(
          {
            ...latest,
            run_date_utc: runDateKey,
            stale: true,
            stale_reason: staleReason,
            missing_core_symbols: diagnostics.missingSymbols,
            core_symbol_status: diagnostics.status,
            core_proxy_used: diagnostics.proxies,
            data_source: 'persisted', // Serve-time field: served from persisted storage (but stale)
            engine_version: MODEL_VERSION, // Current deploy version
            build_commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown', // Current deploy commit
            ...buildStaleObservationPayload(
              diagnostics,
              providerDiagnostics,
              asofDate,
              startDate,
              endDate,
              staleReason
            ),
            // Preserve row metadata from latest
          },
          {
            runDateUtc,
            force,
            scheduled: scheduledRefresh,
            refresh_outcome: scheduledRefresh
              ? 'scheduled_stale_carry_forward'
              : 'stale_carry_forward_blob_unchanged',
            persisted_snapshot_preserved: true,
            stale_reason: staleReason,
            providerDiagnostics,
            latest_eligible_session: scheduledTargetSession,
          }
        );
      }
      // No latest available - throw error with diagnostics attached
      const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
        diagnostics?: Record<string, unknown>;
      };
      notReadyError.diagnostics = {
        asof_date_attempted: asofDate ? formatTargetSessionDate(asofDate) : null,
        missing_core_symbols: diagnostics.missingSymbols,
        core_symbol_status: diagnostics.status,
        ...buildStaleObservationPayload(
          diagnostics,
          providerDiagnostics,
          asofDate,
          startDate,
          endDate,
          !asofDate ? 'MISSING_CORE_SERIES' : 'INSUFFICIENT_HISTORY'
        ),
      };
      throw notReadyError;
    }

    // Scheduled computation: require the intended eligible session — no silent prior-session publish.
    if (scheduledRefresh && !includeDebug && !force && scheduledTargetSession) {
      const targetCheck = validateTargetSessionCompleteness({
        marketData,
        targetSessionDate: scheduledTargetSession,
        latestPersistedDate: latest?.date ?? null,
        allowSameDateRecovery: scheduledAllowSameDateRecovery,
      });
      const windowFailure = targetCheck.ok
        ? scheduledWindowFailure(marketData, scheduledTargetSession)
        : null;
      if (!targetCheck.ok || windowFailure) {
        const staleReason = windowFailure?.reason ?? (
          targetCheck.reason === 'missing_session_observation' ||
          targetCheck.reason === 'future_or_mismatched_candidate' ||
          targetCheck.reason === 'ambiguous_session_observation' ||
          targetCheck.reason === 'duplicate_session_observation' ||
          targetCheck.reason === 'invalid_session_observation' ||
          targetCheck.reason === 'duplicate_history_observation' ||
          targetCheck.reason === 'invalid_history_observation'
            ? 'TARGET_SESSION_INCOMPLETE'
            : targetCheck.reason === 'insufficient_history'
              ? 'INSUFFICIENT_HISTORY'
              : targetCheck.reason === 'duplicate_or_not_newer'
                ? 'TARGET_SESSION_ALREADY_PERSISTED'
                : targetCheck.reason === 'asof_regression'
                  ? 'ASOF_REGRESSION'
                  : 'TARGET_SESSION_INCOMPLETE'
        );
        if (latest) {
          return attachServeMetadata(
            {
              ...latest,
              run_date_utc: runDateKey,
              stale: true,
              stale_reason: staleReason,
              missing_core_symbols:
                targetCheck.missingSymbols.length > 0
                  ? targetCheck.missingSymbols
                  : diagnostics.missingSymbols,
              core_symbol_status: diagnostics.status,
              core_proxy_used: diagnostics.proxies,
              data_source: 'persisted',
              engine_version: MODEL_VERSION,
              build_commit:
                process.env.VERCEL_GIT_COMMIT_SHA ||
                process.env.NEXT_PUBLIC_BUILD_COMMIT ||
                'unknown',
              ...buildStaleObservationPayload(
                diagnostics,
                providerDiagnostics,
                asofDate,
                startDate,
                endDate,
                staleReason
              ),
              stale_detail: [
                `target_session=${scheduledTargetSession}`,
                `candidate_asof=${targetCheck.candidateAsofDate ?? 'null'}`,
                windowFailure?.detail ?? targetCheck.detail,
              ]
                .filter(Boolean)
                .join('; '),
            },
            {
              runDateUtc,
              force: false,
              scheduled: true,
              refresh_outcome: 'scheduled_stale_carry_forward',
              persisted_snapshot_preserved: true,
              stale_reason: staleReason,
              providerDiagnostics,
              latest_eligible_session: scheduledTargetSession,
              session_status: 'session_behind',
            }
          );
        }
        const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
          diagnostics?: Record<string, unknown>;
        };
        notReadyError.diagnostics = {
          asof_date_attempted: scheduledTargetSession,
          missing_core_symbols: targetCheck.missingSymbols,
          ...(windowFailure && { stale_detail: windowFailure.detail }),
          core_symbol_status: diagnostics.status,
          stale_reason: staleReason,
          ...buildStaleObservationPayload(
            diagnostics,
            providerDiagnostics,
            asofDate,
            startDate,
            endDate,
            staleReason
          ),
        };
        throw notReadyError;
      }

      // Inclusive UTC-day end so validation-accepted target-day bars (incl. after noon) reach compute.
      // Bound the dataset so calculation windows match the validated observation set (no later-session bars).
      asofDate = targetSessionInclusiveEnd(scheduledTargetSession);
      marketData = filterMarketDataOnOrBeforeSession(marketData, scheduledTargetSession);
      firstMarketData = marketData;
      firstAsofDate = asofDate;
      diagnostics = checkCoreSymbolStatus(marketData, asofDate, providerDiagnostics);
      firstDiagnostics = diagnostics;
    }

    // Schema guard: Check if persisted row is outdated (missing required modern fields)
    const isRowOutdated = isPersistedRowSchemaOutdated;

    // Force/debug-adjacent public compute path: same-date reuse after fetch.
    // Scheduled path must NOT use served_persisted_snapshot (not a PR #200 scheduled success outcome).
    // If scheduled fetched, it either recomputes+persists or fails closed with stale carry-forward.
    if (!includeDebug && !force && !scheduledRefresh && latest) {
      if (isRowOutdated(latest)) {
        // Row is outdated - will recompute below
      } else {
        const asofDateStr = formatTargetSessionDate(asofDate);
        
        if (latest.date === asofDateStr && !latest.stale) {
          return attachServeMetadata(
            {
              ...latest,
              run_date_utc: runDateKey,
              core_proxy_used: diagnostics.proxies,
              data_source: 'persisted',
              engine_version: MODEL_VERSION,
              build_commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown',
            },
            {
              runDateUtc,
              force,
              refresh_outcome: 'served_persisted_snapshot',
              persisted_snapshot_preserved: true,
              providerDiagnostics,
            }
          );
        }
      }
    }

    // Resolve satellite data
    const satelliteProvider = new DefaultSatelliteDataProvider();
    satelliteProvider.setMarketData(marketData);
    const satelliteData: SatelliteData[] = [];

    for (const config of ACTIVE_SATELLITE_CONFIGS) {
      const data = await resolveSatelliteData(config, satelliteProvider, marketData, asofDate);
      if (data) {
        satelliteData.push(data);
      }
    }

    // Prior unique persisted trading snapshot (not blindly latest.regime).
    // History lookup is compute-path only — ordinary public GET never reaches here.
    const asofDateStr = formatTargetSessionDate(asofDate);
    let history: GhostRegimeRow[];
    if (scheduledRefresh && !includeDebug && !force) {
      const histRead = await storage.readHistoryStrict();
      if (histRead.status === 'error') {
        if (latest) {
          return attachServeMetadata(
            {
              ...latest,
              run_date_utc: runDateKey,
              stale: true,
              stale_reason: 'STORAGE_HISTORY_READ_FAILED',
              data_source: 'persisted',
              engine_version: MODEL_VERSION,
              build_commit:
                process.env.VERCEL_GIT_COMMIT_SHA ||
                process.env.NEXT_PUBLIC_BUILD_COMMIT ||
                'unknown',
              stale_detail: histRead.reason,
            },
            {
              runDateUtc,
              force: false,
              scheduled: true,
              refresh_outcome: 'scheduled_stale_carry_forward',
              persisted_snapshot_preserved: true,
              stale_reason: 'STORAGE_HISTORY_READ_FAILED',
              providerDiagnostics,
              latest_eligible_session: scheduledTargetSession,
            }
          );
        }
        const notReadyError = new Error('GHOSTREGIME_NOT_READY') as Error & {
          diagnostics?: Record<string, unknown>;
        };
        notReadyError.diagnostics = {
          stale_reason: 'STORAGE_HISTORY_READ_FAILED',
          storage_read_reason: histRead.reason,
          asof_date_attempted: scheduledTargetSession,
        };
        throw notReadyError;
      }
      history = histRead.status === 'ok' ? histRead.rows : [];
    } else {
      history = await storage.readHistory();
    }
    const historyForFlip = latest != null ? [...history, latest] : history;
    const previousRegime = priorUniqueTradingRegime(historyForFlip, asofDateStr);

    // Pass debug flag and proxy info via runDateUtc extension
    const runDateWithDebug = runDateUtc ? Object.assign(new Date(runDateUtc), {
      _includeDebug: includeDebug,
      _proxyUsed: diagnostics.proxies,
    }) : Object.assign(new Date(), {
      _includeDebug: includeDebug,
      _proxyUsed: diagnostics.proxies,
    });

    // If row was outdated, we need to recompute
    // If force mode, we always recompute
    // If debug mode, we always recompute (handled above)
    // Compute using asof_date
    let row: GhostRegimeRow;
    const wasOutdated = !includeDebug && !force && latest && isRowOutdated(latest);
    try {
      row = await computeGhostRegime(asofDate, marketData, satelliteData, previousRegime, runDateWithDebug);
    } catch (error) {
      // Handle MISSING_TIEBREAK_INPUT error - mark as stale
      if (error instanceof Error && error.message === 'MISSING_TIEBREAK_INPUT') {
        // Return stale row with diagnostics
        if (latest) {
          return attachServeMetadata(
            {
              ...latest,
              run_date_utc: runDateKey,
              stale: true,
              stale_reason: 'MISSING_TIEBREAK_INPUT',
              missing_core_symbols: ['PDBC'], // PDBC needed for tie-break
              core_symbol_status: diagnostics.status,
              core_proxy_used: diagnostics.proxies,
              data_source: 'persisted', // Serve-time field: served from persisted storage (but stale)
              engine_version: MODEL_VERSION, // Current deploy version
              build_commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown', // Current deploy commit
              ...buildStaleObservationPayload(
                diagnostics,
                providerDiagnostics,
                asofDate,
                startDate,
                endDate,
                'MISSING_TIEBREAK_INPUT'
              ),
              // Preserve row metadata from latest
            },
            {
              runDateUtc,
              force,
              scheduled: scheduledRefresh,
              refresh_outcome: scheduledRefresh
                ? 'scheduled_stale_carry_forward'
                : 'stale_carry_forward_blob_unchanged',
              persisted_snapshot_preserved: true,
              stale_reason: 'MISSING_TIEBREAK_INPUT',
              providerDiagnostics,
            }
          );
        }
        throw new Error('GHOSTREGIME_NOT_READY');
      }
      throw error;
    }

    // Add proxy info if any proxies were used
    if (Object.keys(diagnostics.proxies).length > 0) {
      row.core_proxy_used = diagnostics.proxies;
    }

    // Add row metadata (persisted at compute time)
    const computeTimestamp = new Date();
    row.row_computed_at_utc = formatISO(computeTimestamp);
    row.row_build_commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown';
    row.row_engine_version = MODEL_VERSION;
    
    // Add served-time metadata (current deploy info)
    row.engine_version = MODEL_VERSION;
    row.build_commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown';
    
    // Set data source for THIS response (serve-time field, not persisted)
    // If we're recomputing due to outdated row, mark as computed_autofix for this response only
    if (wasOutdated) {
      row.data_source = 'computed_autofix'; // Indicates we recomputed due to outdated schema (this response only)
    } else if (includeDebug) {
      row.data_source = 'computed_debug';
      row.debug_enabled = true;
    } else if (force) {
      row.data_source = 'computed_forced';
      row.force_enabled = true;
    } else {
      row.data_source = 'computed';
    }

    let refreshOutcome: GhostRegimeServeMetadata['refresh_outcome'] = 'computed_not_persisted_debug';
    let persistedSnapshotPreserved = true;
    let persistRejectedReason: string | undefined;

    // Only persist if not stale AND not debug mode (debug responses should not pollute history)
    if (!row.stale && !includeDebug) {
      const { data_source, force_enabled, debug_enabled, build_commit, engine_version, ...persistableRow } = row;

      // Scheduled: fresh tip reread + history consistency immediately before persistence.
      // Final reread reduces race risk but is not an atomic / transactional concurrency guarantee.
      if (scheduledRefresh && scheduledTargetSession) {
        const freshTip = await storage.readLatestStrict();
        if (freshTip.status === 'error') {
          persistRejectedReason = `storage_latest_read_failed:${freshTip.reason}`;
        } else {
          const freshLatest = freshTip.status === 'ok' ? freshTip.row : null;
          const initialIdentity = persistedSnapshotIdentity(latest);
          const freshIdentity = persistedSnapshotIdentity(freshLatest);
          if (initialIdentity !== freshIdentity) {
            persistRejectedReason = 'concurrent_latest_identity_changed';
          } else if (persistableRow.date !== scheduledTargetSession) {
            persistRejectedReason = `target_session_mismatch:${persistableRow.date}!=${scheduledTargetSession}`;
          } else if (freshLatest?.date && freshLatest.date > scheduledTargetSession) {
            persistRejectedReason = `asof_regression:${freshLatest.date}>${scheduledTargetSession}`;
          } else if (
            freshLatest?.date === scheduledTargetSession &&
            !scheduledAllowSameDateRecovery &&
            freshLatest.stale !== true &&
            !isPersistedRowSchemaOutdated(freshLatest)
          ) {
            persistRejectedReason = 'duplicate_valid_target_session';
          } else {
            const histNow = await storage.readHistoryStrict();
            if (histNow.status === 'error') {
              persistRejectedReason = `storage_history_read_failed:${histNow.reason}`;
            } else {
              const historyNow = histNow.status === 'ok' ? histNow.rows : [];
              const historyBlock = scheduledHistoryBlocksPersist(historyNow, persistableRow);
              if (historyBlock) {
                persistRejectedReason = historyBlock;
              } else if (wouldSkipHistoryAppend(historyNow, persistableRow)) {
                persistRejectedReason =
                  'history_same_date_engine_exists_recovery_requires_operator_authorization';
              }
            }
          }
        }
      }

      const persistReject =
        persistRejectedReason != null
          ? persistRejectedReason
          : getPersistSnapshotRejection(persistableRow);
      if (persistReject === null) {
        pendingWrite = 'LATEST_WRITE_UNCONFIRMED';
        await storage.writeLatest(persistableRow);
        pendingWrite = 'HISTORY_APPEND_UNCONFIRMED';
        await storage.appendToHistory(persistableRow);
        pendingWrite = 'METADATA_WRITE_UNCONFIRMED';
        await storage.writeMeta({
          version: MODEL_VERSION,
          lastUpdated: runDateUtc,
        });
        pendingWrite = undefined;
        writesCompleted = true;
        refreshOutcome = scheduledRefresh ? 'scheduled_recomputed_and_persisted' : 'computed_and_persisted';
        persistedSnapshotPreserved = false;
      } else {
        persistRejectedReason = persistReject;
        console.error('[GhostRegime] Persist skipped: persist gate rejected row (blob latest unchanged)', {
          date: persistableRow.date,
          reason: persistReject,
        });
        refreshOutcome = 'computed_not_persisted_debug';
        persistedSnapshotPreserved = true;
        if (force) {
          row.data_source = 'computed_forced_unpersisted';
        }
      }
    } else if (includeDebug) {
      refreshOutcome = 'computed_not_persisted_debug';
      persistedSnapshotPreserved = true;
    } else if (row.stale) {
      refreshOutcome = scheduledRefresh
        ? 'scheduled_stale_carry_forward'
        : 'stale_carry_forward_blob_unchanged';
      persistedSnapshotPreserved = true;
    }

    return attachServeMetadata(row, {
      runDateUtc,
      force,
      scheduled: scheduledRefresh,
      refresh_outcome: refreshOutcome,
      persisted_snapshot_preserved: persistedSnapshotPreserved,
      providerDiagnostics,
      persist_rejected_reason: persistRejectedReason,
    });
  } catch (error) {
    console.error('Error computing GhostRegime:', pendingWrite ?? error);
    if (pendingWrite && !latest) {
      throw Object.assign(new Error('GHOSTREGIME_NOT_READY'), {
        diagnostics: { stale_reason: pendingWrite },
      });
    }

    // R2: reuse first-attempt state only — do not call getHistoricalPrices again
    if (latest) {
      const providerDiagnostics =
        firstProviderDiagnostics ?? defaultMarketDataProvider.getDiagnostics();
      let diagnostics = firstDiagnostics ?? null;
      let obsPayload: Record<string, unknown> = {};

      if (firstMarketData && firstFetchStart && firstFetchEnd) {
        const asofDate =
          firstAsofDate !== undefined
            ? firstAsofDate
            : firstMarketData.length > 0
              ? computeAsofDate(firstMarketData, coreSymbols)
              : null;
        if (!diagnostics) {
          diagnostics = checkCoreSymbolStatus(
            firstMarketData,
            asofDate ?? null,
            providerDiagnostics
          );
        }
        const payloadReason =
          firstMarketData.length === 0
            ? 'MARKET_DATA_UNAVAILABLE'
            : !asofDate
              ? 'MISSING_CORE_SERIES'
              : diagnostics && !diagnostics.allOk
                ? 'INSUFFICIENT_HISTORY'
                : 'DIAGNOSTICS_SNAPSHOT';
        obsPayload = buildStaleObservationPayload(
          diagnostics,
          providerDiagnostics,
          asofDate ?? null,
          firstFetchStart,
          firstFetchEnd,
          payloadReason
        );
      }

      const errMsg = pendingWrite ?? (error instanceof Error ? error.message : 'FETCH_ERROR');
      return attachServeMetadata(
        {
          ...latest,
          run_date_utc: runDateKey,
          stale: true,
          stale_reason: errMsg,
          missing_core_symbols: diagnostics?.missingSymbols || [],
          core_symbol_status: diagnostics?.status || {},
          core_proxy_used: diagnostics?.proxies || latest.core_proxy_used,
          ...obsPayload,
        },
        {
          runDateUtc,
          force,
          scheduled: scheduledRefresh,
          refresh_outcome: 'error_carry_forward_with_diagnostics',
          persisted_snapshot_preserved: pendingWrite === 'LATEST_WRITE_UNCONFIRMED'
            ? null
            : !pendingWrite && !writesCompleted,
          stale_reason: errMsg,
          providerDiagnostics,
        }
      );
    }
    
    // Re-throw if it's a NOT_READY error
    if (error instanceof Error && error.message === 'GHOSTREGIME_NOT_READY') {
      throw error;
    }
    
    throw new Error('GHOSTREGIME_NOT_READY');
  } finally {
    // Observe only an already fetched scheduled panel, after all publication decisions.
    if (scheduledRefresh && !includeDebug && !force && scheduledTargetSession && firstMarketData) {
      recordWindowShadow(firstMarketData, scheduledTargetSession, writesCompleted);
    }
  }
}

/**
 * Get GhostRegime history
 */
export async function getGhostRegimeHistory(
  startDate?: Date,
  endDate?: Date
): Promise<GhostRegimeRow[]> {
  const cutoverDate = CUTOVER_DATE_UTC;
  const replayHistory = loadReplayHistory();

  // Load computed history from storage
  const storage = getStorageAdapter();
  const computedHistory = await storage.readHistory();

  // Combine and filter
  const allHistory = [...replayHistory, ...computedHistory].sort((a, b) => {
    return a.date.localeCompare(b.date);
  });

  if (startDate || endDate) {
    return allHistory.filter((row) => {
      const rowDate = parseISO(row.date);
      if (startDate && isBefore(rowDate, startDate)) return false;
      if (endDate && isBefore(endDate, rowDate)) return false;
      return true;
    });
  }

  return allHistory;
}

