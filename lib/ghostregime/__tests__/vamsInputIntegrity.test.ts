import assert from 'node:assert/strict';
import { it } from 'node:test';
import { parseYahooChartBody } from '../yahooChart';
import { DefaultMarketDataProvider } from '../marketData';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';
import { TARGET_SESSION_MANDATORY_SYMBOLS, validateTargetSessionCompleteness } from '../targetSession';
import { computeVamsScore, vamsScoreToState } from '../vams';
import type { MarketDataPoint } from '../types';

const target = '2026-12-18';
const days = Array.from({ length: 610 }, (_, i) => addCalendarDaysIso(target, i - 609));
const sessions = days.filter(isUsEquityTradingSession);
function chart(swapped: boolean) {
  const pairs = sessions.slice(-400).map((day, i) => [Date.parse(day) / 1000, 100 + i * 0.02 + (i % 2) * 0.5]);
  if (swapped) [pairs[350], pairs[395]] = [pairs[395], pairs[350]];
  const body = { chart: { result: [{ timestamp: pairs.map(p => p[0]),
    indicators: { quote: [{ close: pairs.map(p => p[1]) }] } }] } };
  return parseYahooChartBody('SPY', body, new Date(days[0]), new Date(target)).data;
}

it('keeps ordered Yahoo scores unchanged and pairs returns by chronological close', () => {
  const ordered = chart(false);
  assert.ok(Math.abs(computeVamsScore(ordered, 'SPY') - 0.5220119672432796) < 1e-12);
  const shuffled = chart(true);
  assert.equal(vamsScoreToState(computeVamsScore(shuffled, 'SPY')), 2);
  assert.deepEqual(shuffled, ordered);
});

it('orders Stooq prices before calculating adjacent returns', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(
    'Date,Open,High,Low,Close,Volume\n2026-12-18,1,1,1,110,1\n2026-12-17,1,1,1,100,1'));
  const rows = await new DefaultMarketDataProvider().getHistoricalPrices(['SPY'], new Date(days[0]), new Date(target));
  assert.deepEqual(rows.map(r => r.returns), [0, 0.1]);
});

function panel(): MarketDataPoint[] {
  return TARGET_SESSION_MANDATORY_SYMBOLS.flatMap(symbol =>
    (symbol === 'BTC-USD' ? days : sessions).slice(-401).map(day => ({
      symbol, date: new Date(day), close: 100, returns: 0,
    })));
}
function verify(marketData: MarketDataPoint[]) {
  return validateTargetSessionCompleteness({ marketData, targetSessionDate: target });
}

it('accepts genuine zero returns and ignores data outside the volatility window', () => {
  const rows = panel();
  delete rows.filter(r => r.symbol === 'SPY').at(-64)!.returns;
  assert.ok(verify(rows).ok);
});

for (const symbol of ['SPY', 'GLD', 'BTC-USD']) {
  it(symbol + ' rejects absent and inconsistent returns even at the oldest volatility boundary', () => {
    const rows = panel();
    const first = rows.filter(r => r.symbol === symbol).at(-63)!;
    delete first.returns;
    assert.equal(verify(rows).reason, 'invalid_history_observation');
    first.returns = 0.01;
    assert.equal(verify(rows).reason, 'invalid_history_observation');
  });
  it(symbol + ' rejects an interior gap despite a spare older observation', () => {
    const rows = panel();
    const index = rows.findIndex(r => r.symbol === symbol &&
      r.date.toISOString().startsWith(symbol === 'BTC-USD' ? '2026-12-13' : '2026-12-15'));
    assert.ok(index >= 0);
    rows.splice(index, 1);
    assert.equal(verify(rows).reason, 'insufficient_history');
  });
}

it('orders CBOE quotes before deriving returns', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Date,Close\n12/18/2026,22\n12/17/2026,20'));
  const rows = await new DefaultMarketDataProvider().getHistoricalPrices(['VIX'], new Date(days[0]), new Date('2026-12-19'));
  assert.deepEqual(rows.map(r => r.returns), [0, 0.1]);
});

it('rejects a weekend ETF row inserted between valid sessions', () => {
  const rows = panel();
  rows.push({ symbol: 'SPY', date: new Date('2026-12-13'), close: 100, returns: 0 });
  assert.equal(verify(rows).reason, 'insufficient_history');
});
