/**
 * Serve-time metadata for GhostRegime API responses — honesty about refresh vs carry-forward.
 */

import { parseISO } from 'date-fns';
import { marketPointDateKey } from './targetSession';
import type {
  GhostRegimeRow,
  GhostRegimeServeMetadata,
  GhostRegimeEtfProviderRoutingSummary,
  GhostRegimeSessionStatus,
} from './types';
import type { ProviderDiagnostics } from './marketData';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from './marketstackEod';
import {
  compareIsoDates,
  resolveLatestEligibleUsEquitySession,
} from './usEquityCalendar';

/** Calendar days from market snapshot date to this request's run date (UTC date). */
export function computeMarketSnapshotLagDays(runDateUtc: Date, snapshotDateStr: string): number {
  const runDay = parseISO(`${marketPointDateKey(runDateUtc)}T12:00:00.000Z`);
  const snapDay = parseISO(`${snapshotDateStr}T12:00:00.000Z`);
  // Both dates are UTC noon, so host daylight-saving transitions cannot change the lag.
  return (runDay.getTime() - snapDay.getTime()) / 86_400_000;
}

export function deriveSessionStatus(
  persistedDate: string,
  eligibleSessionDate: string | null | undefined,
  calendarUnavailable = false
): GhostRegimeSessionStatus {
  if (calendarUnavailable) return 'calendar_unavailable';
  if (eligibleSessionDate == null) return 'no_eligible_session';
  const cmp = compareIsoDates(persistedDate, eligibleSessionDate);
  if (cmp > 0) return 'future_dated';
  if (cmp === 0) return 'session_current';
  return 'session_behind';
}

export function resolveSessionFreshnessFields(
  runDateUtc: Date,
  persistedDate: string
): {
  latest_eligible_session: string | null;
  session_status: GhostRegimeSessionStatus;
} {
  const eligible = resolveLatestEligibleUsEquitySession(runDateUtc);
  if (!eligible.ok && eligible.reason === 'calendar_unsupported') {
    return {
      latest_eligible_session: null,
      session_status: 'calendar_unavailable',
    };
  }
  return {
    latest_eligible_session: eligible.sessionDate,
    session_status: deriveSessionStatus(persistedDate, eligible.sessionDate, false),
  };
}

export function extractRefreshErrorSummary(pd?: ProviderDiagnostics): string | undefined {
  if (!pd) return undefined;
  const btc = pd.btc_probe;
  if (btc && !btc.bootstrap_capable_succeeded) {
    const attemptLine = btc.provider_attempts
      .map((a) => `${a.provider}:${a.outcome}/${a.rows}`)
      .join(' → ');
    const flags: string[] = [];
    if (btc.coingecko_public_lookback_limited) flags.push('coingecko_public_lookback_limited');
    if (btc.coingecko_public_lookback_exceeded) flags.push('coingecko_public_lookback_exceeded');
    const range =
      btc.oldest_date && btc.newest_date ? ` ${btc.oldest_date}..${btc.newest_date}` : '';
    return `BTC fetch failed (${attemptLine}; obs=${btc.obs_in_fetch}${range}${flags.length ? `; ${flags.join(',')}` : ''})`.slice(
      0,
      400
    );
  }
  const errVals = Object.values(pd.errors).filter((e): e is string => Boolean(e && String(e).trim()));
  if (errVals.length > 0) {
    return errVals[0].slice(0, 400);
  }
  const probe = pd.stooq_probe;
  if (!probe) return undefined;
  for (const p of Object.values(probe)) {
    if (p.outcome && p.outcome !== 'csv_ok') {
      const hint = (p.body_preview || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      return `stooq:${p.outcome}${hint ? ` — ${hint}` : ''}`;
    }
  }
  return undefined;
}

function providerLabelFromResolvedId(resolvedId: string): string {
  if (resolvedId.startsWith('yahoo:')) return 'Yahoo';
  if (resolvedId.startsWith('marketstack:')) return 'Marketstack';
  return 'Stooq';
}

/** Compact ETF routing for operators (serve-time only; derived from existing provider diagnostics). */
export function buildEtfProviderRoutingSummary(
  pd?: ProviderDiagnostics
): GhostRegimeEtfProviderRoutingSummary | undefined {
  if (!pd) return undefined;

  const symbols = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS].sort().map((symbol) => {
    const resolvedId = pd.resolvedIds?.[symbol] ?? '';
    return {
      symbol,
      provider: providerLabelFromResolvedId(resolvedId),
      resolved_id: resolvedId || undefined,
      routing: pd.feed_routing?.[symbol],
    };
  });

  const stooqProbe = pd.stooq_probe ?? {};
  const stooqBrowserChallenge = Object.values(stooqProbe).some(
    (p) => p.outcome === 'stooq_browser_challenge'
  );

  return {
    symbols,
    marketstack_used: symbols.some((s) => s.provider === 'Marketstack'),
    yahoo_etf_fallback_used: symbols.some((s) => s.provider === 'Yahoo'),
    stooq_browser_challenge_detected: stooqBrowserChallenge,
  };
}

