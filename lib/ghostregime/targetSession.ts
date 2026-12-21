/**
 * Target-session completeness for scheduled GhostRegime computation.
 *
 * Observation boundary (validation + scheduled compute share this contract):
 * - Session identity is the YYYY-MM-DD date key from `Date.toISOString().split('T')[0]`.
 * - Inclusive as-of instant is end of the session's UTC calendar day
 *   (`sessionDateT23:59:59.999Z`), including target-day bars after UTC noon and excluding
 *   later-session days. Fixing the old noon exclusion can change which valid target-day
 *   Yahoo timestamps are consumed; formulas are unchanged.
 *
 * Integrity (Correction G):
 * - Reject duplicate session keys in required windows (including equal-close duplicates).
 * - Reject invalid dates and non-finite / non-positive required closes.
 * - Reject non-finite required returns in the bounded window.
 * - Do not silently drop malformed rows before duplicate detection.
 */

import { formatISO } from 'date-fns';
import type { GhostRegimeRow, MarketDataPoint } from './types';
import { MARKET_SYMBOLS, VAMS_MIN_OBSERVATIONS_AT_ASOF } from './config';
import { calculateReturn, getDataForSymbol, hasSufficientData, TR_21, TR_63 } from './dataWindows';
import { addCalendarDaysIso, isIsoCalendarDate, isDateWithinCalendarCoverage, isUsEquityTradingSession } from './usEquityCalendar';

/** Symbols that must share the US equity target session as-of (engine coreSymbols). */
export const TARGET_SESSION_CORE_SYMBOLS = [
  MARKET_SYMBOLS.SPY,
  MARKET_SYMBOLS.HYG,
  MARKET_SYMBOLS.IEF,
  MARKET_SYMBOLS.EEM,
  MARKET_SYMBOLS.PDBC,
  MARKET_SYMBOLS.TIP,
  MARKET_SYMBOLS.TLT,
  MARKET_SYMBOLS.UUP,
  MARKET_SYMBOLS.VIX,
] as const;

/** Additional series required at the same session date for VAMS / full compute. */
export const TARGET_SESSION_VAMS_SYMBOLS = [
  MARKET_SYMBOLS.SPY,
  MARKET_SYMBOLS.GLD,
  MARKET_SYMBOLS.BTC_USD,
] as const;

export const TARGET_SESSION_MANDATORY_SYMBOLS: readonly string[] = [
  ...new Set<string>([...TARGET_SESSION_CORE_SYMBOLS, ...TARGET_SESSION_VAMS_SYMBOLS]),
];

export type TargetSessionFailureReason =
  | 'missing_target_session'
  | 'invalid_target_session'
  | 'missing_session_observation'
  | 'ambiguous_session_observation'
  | 'invalid_session_observation'
  | 'duplicate_session_observation'
  | 'invalid_history_observation'
  | 'duplicate_history_observation'
  | 'insufficient_history'
  | 'future_or_mismatched_candidate'
  | 'asof_regression'
  | 'duplicate_or_not_newer';

export interface TargetSessionValidationResult {
  ok: boolean;
  targetSessionDate: string;
  candidateAsofDate: string | null;
  missingSymbols: string[];
  reason?: TargetSessionFailureReason;
  detail?: string;
}

/** Provider date-key convention used across GhostRegime diagnostics. */
export function marketPointDateKey(date: Date): string {
  return date.toISOString().split('T')[0];
}

export function targetSessionInclusiveEnd(sessionDate: string): Date {
  return new Date(`${sessionDate}T23:59:59.999Z`);
}

export function targetSessionAsDate(sessionDate: string): Date {
  return targetSessionInclusiveEnd(sessionDate);
}

export function filterMarketDataOnOrBeforeSession(
  marketData: MarketDataPoint[],
  sessionDate: string
): MarketDataPoint[] {
  const end = targetSessionInclusiveEnd(sessionDate);
  // Invalid dates are excluded here; callers that authorize compute must validate
  // mandatory observation dates *before* filtering so malformations fail closed.
  return marketData.filter(
    (row) => isValidObservationDate(row.date) && row.date.getTime() <= end.getTime()
  );
}

export function isValidRequiredPrice(close: number): boolean {
  return typeof close === 'number' && Number.isFinite(close) && close > 0;
}

