import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';
import { compareProviderPanels as compare } from '../../../scripts/ghostregime/research/provider-study';

const target = '2026-12-18';
const etfs = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
const days = Array.from({ length: 610 }, (_, i) => addCalendarDaysIso(target, i - 609));
function history(symbol: string, slope = 0.1) {
  return days.filter(day => symbol === 'BTC-USD' || isUsEquityTradingSession(day)).slice(-400)
    .map((day, i) => ({ symbol, date: new Date(day), close: symbol === 'VIX' ? 20 :
      100 + slope * i + (i % 2) * 0.2, returns: NaN }));
}
function fixture() {
  return { yahoo: [...etfs, 'BTC-USD'].flatMap(s => history(s)),
    marketstack: etfs.flatMap(s => history(s)), kraken: history('BTC-USD'),
    controls: [...history('VIX'), ...history('PDBC')] };
}

it('rebuilds returns without mutating inputs and preserves identical votes and weights', async () => {
  const input = fixture();
  const result = await compare(target, input);
  assert.deepEqual(result.yahoo, result.combined);
  assert.equal(result.differences.length, 9);
  assert.ok(result.differences.every(d => !d.maxAbsoluteGapBps && d.yahoo.vol63Annualized > 0));
  assert.ok(result.yahoo.coreVotes.length >= 8);
  assert.ok(Number.isNaN(input.kraken[1].returns));
});

it('isolates BTC sizing and ETF vote changes with fixed noncandidate inputs', async () => {
  const input = fixture();
  input.kraken = history('BTC-USD', -0.1);
  input.marketstack = etfs.flatMap(s => history(s, ['SPY','HYG','EEM'].includes(s) ? -0.1 : 0.1));
  const { yahoo, marketstackOnly, krakenOnly, combined } = await compare(target, input);
  assert.deepEqual(krakenOnly.coreVotes, yahoo.coreVotes);
  assert.equal(krakenOnly.state.regime, yahoo.state.regime);
  assert.notEqual(krakenOnly.state.btc_actual, yahoo.state.btc_actual);
  assert.notEqual(marketstackOnly.state.regime, yahoo.state.regime);
  assert.equal(combined.state.regime, marketstackOnly.state.regime);
  assert.equal(combined.state.btc_actual, 0);
  assert.ok(combined.state.cash > marketstackOnly.state.cash);
});

it('detects historical close divergence even when target prices agree', async () => {
  const input = fixture();
  input.kraken[148].close *= 2;
  const d = (await compare(target, input)).differences.find(r => r.symbol === 'BTC-USD')!;
  assert.equal(d.targetGapBps, 0);
  assert.equal(d.maxAbsoluteGapBps, 10000);
  assert.notEqual(d.yahoo.tr252, d.candidate.tr252);
});

it('rejects missing controls, gaps, duplicate dates, future bars, bad prices and wrong lanes', async () => {
  const f = fixture();
  await assert.rejects(compare(target, { ...f, controls: [] }), /WINDOW_LENGTH/);
  await assert.rejects(compare(target, { ...f, kraken: f.kraken.slice(1) }), /WINDOW_LENGTH/);
  await assert.rejects(compare(target, { ...f, marketstack: f.kraken }), /UNEXPECTED_SYMBOL/);
  for (const date of [f.kraken[2].date, new Date('2026-12-19')]) {
    const g = fixture();
    g.kraken[1].date = date;
    await assert.rejects(compare(target, g), /SESSION_MISMATCH/);
  }
  f.yahoo[0].close = Infinity;
  await assert.rejects(compare(target, f), /INVALID_CLOSE/);
  await assert.rejects(compare('2026-12-19', f), /INVALID_TARGET/);
});
