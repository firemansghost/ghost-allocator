import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { DefaultMarketDataProvider } from '../marketData';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';
import { marketPointDateKey, validateTargetSessionCompleteness } from '../targetSession';

const target = '2026-12-22';
const start = new Date('2025-01-01T00:00Z');
const end = new Date('2026-12-23T16:00Z');
const prior = '2026-12-21';
const later = '2026-12-23';
const symbols = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];

function providers(t: TestContext, csvDays: string[], yahooDays: string[]) {
  const hosts: string[] = [];
  // Simulate an open paid gate. An incomplete free chart must never create paid eligibility.
  const original = process.env;
  process.env = { ...original, NODE_ENV: 'production', VERCEL_ENV: 'production', NEXT_PHASE: '',
    MARKETSTACK_ACCESS_KEY: 'fixture', ALLOW_MARKETSTACK_FALLBACK: 'true',
    DISABLE_MARKETSTACK_FALLBACK: 'false' };
  t.after(() => { process.env = original; });
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const host = new URL(String(input)).hostname;
    hosts.push(host);
    if (host.includes('stooq')) {
      if (!csvDays.length) return new Response('', { status: 403 });
      return new Response(['Date,Open,High,Low,Close,Volume',
        ...csvDays.map(day => day + ',1,2,1,2,100')].join('\n'));
    }
    if (!host.includes('yahoo')) throw new Error('unexpected host');
    return Response.json({ chart: { result: [{
      meta: { symbol: new URL(String(input)).pathname.split('/').pop() },
      timestamp: yahooDays.map(day => Date.parse(day + 'T15:00Z') / 1000),
      indicators: { quote: [{ close: yahooDays.map(() => 10) }] },
    }] } });
  });
  return { provider: new DefaultMarketDataProvider(), hosts };
}

it('uses one whole Yahoo series when nonempty Stooq skipped the target', async t => {
  const { provider, hosts } = providers(t, [prior, later], [prior, target, later]);
  const rows = await provider.getHistoricalPrices(['SPY'], start, end, target);
  assert.deepEqual(rows.map(r => marketPointDateKey(r.date)), [prior, target]);
  assert.ok(rows.every(r => r.close === 10));
  assert.equal(provider.getDiagnostics().resolvedIds.SPY, 'yahoo:SPY');
  assert.equal(provider.getDiagnostics().errors.SPY, undefined);
  assert.match(provider.getDiagnostics().feed_routing?.SPY ?? '', /target_missing/);
  assert.equal(hosts.length, 2);
});

for (const days of [[prior], [prior, later], [target, target]]) {
  it('keeps rejected Yahoo observations for diagnosis only: ' + days.join(','), async t => {
    const { provider, hosts } = providers(t, [], days);
    const rows = await provider.getHistoricalPrices(symbols, start, end, target);
    const diag = provider.getDiagnostics();
    for (const symbol of symbols) {
      assert.match(diag.errors[symbol], /target_(missing|duplicate) for 2026-12-22/);
      assert.match(diag.feed_routing?.[symbol] ?? '',
        days.includes(target) ? /target_duplicate/ : /target_missing/);
    }
    assert.equal(hosts.length, 2 * symbols.length);
    assert.ok(hosts.every(h => h.includes('stooq') || h.includes('yahoo')));
    assert.equal(rows.length, symbols.length * days.filter(d => d <= target).length);
    const gate = validateTargetSessionCompleteness({
      marketData: rows, targetSessionDate: target, latestPersistedDate: prior,
    });
    assert.equal(gate.ok, false);
    if (!gate.ok) for (const symbol of symbols) assert.ok(gate.missingSymbols.includes(symbol));
  });
}

it('never turns a new free retry into a paid request if Yahoo is empty', async t => {
  const { provider, hosts } = providers(t, [prior], []);
  const rows = await provider.getHistoricalPrices(['SPY'], start, end, target);
  assert.deepEqual(rows.map(r => marketPointDateKey(r.date)), [prior]);
  assert.equal(hosts.length, 2);
  assert.equal(provider.getDiagnostics().marketstack_probe, undefined);
});

it('retains Stooq priority, and leaves callers without a target unchanged', async t => {
  const { provider, hosts } = providers(t, [prior, target], []);
  await provider.getHistoricalPrices(['SPY'], start, end, target);
  await provider.getHistoricalPrices(['SPY'], start, end);
  assert.equal(hosts.length, 2);
  assert.ok(hosts.every(h => h.includes('stooq')));
});

it('preserves duplicate Stooq evidence without searching for a better-looking answer', async t => {
  const { provider, hosts } = providers(t, [target, target], [target]);
  const rows = await provider.getHistoricalPrices(['SPY'], start, end, target);
  assert.equal(rows.length, 2);
  assert.equal(hosts.length, 1);
  assert.match(provider.getDiagnostics().errors.SPY, /target_duplicate/);
});

it('does not fill a short Yahoo series with older Stooq observations', async t => {
  const { provider, hosts } = providers(t, [prior, later], [target]);
  const rows = await provider.getHistoricalPrices(['SPY'], start, end, target);
  assert.equal(hosts.length, 2);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].close, 10);
});
