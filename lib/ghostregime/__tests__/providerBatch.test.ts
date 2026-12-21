import assert from 'node:assert/strict';
import { it } from 'node:test';
import { offlineBatch } from '../../../scripts/ghostregime/research/provider-batch';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';

const usage = { target: '2026-12-18', cycle: 'fixture', accountUsed: 7992, regimeUsed: 192,
  reservedSymbols: [], reconciled: true };
const runner = () => offlineBatch(usage, usage.cycle, 'test');
const etfs = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
const daily = Array.from({ length: 411 }, (_, i) => addCalendarDaysIso('2025-11-03', i));
const equity = Array.from({ length: 592 }, (_, i) => addCalendarDaysIso('2025-05-06', i))
  .filter(isUsEquityTradingSession);
function packets() {
  const symbols = [...etfs, 'VIX', 'PDBC', 'BTC-USD', 'BTC-USD', ...etfs];
  return symbols.map((symbol, i) => ({
    symbol, source: i < 11 ? 'Yahoo' : i === 11 ? 'Kraken' : 'Marketstack',
    basis: symbol === 'VIX' ? 'index' as const : 'rawUSD' as const, vintage: 'test',
    status: 200, startMs: i * 1000, endMs: i * 1000 + 500,
    rows: (symbol === 'BTC-USD' ? daily : equity).map((day, j) =>
      ({ day, close: symbol === 'VIX' ? 20 : 100 + j * 0.1 + (j % 2) * 0.2 })),
  }));
}

it('replays 40 states and isolates a last-day shock without leaking prices or earlier effects', async () => {
  const input = packets();
  assert.equal(equity.length, 409);
  input[11].rows[410].close = 12.3456789;
  const result = await runner()(input);
  assert.ok(result.ok);
  assert.equal(result.reports.length, 10);
  assert.equal(result.reports[0].target, '2026-12-07');
  assert.deepEqual(result.receipt.attempts, { Yahoo: 11, Kraken: 1, Marketstack: 8 });
  assert.equal(result.receipt.accountReserved, 8000);
  assert.equal(result.receipt.regimeReserved, 200);
  for (const r of result.reports.slice(0, 9)) assert.deepEqual(r.combined, r.yahoo);
  const last = result.reports[9];
  assert.deepEqual(last.changed.marketstackOnly, []);
  assert.ok(last.changed.krakenOnly.includes('btc_vams_state'));
  assert.ok(last.changed.combined.includes('cash'));
  assert.ok(!JSON.stringify(result).includes('"close":'));
});

it('blocks prior target use, stale reconciliation and partial budget before starting', () => {
  for (const delta of [{ reservedSymbols: etfs }, { reservedSymbols: ['GLD'] },
    { accountUsed: 7993 }, { regimeUsed: 193 }, { reconciled: false }]) {
    assert.throws(() => offlineBatch({ ...usage, ...delta }, usage.cycle, 'test'), /BLOCKED|UNRECONCILED/);
  }
});

it('keeps a full reservation on ambiguous failure and blocks re-entry', async () => {
  const input = packets();
  input[13].endMs += 10000;
  const replay = runner();
  const r = await replay(input);
  assert.ok(!r.ok);
  assert.equal(r.reason, 'TIMING');
  assert.equal(r.receipt.attempts.Marketstack, 2);
  assert.equal(r.receipt.targetReserved, 8);
  assert.ok(!('reports' in r));
  await assert.rejects(replay(input), /RETRY_BLOCKED/);
});

it('rejects bad identity, vintage, timing, redirects, extra packets and broken calendars', async () => {
  for (const patch of [{ source: 'unexpected' }, { symbol: 'unknown' }, { vintage: 'different' },
    { basis: 'index' }, { startMs: 0 }, { endMs: NaN }, { status: 302 }]) {
    const input = packets();
    Object.assign(input[1], patch);
    const r = await runner()(input);
    assert.equal(r.ok, false);
    assert.equal(r.receipt.attempts.Yahoo, 2);
  }
  const input = packets();
  assert.equal((await runner()([...input, input[0]])).ok, false);
  assert.equal((await runner()(input.slice(0, 19))).ok, false);
  input[11].rows[1].day = daily[0];
  assert.equal((await runner()(input)).ok, false);
  input[11].rows[1] = { day: daily[1], close: NaN };
  assert.equal((await runner()(input)).ok, false);
});
