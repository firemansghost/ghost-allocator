/** Private, offline sensitivity study. Inputs are normalized raw USD closes.
 * The caller must verify instrument identity, close basis and interval boundaries.
 * No collection, publication, routing, or production state writes.
 */
import { MARKET_SYMBOLS, TR_126, TR_252, TR_63, VAMS_MIN_OBSERVATIONS_AT_ASOF } from '../../../lib/ghostregime/config';
import { calculateStdDev, calculateTR, getReturnsForWindow } from '../../../lib/ghostregime/dataWindows';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../../../lib/ghostregime/marketstackEod';
import { computeOptionBVotes } from '../../../lib/ghostregime/regimeCore';
import type { MarketDataPoint } from '../../../lib/ghostregime/types';
import { addCalendarDaysIso, isDateWithinCalendarCoverage, isUsEquityTradingSession } from '../../../lib/ghostregime/usEquityCalendar';
import { computeVamsScore } from '../../../lib/ghostregime/vams';
import { computeResearchModelState } from './model-state';

const btc = MARKET_SYMBOLS.BTC_USD;
const etfs = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
const controls = [MARKET_SYMBOLS.VIX, MARKET_SYMBOLS.PDBC];

function calendar(target: string, daily: boolean) {
  const days: string[] = [];
  for (let day = target; days.length < VAMS_MIN_OBSERVATIONS_AT_ASOF; day = addCalendarDaysIso(day, -1)) {
    if (!isDateWithinCalendarCoverage(day)) throw new Error('CALENDAR_EXHAUSTED');
    if (daily || isUsEquityTradingSession(day)) days.push(day);
  }
  return days.reverse();
}

function finite(n: number) {
  if (!Number.isFinite(n)) throw new Error('NONFINITE_RESULT');
  return n;
}

function panel(input: MarketDataPoint[], symbols: string[], sessions: string[], daily: string[]) {
  if (input.some(r => !symbols.includes(r.symbol))) throw new Error('UNEXPECTED_SYMBOL');
  return new Map(symbols.map(symbol => {
    const days = symbol === btc ? daily : sessions;
    const rows = input.filter(r => r.symbol === symbol);
    if (rows.length !== days.length) throw new Error('WINDOW_LENGTH');
    const series = rows.map(({ date, close }, i) => {
      if (date?.getTime() !== Date.parse(days[i])) throw new Error('SESSION_MISMATCH');
      if (!Number.isFinite(close) || close <= 0) throw new Error('INVALID_CLOSE');
      const prior = rows[i - 1]?.close;
      return { symbol, close, date: new Date(date), returns: i ? finite((close - prior) / prior) : 0 };
    });
    return [symbol, series] as const;
  }));
}

function measures(rows: MarketDataPoint[]) {
  const symbol = rows[0].symbol;
  const vol = finite(calculateStdDev(getReturnsForWindow(rows, symbol, TR_63)) * Math.sqrt(252));
  const driver = symbol === btc || symbol === MARKET_SYMBOLS.SPY || symbol === MARKET_SYMBOLS.GLD;
  if (driver && !vol) throw new Error('ZERO_DRIVER_VOLATILITY');
  return { tr126: finite(calculateTR(rows, TR_126)), tr252: finite(calculateTR(rows, TR_252)),
    vol63Annualized: vol, vams: driver ? finite(computeVamsScore(rows, symbol)) : null };
}

async function scenario(series: Map<string, MarketDataPoint[]>, target: Date) {
  const data = [...series.values()].flat();
  const votes = computeOptionBVotes(data, target);
  const state = await computeResearchModelState(data, target, { satelliteData: [] });
  const receipts = [...votes.risk_receipts ?? [], ...votes.inflation_receipts ?? []];
  return { state, coreVotes: receipts.map(({ key, vote }) => ({ key, vote })) };
}

/** Exactly one sorted, complete window per series. Keep both controls identical.
 * Separate arms prevent a joint comparison from masking offsetting effects.
 */
export async function compareProviderPanels(target: string, input: {
  yahoo: MarketDataPoint[]; marketstack: MarketDataPoint[]; kraken: MarketDataPoint[];
  controls: MarketDataPoint[];
}) {
  if (!isUsEquityTradingSession(target)) throw new Error('INVALID_TARGET');
  const sessions = calendar(target, false);
  const daily = calendar(target, true);
  const read = (rows: MarketDataPoint[], symbols: string[]) => panel(rows, symbols, sessions, daily);
  const base = read(input.yahoo, [...etfs, btc]);
  const stocks = read(input.marketstack, etfs);
  const coin = read(input.kraken, [btc]);
  const fixed = read(input.controls, controls);
  const differences = [...stocks, ...coin].map(([symbol, candidate]) => {
    const reference = base.get(symbol)!;
    const gaps = candidate.map((row, i) => finite((row.close / reference[i].close - 1) * 10000));
    return { symbol, targetGapBps: gaps[gaps.length - 1], maxAbsoluteGapBps: Math.max(...gaps.map(Math.abs)),
      yahoo: measures(reference), candidate: measures(candidate) };
  });
  const run = (...arms: Map<string, MarketDataPoint[]>[]) =>
    scenario(new Map([...fixed, ...base, ...arms.flatMap(arm => [...arm])]), new Date(target));
  return { target, differences, yahoo: await run(), marketstackOnly: await run(stocks),
    krakenOnly: await run(coin), combined: await run(stocks, coin) };
}
