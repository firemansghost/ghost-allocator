/**
 * Target-session completeness for scheduled GhostRegime computation.
 *
 * Observation boundary (validation + scheduled compute share this contract):
 * - Session identity is the YYYY-MM-DD date key from `Date.toISOString().split('T')[0]`
 *   (same convention diagnostics / Stooq / CoinGecko normalization / Yahoo UTC keys use).
 * - Inclusive as-of instant for timestamp filters is end of the session's UTC calendar day
 *   (`sessionDateT23:59:59.999Z`). This includes target-day Yahoo bars after UTC noon while
 *   excluding later-session days — without changing TR/VAMS formulas.
 *
 * Provider date conventions (documented; parsers unchanged):
 * - Stooq CSV: `new Date('YYYY-MM-DD')` → UTC midnight.
 * - AlphaVantage PDBC: `new Date(dateStr)` → UTC midnight.
 * - CBOE VIX: local `new Date(y,m,d)` (UTC midnight on Vercel).
 * - Yahoo chart: raw provider unix timestamps retained (often exchange open / UTC midnight).
 * - CoinGecko: normalized to `dateKey + T00:00:00Z`.
 */

import { formatISO } from 'date-fns';
import type { MarketDataPoint } from './types';
import { MARKET_SYMBOLS, VAMS_MIN_OBSERVATIONS_AT_ASOF } from './config';
import { getDataForSymbol, hasSufficientData, TR_21, TR_63 } from './dataWindows';
import { isIsoCalendarDate } from './usEquityCalendar';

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

/**
 * Inclusive upper bound for scheduled target-session compute/validation filters.
 * All observations whose UTC date key is `sessionDate` satisfy `date <= this`.
 */
export function targetSessionInclusiveEnd(sessionDate: string): Date {
  return new Date(`${sessionDate}T23:59:59.999Z`);
}

/** @deprecated Use targetSessionInclusiveEnd — kept as alias for call sites. */
export function targetSessionAsDate(sessionDate: string): Date {
  return targetSessionInclusiveEnd(sessionDate);
}

export function filterMarketDataOnOrBeforeSession(
  marketData: MarketDataPoint[],
  sessionDate: string
): MarketDataPoint[] {
  const end = targetSessionInclusiveEnd(sessionDate);
  return marketData.filter((row) => row.date.getTime() <= end.getTime());
}

/**
 * Resolve the single required observation for a symbol on the target session date key.
 * Rejects missing, non-finite, or ambiguous disagreeing duplicates.
 */
export function resolveTargetSessionObservation(
  marketData: MarketDataPoint[],
  symbol: string,
  sessionDate: string
):
  | { ok: true; point: MarketDataPoint }
  | { ok: false; reason: 'missing' | 'ambiguous' } {
  const matches = getDataForSymbol(marketData, symbol).filter(
    (row) => marketPointDateKey(row.date) === sessionDate && Number.isFinite(row.close)
  );
  if (matches.length === 0) return { ok: false, reason: 'missing' };
  const close0 = matches[0].close;
  for (let i = 1; i < matches.length; i += 1) {
    if (matches[i].close !== close0) {
      return { ok: false, reason: 'ambiguous' };
    }
  }
  // Prefer the latest timestamp among agreeing duplicates (still same session key).
  const point = matches.reduce((a, b) => (a.date.getTime() >= b.date.getTime() ? a : b));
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

/**
 * Minimum latest date-key across symbols, after applying the session inclusive bound.
 */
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
 * Validate that fetched market data can support publishing the intended target session.
 * Does not mutate model math — only publication eligibility.
 *
 * @param allowSameDateRecovery when true, a persisted tip already on the target date
 *   (stale/schema recovery) is allowed; otherwise same-date is rejected as duplicate.
 */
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

  const missingSymbols: string[] = [];
  const ambiguousSymbols: string[] = [];
  for (const symbol of mandatory) {
    const resolved = resolveTargetSessionObservation(args.marketData, symbol, target);
    if (!resolved.ok) {
      if (resolved.reason === 'ambiguous') ambiguousSymbols.push(symbol);
      else missingSymbols.push(symbol);
    }
  }
  if (ambiguousSymbols.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: null,
      missingSymbols: [...new Set(ambiguousSymbols)].sort(),
      reason: 'ambiguous_session_observation',
      detail: `ambiguous_observation_for_${target}`,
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
    if (rows.length < VAMS_MIN_OBSERVATIONS_AT_ASOF) {
      historyGaps.push(`${symbol}:VAMS`);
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

  // Candidate as-of after excluding later-session bars must equal the target.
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

  // Later-session bars may exist in the fetch window; they must not participate in candidate as-of
  // (already excluded via bound). Require every mandatory series' bounded latest is the target.
  for (const symbol of mandatory) {
    const boundedLatest = getLatestDateKey(
      filterMarketDataOnOrBeforeSession(args.marketData, target),
      symbol
    );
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