export function isValidObservationDate(date: Date): boolean {
  // Duck-type: test Date subclassing (frozen clocks) must not reject real Date instances.
  return (
    date != null &&
    typeof (date as Date).getTime === 'function' &&
    Number.isFinite((date as Date).getTime())
  );
}

/**
 * Resolve the single required observation for a symbol on the target session date key.
 * Rejects duplicates (including equal closes), invalid dates, and invalid prices.
 */
export function resolveTargetSessionObservation(
  marketData: MarketDataPoint[],
  symbol: string,
  sessionDate: string
):
  | { ok: true; point: MarketDataPoint }
  | { ok: false; reason: 'missing' | 'duplicate' | 'invalid' } {
  const sameKey = getDataForSymbol(marketData, symbol).filter(
    (row) => isValidObservationDate(row.date) && marketPointDateKey(row.date) === sessionDate
  );

  if (sameKey.length === 0) {
    return { ok: false, reason: 'missing' };
  }
  if (sameKey.length > 1) {
    return { ok: false, reason: 'duplicate' };
  }
  const point = sameKey[0];
  if (!isValidRequiredPrice(point.close)) {
    return { ok: false, reason: 'invalid' };
  }
  if (point.returns !== undefined && point.returns !== null && !Number.isFinite(point.returns)) {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, point };
}

export function hasObservationOnSession(
  marketData: MarketDataPoint[],
  symbol: string,
  sessionDate: string
): boolean {
  return resolveTargetSessionObservation(marketData, symbol, sessionDate).ok;
}

export function getLatestDateKey(marketData: MarketDataPoint[], symbol: string): string | null {
  const rows = getDataForSymbol(marketData, symbol);
  if (rows.length === 0) return null;
  return marketPointDateKey(rows[rows.length - 1].date);
}

export function computeAsofDateKeyThroughSession(
  marketData: MarketDataPoint[],
  symbols: readonly string[],
  sessionDate: string
): string | null {
  const bounded = filterMarketDataOnOrBeforeSession(marketData, sessionDate);
  const keys: string[] = [];
  for (const symbol of symbols) {
    const key = getLatestDateKey(bounded, symbol);
    if (key) keys.push(key);
  }
  if (keys.length === 0) return null;
  keys.sort();
  return keys[0];
}

/**
 * Ensure bounded mandatory history has unique session keys and valid prices/returns.
 * Duplicate or malformed rows must not inflate observation sufficiency.
 */
