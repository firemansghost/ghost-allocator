/** Synthetic Yahoo chart fixtures only. No transport, normalization or provider selection. */
import { MARKET_SYMBOLS, TR_63, TR_126, TR_252, VAMS_MIN_OBSERVATIONS_AT_ASOF } from '../../../lib/ghostregime/config';
import { calculateReturn, calculateStdDev } from '../../../lib/ghostregime/dataWindows';
import { isValidRequiredPrice } from '../../../lib/ghostregime/targetSession';
import { isUsEquityTradingSession } from '../../../lib/ghostregime/usEquityCalendar';
import { planRecovery, type RecoveryInput } from './recovery-plan';

const day = 86400;
function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}
function only(value: unknown) {
  return record(Array.isArray(value) && value.length === 1 ? value[0] : undefined);
}

type State = 'invalid' | 'missing_target' | 'interior_gap' | 'complete';
export function inspectBtc(raw: unknown, target: string, asOfSeconds: number) {
  const warnings: string[] = [];
  const closes = new Map<number, number>();
  let excluded = 0;
  const report = (state: State, reason: string) => ({
    state, reason, warnings, eligible: closes.size, excluded,
  });
  const invalid = (reason: string) => report('invalid', reason);
  if (typeof target !== 'string' || !isUsEquityTradingSession(target)) return invalid('target');
  const end = Date.parse(target + 'T00:00:00Z') / 1000;
  if (!Number.isSafeInteger(asOfSeconds) || asOfSeconds >= 1e11 || asOfSeconds < end + day)
    return invalid('cutoff');

  const chart = record(record(raw).chart);
  const result = only(chart.result);
  const meta = record(result.meta);
  if (chart.error !== null || meta.symbol !== MARKET_SYMBOLS.BTC_USD ||
      meta.currency !== 'USD' || meta.instrumentType !== 'CRYPTOCURRENCY' ||
      meta.dataGranularity !== '1d' || meta.gmtoffset !== 0 || meta.exchangeTimezoneName !== 'UTC')
    return invalid('identity_or_interval');
  const times = result.timestamp;
  const prices = only(record(result.indicators).quote).close;
  if (!Array.isArray(times) || !Array.isArray(prices) || !times.length || prices.length !== times.length)
    return invalid('alignment');

  const seen = new Set<number>();
  for (let i = 0; i < times.length; i++) {
    const t = times[i], value = prices[i];
    if (!Number.isSafeInteger(t) || t < Date.UTC(2009, 0, 3) / 1000 || t > asOfSeconds || t % day !== 0)
      return invalid('timestamp');
    if (seen.has(t)) return invalid('duplicate');
    seen.add(t);
    if (!isValidRequiredPrice(value)) return invalid('close');
    if (t > end) excluded++;
    else closes.set(t, value);
  }

  if (!closes.has(end)) return report('missing_target', 'absent');
  for (let i = 1; i < TR_252; i++) {
    if (!closes.has(end - i * day)) return report('interior_gap', 'active_day_missing');
  }
  if (closes.size < VAMS_MIN_OBSERVATIONS_AT_ASOF) return invalid('depth');
  if ([...closes.keys()].some(t => t < end && !closes.has(t + day))) warnings.push('older_gap');

  const at = (offset: number) => closes.get(end - offset * day)!;
  const changes = Array.from({ length: TR_63 }, (_, i) => calculateReturn(at(TR_63 - i), at(TR_63 - i - 1)));
  if (![...changes, calculateReturn(at(TR_126 - 1), at(0)), calculateReturn(at(TR_252 - 1), at(0))]
      .every(Number.isFinite)) return invalid('return');
  const vol = calculateStdDev(changes) * Math.sqrt(252);
  if (!Number.isFinite(vol)) return invalid('volatility');
  if (vol === 0) warnings.push('zero_volatility');
  return report('complete', 'covered');
}

/** Replace any claimed BTC state. Retain the planner's mandatory-panel and vintage checks. */
export function studyBtcRecovery(input: RecoveryInput, raw: unknown, asOfSeconds: number) {
  const btc = inspectBtc(raw, input.target, asOfSeconds);
  const evidence = input.evidence.map(e => e.symbol === MARKET_SYMBOLS.BTC_USD ? { ...e, state: btc.state } : e);
  return { btc, plan: planRecovery({ ...input, evidence }) };
}
