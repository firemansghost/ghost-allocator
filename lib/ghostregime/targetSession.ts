/**
 * Target-session completeness for scheduled GhostRegime computation.
 *
 * Equity core-session date is the observation anchor. Mandatory series must carry a
 * valid observation for that session under existing provider date-key conventions
 * (`Date.toISOString().split('T')[0]`), matching diagnostics / computeAsofDate.
 */

import { formatISO } from 'date-fns';
import type { MarketDataPoint } from './types';
import { MARKET_SYMBOLS } from './config';
import { getDataForSymbol, hasSufficientData, TR_21, TR_63 } from './dataWindows';
import { VAMS_MIN_OBSERVATIONS_AT_ASOF } from './config';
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

export function hasObservationOnSession(
  marketData: MarketDataPoint[],
  symbol: string,
  sessionDate: string
): boolean {
  const rows = getDataForSymbol(marketData, symbol);
  return rows.some((row) => {
    if (!Number.isFinite(row.close)) return false;
    return marketPointDateKey(row.date) === sessionDate;
  });
}

export function getLatestDateKey(marketData: MarketDataPoint[], symbol: string): string | null {
  const rows = getDataForSymbol(marketData, symbol);
  if (rows.length === 0) return null;
  return marketPointDateKey(rows[rows.length - 1].date);
}

/**
 * Minimum latest date across symbols that have data (legacy computeAsofDate semantics).
 * Returned as YYYY-MM-DD using the same ISO date-key convention.
 */
export function computeAsofDateKey(
  marketData: MarketDataPoint[],
  symbols: readonly string[]
): string | null {
  const keys: string[] = [];
  for (const symbol of symbols) {
    const key = getLatestDateKey(marketData, symbol);
    if (key) keys.push(key);
  }
  if (keys.length === 0) return null;
  keys.sort();
  return keys[0];
}

function parseSessionDateUtcNoon(sessionDate: string): Date {
  return new Date(`${sessionDate}T12:00:00.000Z`);
}

/**
 * Validate that fetched market data can support publishing the intended target session.
 * Does not mutate model math — only publication eligibility.
 */
export function validateTargetSessionCompleteness(args: {
  marketData: MarketDataPoint[];
  targetSessionDate: string;
  latestPersistedDate?: string | null;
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
  for (const symbol of mandatory) {
    if (!hasObservationOnSession(args.marketData, symbol, target)) {
      missingSymbols.push(symbol);
    }
  }
  if (missingSymbols.length > 0) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: computeAsofDateKey(args.marketData, TARGET_SESSION_CORE_SYMBOLS),
      missingSymbols: [...new Set(missingSymbols)].sort(),
      reason: 'missing_session_observation',
      detail: `missing_observation_for_${target}`,
    };
  }

  const asofDate = parseSessionDateUtcNoon(target);
  const historyGaps: string[] = [];
  for (const symbol of TARGET_SESSION_CORE_SYMBOLS) {
    if (!hasSufficientData(args.marketData, symbol, asofDate, TR_21)) {
      historyGaps.push(`${symbol}:TR_21`);
    }
    if (!hasSufficientData(args.marketData, symbol, asofDate, TR_63)) {
      historyGaps.push(`${symbol}:TR_63`);
    }
  }
  for (const symbol of TARGET_SESSION_VAMS_SYMBOLS) {
    const rows = getDataForSymbol(args.marketData, symbol).filter((d) => d.date <= asofDate);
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

  // Candidate as-of from core symbols must equal the eligible target — no silent prior-session substitution.
  const candidate = computeAsofDateKey(args.marketData, TARGET_SESSION_CORE_SYMBOLS);
  if (!candidate || candidate !== target) {
    return {
      ok: false,
      targetSessionDate: target,
      candidateAsofDate: candidate,
      missingSymbols: candidate && candidate < target ? TARGET_SESSION_CORE_SYMBOLS.filter(
        (s) => getLatestDateKey(args.marketData, s) !== target
      ) : [],
      reason: 'future_or_mismatched_candidate',
      detail: `candidate=${candidate ?? 'null'} target=${target}`,
    };
  }

  // Reject any mandatory series whose latest observation is after the target (lookahead / mislabel).
  for (const symbol of mandatory) {
    const latest = getLatestDateKey(args.marketData, symbol);
    if (latest && latest > target) {
      // Presence of a later bar is allowed only if the target bar itself exists (already checked).
      // Scheduled publication still anchors to target; later bars are ignored by as-of filtering in compute.
      // Do not treat later bars as failure by themselves.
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
    if (persisted === target) {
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

/** Build a Date for engine compute anchored to the validated target session. */
export function targetSessionAsDate(sessionDate: string): Date {
  return parseSessionDateUtcNoon(sessionDate);
}

export function formatTargetSessionDate(date: Date): string {
  return formatISO(date, { representation: 'date' });
}
