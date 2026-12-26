/** Read-only input diagnostics. Never selects a provider or authorizes publication. */
import { MARKET_SYMBOLS, TR_21, TR_63, TR_252, VAMS_MIN_OBSERVATIONS_AT_ASOF } from './config';
import { calculateReturn, calculateStdDev, getDataForSymbol } from './dataWindows';
import {
  filterMarketDataOnOrBeforeSession, marketPointDateKey, TARGET_SESSION_MANDATORY_SYMBOLS,
  TARGET_SESSION_VAMS_SYMBOLS, validateTargetSessionCompleteness,
} from './targetSession';
import type { MarketDataPoint } from './types';
import { isIsoCalendarDate, isUsEquityTradingSession } from './usEquityCalendar';
import { studyCalendar } from './studyCalendar';

type Finding = { symbol: string; reason: string; day?: string };
const ratios = [['HYG', 'IEF'], ['EEM', 'SPY'], ['TIP', 'IEF']] as const;

function checkReturns(rows: MarketDataPoint[], symbol: string, errors: Finding[], warnings: Finding[]) {
  const changes: number[] = [];
  for (let i = rows.length - TR_63; i < rows.length; i++) {
    const { close, date, returns } = rows[i];
    const expected = calculateReturn(rows[i - 1].close, close);
    if (typeof returns !== 'number' || !Number.isFinite(returns) ||
        !Number.isFinite(expected) || Math.abs(returns - expected) > 1e-12) {
      errors.push({ symbol, reason: 'return_mismatch', day: marketPointDateKey(date) });
      return;
    }
    changes.push(returns);
  }
  const vol = calculateStdDev(changes) * Math.sqrt(252);
  if (!Number.isFinite(vol)) errors.push({ symbol, reason: 'nonfinite_volatility' });
  else if (vol === 0) warnings.push({ symbol, reason: 'zero_volatility' });
}

/** Optional VIX dates must come from an independent calendar, oldest first. */
export function inspectCalculationWindows(marketData: MarketDataPoint[], target: string,
  vixSessions?: readonly string[],
  onVixComparison?: (observed: readonly string[]) => void) {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const result = () => ({ target, status: errors.length ? 'blocked' as const :
    warnings.length ? 'review' as const : 'clean' as const, errors, warnings });
  if (!isUsEquityTradingSession(target)) {
    errors.push({ symbol: 'panel', reason: 'invalid_target' });
    return result();
  }
  const existing = validateTargetSessionCompleteness({ marketData, targetSessionDate: target });
  if (!existing.ok) {
    for (const symbol of existing.missingSymbols.length ? existing.missingSymbols : ['panel']) {
      errors.push({ symbol, reason: existing.reason ?? 'baseline_rejected' });
    }
    return result();
  }

  const bounded = filterMarketDataOnOrBeforeSession(marketData, target);
  const dates = new Map<string, string[]>();
  let equity: string[], daily: string[];
  try {
    equity = studyCalendar(target, false);
    daily = studyCalendar(target, true);
  } catch (e) {
    if (!(e instanceof Error) || e.message !== 'CALENDAR_EXHAUSTED') throw e;
    errors.push({ symbol: 'panel', reason: 'calendar_exhausted' });
    return result();
  }
  for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
    const rows = getDataForSymbol(bounded, symbol);
    const keys = rows.map(r => marketPointDateKey(r.date));
    dates.set(symbol, keys.slice(-TR_63));
    if (symbol === MARKET_SYMBOLS.VIX) {
      if (!vixSessions) warnings.push({ symbol, reason: 'vix_calendar_unverified' });
      else if (vixSessions.length !== TR_21 || Array.from(vixSessions).some((d, i) =>
        !isIsoCalendarDate(d) || (i > 0 && d <= vixSessions[i - 1]) || d !== keys[keys.length - TR_21 + i])) {
        errors.push({ symbol, reason: 'vix_window' });
      }
      // Only shadow requests a copy of the actual keys compared. Early exits
      // and an absent reference calendar never signal completion.
      if (vixSessions) onVixComparison?.(keys.slice(-TR_21));
      continue;
    }
    const driver = TARGET_SESSION_VAMS_SYMBOLS.some(s => s === symbol);
    const calendar = symbol === MARKET_SYMBOLS.BTC_USD ? daily : equity;
    const required = driver ? TR_252 : TR_63;
    const active = calendar.slice(-required);
    const actual = keys.slice(-required);
    const mismatch = active.findIndex((d, i) => d !== actual[i]);
    if (mismatch >= 0) {
      const present = new Set(actual);
      errors.push({ symbol, reason: 'active_calendar', day: active.find(d => !present.has(d)) });
      continue;
    }
    if (!driver) continue;
    if (symbol !== MARKET_SYMBOLS.BTC_USD &&
        keys.filter(isUsEquityTradingSession).length < VAMS_MIN_OBSERVATIONS_AT_ASOF) {
      errors.push({ symbol, reason: 'insufficient_valid_sessions' });
    }
    checkReturns(rows, symbol, errors, warnings);
    const expected = new Set(calendar);
    const observed = new Set(keys);
    const older = calendar.slice(0, VAMS_MIN_OBSERVATIONS_AT_ASOF - required);
    for (const day of older) {
      if (!observed.has(day)) warnings.push({ symbol, reason: 'older_gap', day });
    }
    for (const day of keys) {
      if (day >= calendar[0] && !expected.has(day)) warnings.push({ symbol, reason: 'off_calendar', day });
    }
  }
  for (const [left, right] of ratios) {
    const a = dates.get(left)!;
    const b = dates.get(right)!;
    if (a.some((day, i) => day !== b[i])) errors.push({ symbol: left + '/' + right, reason: 'pair_mismatch' });
  }
  return result();
}

/** Scheduled only, after the target check. Warnings (including unverified VIX) are advisory.
 * Keep the inspector's own baseline validation so both callers share the same contract.
 */
export function scheduledWindowFailure(rows: MarketDataPoint[], target: string) {
  if (process.env.GHOSTREGIME_ENFORCE_WINDOWS !== 'true') return null;
  try {
    const { errors } = inspectCalculationWindows(rows, target);
    if (!errors.length) return null;
    // Only fixed detector labels and session keys. Never include prices or exception text.
    const first = errors[0];
    const unavailable = first.reason === 'calendar_exhausted' || first.reason === 'invalid_target';
    const affected = [...new Set(errors.map(e => e.symbol))];
    return {
      reason: unavailable ? 'CALCULATION_WINDOW_UNVERIFIED' : 'CALCULATION_WINDOW_INVALID',
      detail: [
        `window_error=${first.reason}`,
        `affected=${affected.join(',')}`,
        first.day && `window_day=${first.day}`,
      ].filter(Boolean).join('; '),
    };
  } catch {
    return { reason: 'CALCULATION_WINDOW_UNVERIFIED', detail: 'window_error=inspection_failed' };
  }
}