export function buildServeMetadata(input: {
  runDateUtc: Date;
  row: Pick<GhostRegimeRow, 'date' | 'stale'>;
  force: boolean;
  scheduled?: boolean;
  refresh_outcome: GhostRegimeServeMetadata['refresh_outcome'];
  persisted_snapshot_preserved: boolean;
  stale_reason?: string;
  providerDiagnostics?: ProviderDiagnostics;
  persist_rejected_reason?: string;
  latest_eligible_session?: string | null;
  session_status?: GhostRegimeSessionStatus;
}): GhostRegimeServeMetadata {
  const runStr = marketPointDateKey(input.runDateUtc);
  const snap = input.row.date;
  const refreshAttempt: GhostRegimeServeMetadata['refresh_attempt'] = input.scheduled
    ? 'scheduled'
    : input.force
      ? 'force'
      : 'read';

  const sessionFields =
    input.latest_eligible_session !== undefined || input.session_status !== undefined
      ? {
          latest_eligible_session:
            input.latest_eligible_session !== undefined
              ? input.latest_eligible_session
              : resolveSessionFreshnessFields(input.runDateUtc, snap).latest_eligible_session,
          session_status:
            input.session_status ??
            resolveSessionFreshnessFields(input.runDateUtc, snap).session_status,
        }
      : resolveSessionFreshnessFields(input.runDateUtc, snap);

  return {
    run_date_utc: runStr,
    latest_snapshot_date: snap,
    market_snapshot_lag_days: computeMarketSnapshotLagDays(input.runDateUtc, snap),
    refresh_attempt: refreshAttempt,
    refresh_outcome: input.refresh_outcome,
    persisted_snapshot_preserved: input.persisted_snapshot_preserved,
    persist_rejected_reason: input.persist_rejected_reason,
    stale_reason: input.stale_reason,
    refresh_error_summary: extractRefreshErrorSummary(input.providerDiagnostics),
    etf_provider_routing: buildEtfProviderRoutingSummary(input.providerDiagnostics),
    latest_eligible_session: sessionFields.latest_eligible_session,
    session_status: sessionFields.session_status,
    computation_valid: input.row.stale !== true,
  };
}

/** Merge serve_metadata onto a row (API response only; strip before any persist). */
export function attachServeMetadata(
  row: GhostRegimeRow,
  args: {
    runDateUtc: Date;
    force: boolean;
    scheduled?: boolean;
    refresh_outcome: GhostRegimeServeMetadata['refresh_outcome'];
    persisted_snapshot_preserved: boolean;
    stale_reason?: string;
    providerDiagnostics?: ProviderDiagnostics;
    persist_rejected_reason?: string;
    latest_eligible_session?: string | null;
    session_status?: GhostRegimeSessionStatus;
  }
): GhostRegimeRow {
  return {
    ...row,
    serve_metadata: buildServeMetadata({
      runDateUtc: args.runDateUtc,
      row,
      force: args.force,
      scheduled: args.scheduled,
      refresh_outcome: args.refresh_outcome,
      persisted_snapshot_preserved: args.persisted_snapshot_preserved,
      stale_reason: args.stale_reason,
      providerDiagnostics: args.providerDiagnostics,
      persist_rejected_reason: args.persist_rejected_reason,
      latest_eligible_session: args.latest_eligible_session,
      session_status: args.session_status,
    }),
  };
}
