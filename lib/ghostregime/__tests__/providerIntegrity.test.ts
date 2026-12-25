import assert from 'node:assert/strict';
import { it } from 'node:test';
import { DefaultMarketDataProvider } from '../marketData';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';
import { inspectFreeCandidates as inspect } from '../../../scripts/ghostregime/research/provider-integrity';

const target = '2026-12-15';
const btc = 'BTC-USD';
function history(symbol: string) {
  return Array.from({ length: 610 }, (_, i) => addCalendarDaysIso(target, i - 609))
    .filter(d => symbol === btc || isUsEquityTradingSession(d))
    .map(day => ({ symbol, date: new Date(day), close: 100 }));
}
const spy = history('SPY');
const coin = history(btc);

it('reproduces the Dec 15 stale chart path with the current router entirely mocked', async t => {
  const hosts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const host = new URL(String(input)).hostname;
    hosts.push(host);
    if (host.includes('stooq')) return new Response('blocked', { status: 403 });
    if (!host.includes('yahoo')) throw new Error('unexpected host');
    const stale = spy.slice(-413, -1);
    return Response.json({ chart: { result: [{
      meta: { symbol: 'SPY' },
      timestamp: stale.map(x => x.date.getTime() / 1000),
      indicators: { quote: [{ close: stale.map(x => x.close) }] },
    }], error: null } });
  });
  const provider = new DefaultMarketDataProvider();
  const rows = await provider.getHistoricalPrices(['SPY'], spy[0].date, new Date(target));
  assert.equal(provider.getDiagnostics().resolvedIds.SPY, 'yahoo:SPY');
  assert.equal(rows.length, 412);
  assert.ok(hosts.every(h => h.includes('stooq') || h.includes('yahoo')));
  assert.deepEqual(inspect('SPY', target, { Yahoo: rows }), { source: null, rejected: { Yahoo: 'missing' } });
});

it('keeps source priority but rejects stale successes without splicing', () => {
  assert.equal(inspect('SPY', target, { Stooq: spy, Yahoo: spy }).source, 'Stooq');
  assert.equal(inspect('SPY', target, { Stooq: spy.slice(0, -1), Yahoo: spy }).source, 'Yahoo');
  assert.equal(inspect('SPY', target, { Stooq: spy.slice(0, -1), Yahoo: spy.slice(-1) }).source, null);
  assert.equal(inspect('HYG', target, { Yahoo: history('HYG').slice(-63) }).source, 'Yahoo');
});

it('does not count a later BTC bar or skip a weekend', () => {
  const later = { ...coin[0], date: new Date('2026-12-16') };
  const missing = [...coin.slice(-599, -1), later];
  assert.equal(missing.length, 599);
  assert.deepEqual(inspect(btc, target, { Yahoo: missing, Stooq: coin }),
    { source: 'Stooq', rejected: { Yahoo: 'missing' } });
  assert.equal(inspect(btc, target, { Yahoo: [...coin, later] }).source, 'Yahoo');
  assert.equal(inspect(btc, target, { Yahoo: coin.filter((_, i) => i !== coin.length - 3) }).source, null);
});

it('blocks malformed, duplicate, wrong-symbol and incomplete histories', () => {
  const last = spy[spy.length - 1];
  for (const rows of [[...spy, last], [...spy, spy[10]], spy.slice(-399),
    spy.filter((_, i) => i !== spy.length - 4),
    ...[{ close: 0 }, { returns: NaN }, { date: new Date(NaN) }, { symbol: 'GLD' }]
      .map(p => [...spy.slice(0, -1), { ...last, ...p }])]) {
    assert.equal(inspect('SPY', target, { Stooq: rows }).source, null);
  }
});

it('honors holidays, supported calendar and instrument boundaries', () => {
  for (const day of ['2026-11-26', '2026-12-13', '2028-01-03', '2026-02-30']) {
    assert.throws(() => inspect('SPY', day, {}), /INVALID_TARGET/);
  }
  assert.throws(() => inspect('PDBC', target, {}), /UNSUPPORTED_SYMBOL/);
});
