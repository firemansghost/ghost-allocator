import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';
import { parseV2Eod, simulateV2Budget } from '../../../scripts/ghostregime/research/marketstack-v2';

const spec = { symbol: 'SPY', exchange: 'ARCX', first: '2026-12-14', target: '2026-12-18' };
const rows = [14, 15, 16, 17, 18].map(day => ({
  symbol: spec.symbol, exchange: spec.exchange, date: '2026-12-' + day + 'T00:00:00+0000',
  price_currency: 'usd', close: 100 + day, adj_close: 5,
}));
const pagination = { offset: 0, limit: 5, total: 5, count: 5 };
const body = { data: rows, pagination };
const usage = { cycle: 'test-cycle', target: spec.target, accountUsed: 40,
  regimeUsed: 8, reservedSymbols: [], reconciled: true };
const enabled: NodeJS.ProcessEnv = { ALLOW_MARKETSTACK_FALLBACK: 'true', NODE_ENV: 'production' };

it('normalizes a complete unordered raw series with no adjusted substitution', () => {
  const parsed = parseV2Eod(spec, { data: [...rows].reverse(), pagination });
  assert.deepEqual(parsed.map(r => r.close), [114, 115, 116, 117, 118]);
  assert.equal(parsed[0].session, spec.first);
  assert.equal(parsed[4].session, spec.target);
  assert.equal('adj_close' in parsed[0], false);
});

it('rejects mixed identities, ambiguous prices, duplicate and shifted dates', () => {
  for (const change of [{ symbol: 'GLD' }, { exchange: 'XNAS' }, { price_currency: 'EUR' },
    { close: 0 }, { close: -1 }, { close: NaN }, { close: Infinity }, { close: null }, { close: '1' },
    { date: rows[0].date }, { date: '2026-12-19T00:00:00Z' }, { date: '2026-12-15T15:00:00Z' }]) {
    const data = [...rows];
    data[1] = { ...rows[1], ...change } as typeof rows[number];
    assert.throws(() => parseV2Eod(spec, { data, pagination }));
  }
});

it('fails on partial pages, hidden errors and bad payloads without echoing provider text', () => {
  for (const patch of [{ count: 4 }, { total: 6 }, { offset: 1 }, { limit: 4 }, { total: '5' }]) {
    assert.throws(() => parseV2Eod(spec, { ...body, pagination: { ...pagination, ...patch } }), /INCOMPLETE_PAGE/);
  }
  for (const value of [null, {}, [], { ...body, data: rows.slice(1) }, { ...body, error: 'private' }]) {
    assert.throws(() => parseV2Eod(spec, value), /^(Error: )(INVALID_OBJECT|INVALID_RESPONSE|INCOMPLETE_PAGE)$/);
  }
});

it('plans one page per ticker and spends all eight virtual slots without fetch', t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('network forbidden'); });
  const budget = simulateV2Budget(usage, usage.cycle);
  let count = 0;
  for (const symbol of MARKETSTACK_ETF_FALLBACK_SYMBOLS) {
    const plan = budget.reserve({ ...spec, symbol }, enabled);
    assert.equal(plan.simulationOnly, true);
    assert.equal(plan.targetUsed, ++count);
    assert.equal(plan.params.limit, 5);
    assert.equal(plan.accountUsed, 40 + count);
    assert.equal(plan.regimeUsed, 8 + count);
    assert.equal(plan.params.symbols, symbol);
    assert.equal('access_key' in plan.params, false);
  }
  assert.equal(count, 8);
  assert.throws(() => budget.reserve(spec, enabled), /RETRY_BLOCKED/);
  assert.equal(fetch.mock.callCount(), 0);
});

it('preserves all existing environment blocks and debits only on success', () => {
  const budget = simulateV2Budget(usage, usage.cycle);
  for (const env of [{}, { ...enabled, DISABLE_MARKETSTACK_FALLBACK: 'true' },
    { ...enabled, VERCEL_ENV: 'preview' }, { ...enabled, NODE_ENV: 'test' as const },
    { ...enabled, NEXT_PHASE: 'phase-production-build' }]) {
    assert.throws(() => budget.reserve(spec, env as NodeJS.ProcessEnv), /GUARD_BLOCKED/);
  }
  assert.equal(budget.reserve(spec, enabled).targetUsed, 1);
  assert.throws(() => parseV2Eod(spec, {}));
  assert.throws(() => budget.reserve(spec, enabled), /RETRY_BLOCKED/);
});

it('rejects unknown, stale and inconsistent counters and previous reservations', () => {
  for (const patch of [{ reconciled: false }, { cycle: 'old' }, { accountUsed: NaN }, { regimeUsed: -1 },
    { regimeUsed: 42 }, { regimeUsed: 1.5 }, { reservedSymbols: ['SPY', 'SPY'] }, { reservedSymbols: ['VIX'] }]) {
    assert.throws(() => simulateV2Budget({ ...usage, ...patch }, usage.cycle), /UNRECONCILED/);
  }
  const budget = simulateV2Budget({ ...usage, reservedSymbols: ['SPY'] }, usage.cycle);
  assert.throws(() => budget.reserve(spec, enabled), /RETRY_BLOCKED/);
});

it('blocks at both monthly ceilings and respects holiday windows', () => {
  for (const counters of [{ accountUsed: 7999 }, { accountUsed: 500, regimeUsed: 199 }]) {
    const budget = simulateV2Budget({ ...usage, ...counters }, usage.cycle);
    budget.reserve(spec, enabled);
    assert.throws(() => budget.reserve({ ...spec, symbol: 'GLD' }, enabled), /QUOTA_BLOCKED/);
  }
  const budget = simulateV2Budget({ ...usage, target: '2026-11-27' }, usage.cycle);
  assert.throws(() => budget.reserve(spec, enabled), /TARGET_MISMATCH/);
  const holiday = { ...spec, first: '2026-11-25', target: '2026-11-27' };
  assert.throws(() => budget.reserve({ ...holiday, first: '2026-11-26' }, enabled), /INVALID_WINDOW/);
  assert.throws(() => budget.reserve({ ...holiday, symbol: 'PDBC' }, enabled), /INVALID_IDENTITY/);
  assert.equal(budget.reserve(holiday, enabled).params.limit, 2);
});
