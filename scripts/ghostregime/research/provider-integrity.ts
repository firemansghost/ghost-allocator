/** Offline comparison on normalized histories. No provider calls or production routing. */
import { MARKET_SYMBOLS, TR_63, VAMS_MIN_OBSERVATIONS_AT_ASOF } from '../../../lib/ghostregime/config';
import { isMarketstackEtfFallbackSymbol } from '../../../lib/ghostregime/marketstackEod';
import {
  TARGET_SESSION_VAMS_SYMBOLS, isValidObservationDate, marketPointDateKey,
  resolveTargetSessionObservation, validateBoundedSeriesIntegrity,
} from '../../../lib/ghostregime/targetSession';
import type { MarketDataPoint } from '../../../lib/ghostregime/types';
import {
  addCalendarDaysIso, isDateWithinCalendarCoverage, isUsEquityTradingSession,
} from '../../../lib/ghostregime/usEquityCalendar';

type Source = 'Stooq' | 'Yahoo';
type Candidates = Partial<Record<Source, MarketDataPoint[]>>;

function rejection(rows: MarketDataPoint[], symbol: string, target: string, btc: boolean) {
  if (rows.some(r => r?.symbol !== symbol || !isValidObservationDate(r.date))) return 'identity_or_date';
  const match = resolveTargetSessionObservation(rows, symbol, target);
  if (!match.ok) return match.reason;
  const check = validateBoundedSeriesIntegrity(rows, target, [symbol]);
  if (!check.ok) return check.reason;
  const dates = new Set(rows.map(r => marketPointDateKey(r.date)));
  const required = TARGET_SESSION_VAMS_SYMBOLS.some(s => s === symbol)
    ? VAMS_MIN_OBSERVATIONS_AT_ASOF : TR_63;
  // A later bar or an extra old observation cannot replace an interior gap.
  let day = target;
  let count = 0;
  while (count < required) {
    if (!isDateWithinCalendarCoverage(day)) return 'calendar_exhausted';
    if (btc || isUsEquityTradingSession(day)) {
      if (!dates.has(day)) return 'history_gap';
      count++;
    } else if (dates.has(day)) return 'unexpected_session';
    day = addCalendarDaysIso(day, -1);
  }
  return null;
}

/** Propose one source or abstain. Never splice histories or authorize paid access. */
export function inspectFreeCandidates(symbol: string, target: string, candidates: Candidates) {
  const btc = symbol === MARKET_SYMBOLS.BTC_USD;
  if (!btc && !isMarketstackEtfFallbackSymbol(symbol)) throw new Error('UNSUPPORTED_SYMBOL');
  if (!isUsEquityTradingSession(target)) throw new Error('INVALID_TARGET');
  const order: Source[] = btc ? ['Yahoo', 'Stooq'] : ['Stooq', 'Yahoo'];
  const rejected: Partial<Record<Source, string>> = {};
  for (const source of order) {
    const rows = candidates[source];
    if (!rows) continue;
    const reason = rejection(rows, symbol, target, btc);
    if (!reason) return { source, rejected };
    rejected[source] = reason;
  }
  return { source: null, rejected };
}