export function validateBoundedSeriesIntegrity(
  marketData: MarketDataPoint[],
  sessionDate: string,
  symbols: readonly string[]
): { ok: true } | { ok: false; reason: TargetSessionFailureReason; symbols: string[]; detail: string } {
  const bounded = filterMarketDataOnOrBeforeSession(marketData, sessionDate);
  const bad: string[] = [];
  const details: string[] = [];

  for (const symbol of symbols) {
    const rows = getDataForSymbol(bounded, symbol);
    const seen = new Map<string, number>();
    for (const row of rows) {
      if (!isValidObservationDate(row.date)) {
        bad.push(symbol);
        details.push(`${symbol}:invalid_date`);
        break;
      }
      if (!isValidRequiredPrice(row.close)) {
        bad.push(symbol);
        details.push(`${symbol}:invalid_price`);
        break;
      }
      if (row.returns !== undefined && row.returns !== null && !Number.isFinite(row.returns)) {
        bad.push(symbol);
        details.push(`${symbol}:invalid_return`);
        break;
      }
      const key = marketPointDateKey(row.date);
      if (!isIsoCalendarDate(key)) {
        bad.push(symbol);
        details.push(`${symbol}:invalid_date_key`);
        break;
      }
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    for (const [key, count] of seen) {
      if (count > 1) {
        bad.push(symbol);
        details.push(`${symbol}:duplicate_key:${key}`);
        break;
      }
    }
  }

  if (bad.length > 0) {
    const isDup = details.some((d) => d.includes('duplicate_key'));
    return {
      ok: false,
      reason: isDup ? 'duplicate_history_observation' : 'invalid_history_observation',
      symbols: [...new Set(bad)].sort(),
      detail: details.join(','),
    };
  }
  return { ok: true };
}

/**
 * Matches LocalFileAdapter / BlobStorageAdapter append dedupe: last history row with
 * same date + engine version causes append skip while writeLatest would still replace tip.
 */
export function wouldSkipHistoryAppend(
  history: GhostRegimeRow[],
  row: Pick<GhostRegimeRow, 'date' | 'row_engine_version'>
): boolean {
  if (history.length === 0) return false;
  const last = history[history.length - 1];
  return last.date === row.date && last.row_engine_version === row.row_engine_version;
}

export function persistedSnapshotIdentity(
  row: Pick<
    GhostRegimeRow,
    'date' | 'row_engine_version' | 'row_build_commit' | 'row_computed_at_utc' | 'stale'
  > | null
): string | null {
  if (!row) return null;
  return [
    row.date,
    row.row_engine_version ?? '',
    row.row_build_commit ?? '',
    row.row_computed_at_utc ?? '',
    row.stale === true ? 'stale' : 'ok',
  ].join('|');
}

/** A count alone can hide an interior gap or an off-calendar replacement. */
function completeVamsWindow(rows: MarketDataPoint[], symbol: string, target: string): boolean {
  let day = target;
  let i = rows.length - 1;
  while (i >= rows.length - VAMS_MIN_OBSERVATIONS_AT_ASOF) {
    if (!isDateWithinCalendarCoverage(day)) return false;
    if (symbol === MARKET_SYMBOLS.BTC_USD || isUsEquityTradingSession(day)) {
      if (marketPointDateKey(rows[i].date) !== day) return false;
      i--;
    }
    day = addCalendarDaysIso(day, -1);
  }
  return true;
}

export function validateTargetSessionCompleteness(args: {
  marketData: MarketDataPoint[];
  targetSessionDate: string;
  latestPersistedDate?: string | null;
  allowSameDateRecovery?: boolean;
  mandatorySymbols?: readonly string[];
}): TargetSessionValidationResult {
  const target = args.targetSessionDate;
  const mandatory = args.mandatorySymbols ?? TARGET_SESSION_MANDATORY_SYMBOLS;

  if (!target) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: null,
      missingSymbols: [],
      reason: 'missing_target_session',
    };
  }
  if (!isIsoCalendarDate(target)) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: null,
      missingSymbols: [],
      reason: 'invalid_target_session',
    };
  }

  // Correction J: reject invalid mandatory dates before the inclusive-bound filter
  // can silently drop them. Valid later-session dates remain valid and are excluded
  // by the bound afterward — not classified as malformed.
  const malformedDateSymbols: string[] = [];
  for (const symbol of mandatory) {
    for (const row of getDataForSymbol(args.marketData, symbol)) {
      if (!isValidObservationDate(row.date)) {
        malformedDateSymbols.push(symbol);
        break;
      }
    }
  }
  if (malformedDateSymbols.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: null,
      missingSymbols: [...new Set(malformedDateSymbols)].sort(),
      reason: 'invalid_history_observation',
      detail: malformedDateSymbols.map((s) => `${s}:invalid_date`).join(','),
    };
  }

  const missingSymbols: string[] = [];
  const duplicateSymbols: string[] = [];
  const invalidSymbols: string[] = [];
  for (const symbol of mandatory) {
    const resolved = resolveTargetSessionObservation(args.marketData, symbol, target);
    if (!resolved.ok) {
      if (resolved.reason === 'duplicate') duplicateSymbols.push(symbol);
      else if (resolved.reason === 'invalid') invalidSymbols.push(symbol);
      else missingSymbols.push(symbol);
    }
  }
  if (duplicateSymbols.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: null,
      missingSymbols: [...new Set(duplicateSymbols)].sort(),
      reason: 'duplicate_session_observation',
      detail: `duplicate_observation_for_${target}`,
    };
  }
  if (invalidSymbols.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: null,
      missingSymbols: [...new Set(invalidSymbols)].sort(),
      reason: 'invalid_session_observation',
      detail: `invalid_observation_for_${target}`,
    };
  }
  if (missingSymbols.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: computeAsofDateKeyThroughSession(
        args.marketData,
        TARGET_SESSION_CORE_SYMBOLS,
        target
      ),
      missingSymbols: [...new Set(missingSymbols)].sort(),
      reason: 'missing_session_observation',
      detail: `missing_observation_for_${target}`,
    };
  }

  const integrity = validateBoundedSeriesIntegrity(args.marketData, target, mandatory);
  if (!integrity.ok) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: target,
      missingSymbols: integrity.symbols,
      reason: integrity.reason,
      detail: integrity.detail,
    };
  }

  const asofDate = targetSessionInclusiveEnd(target);
  const bounded = filterMarketDataOnOrBeforeSession(args.marketData, target);
  const historyGaps: string[] = [];
  for (const symbol of TARGET_SESSION_CORE_SYMBOLS) {
    if (!hasSufficientData(bounded, symbol, asofDate, TR_21)) {
      historyGaps.push(`${symbol}:TR_21`);
    }
    if (!hasSufficientData(bounded, symbol, asofDate, TR_63)) {
      historyGaps.push(`${symbol}:TR_63`);
    }
  }
  for (const symbol of TARGET_SESSION_VAMS_SYMBOLS) {
    const rows = getDataForSymbol(bounded, symbol).filter((d) => d.date <= asofDate);
    if (rows.length < VAMS_MIN_OBSERVATIONS_AT_ASOF || !completeVamsWindow(rows, symbol, target)) {
      historyGaps.push(`${symbol}:VAMS`);
      continue;
    }
    // Only the last 63 returns feed volatility. A genuine zero is valid.
    for (let i = rows.length - TR_63; i < rows.length; i++) {
      const expected = calculateReturn(rows[i - 1].close, rows[i].close);
      const actual = rows[i].returns;
      if (typeof actual !== 'number' || !Number.isFinite(actual) || !Number.isFinite(expected) ||
          Math.abs(actual - expected) > 1e-12) {
        return { ok: false, targetSessionDate: target, candidateAsofDate: target,
          missingSymbols: [symbol], reason: 'invalid_history_observation',
          detail: `${symbol}:invalid_vams_return` };
      }
    }
  }
  if (historyGaps.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: target,
      missingSymbols: [...new Set(historyGaps.map((g) => g.split(':')[0]))].sort(),
      reason: 'insufficient_history',
      detail: historyGaps.join(','),
    };
  }

  const candidate = computeAsofDateKeyThroughSession(
    args.marketData,
    TARGET_SESSION_CORE_SYMBOLS,
    target
  );
  if (!candidate || candidate !== target) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: candidate,
      missingSymbols: [],
      reason: 'future_or_mismatched_candidate',
      detail: `candidate=${candidate ?? 'null'} target=${target}`,
    };
  }

  for (const symbol of mandatory) {
    const boundedLatest = getLatestDateKey(bounded, symbol);
    if (boundedLatest !== target) {
      return {
        ok: false,
        targetSessionDate: target,
        candidateAsofDate: candidate,
        missingSymbols: [symbol],
        reason: 'future_or_mismatched_candidate',
        detail: `bounded_latest_${symbol}=${boundedLatest ?? 'null'}`,
      };
    }
  }

  const persisted = args.latestPersistedDate ?? null;
  if (persisted) {
    if (!isIsoCalendarDate(persisted)) {
      return {
        ok: false,
        targetSessionDate: target,
        candidateAsofDate: candidate,
        missingSymbols: [],
        reason: 'asof_regression',
        detail: `invalid_persisted_date:${persisted}`,
      };
    }
    if (persisted > target) {
      return {
        ok: false,
        targetSessionDate: target,
        candidateAsofDate: candidate,
        missingSymbols: [],
        reason: 'asof_regression',
        detail: `persisted=${persisted} target=${target}`,
      };
    }
    if (persisted === target && !args.allowSameDateRecovery) {
      return {
        ok: false,
        targetSessionDate: target,
        candidateAsofDate: candidate,
        missingSymbols: [],
        reason: 'duplicate_or_not_newer',
        detail: 'target_already_persisted',
      };
    }
  }

  return {
    ok: true,
    targetSessionDate: target,
    candidateAsofDate: candidate,
    missingSymbols: [],
  };
}

export function formatTargetSessionDate(date: Date): string {
  return formatISO(date, { representation: 'date' });
}
