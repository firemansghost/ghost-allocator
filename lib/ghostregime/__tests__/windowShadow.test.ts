import assert from 'node:assert/strict';
import { it } from 'node:test';
import { recordWindowShadow } from '../windowShadow';
import type { MarketDataPoint } from '../types';
import { TARGET_SESSION_MANDATORY_SYMBOLS } from '../targetSession';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';

const target = '2026-12-18';
function fixture() {
  const days = Array.from({ length: 610 }, (_, i) => addCalendarDaysIso(target, i - 609));
  return TARGET_SESSION_MANDATORY_SYMBOLS.flatMap(symbol =>
    days.filter(d => symbol === 'BTC-USD' || isUsEquityTradingSession(d) ||
      (symbol === 'VIX' && d === '2026-11-26')).slice(-401)
      .map((d, i) => ({ symbol, date: new Date(d), close: 100 + i, returns: i ? 1 / (99 + i) : 0 })));
}

function withFlag(flag: string | undefined, run: () => void) {
  const previous = process.env.GHOSTREGIME_WINDOW_SHADOW;
  if (flag === undefined) delete process.env.GHOSTREGIME_WINDOW_SHADOW;
  else process.env.GHOSTREGIME_WINDOW_SHADOW = flag;
  try { run(); } finally {
    if (previous === undefined) delete process.env.GHOSTREGIME_WINDOW_SHADOW;
    else process.env.GHOSTREGIME_WINDOW_SHADOW = previous;
  }
}

it('requires explicit opt-in, does not inspect disabled panels and never logs invalid targets', t => {
  const sink = t.mock.method(console, 'info', () => {});
  const rows = new Proxy([] as MarketDataPoint[], { get() { throw new Error('unexpected access'); } });
  for (const flag of [undefined, 'false', '1', 'TRUE']) {
    withFlag(flag, () => recordWindowShadow(rows, target, false));
  }
  withFlag('true', () => recordWindowShadow(rows, 'secret', false));
  assert.equal(sink.mock.callCount(), 0);
});

it('reports holiday-aware VIX coverage and counted findings without mutating or logging input', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => logs.push(msg));
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected request'); });
  const rows = fixture();
  const before = structuredClone(rows);
  withFlag('true', () => recordWindowShadow(rows, target, true));
  assert.deepEqual(rows, before);
  assert.deepEqual(JSON.parse(logs[0]), {
    event: 'ghostregime_window_shadow_v1', target, writesCompleted: true,
    status: 'clean', errors: {}, warnings: {},
  });
  const bad = rows.filter(r => r.symbol !== 'HYG' || !r.date.toISOString().startsWith('2026-12-15'));
  withFlag('true', () => recordWindowShadow(bad, target, true));
  const report = JSON.parse(logs[1]);
  assert.equal(report.status, 'blocked');
  assert.deepEqual(report.errors, { 'HYG:active_calendar': 1, 'HYG/IEF:pair_mismatch': 1 });
  assert.equal(logs.length, 2);
  assert.equal(fetch.mock.callCount(), 0);
});

it('isolates inspection exceptions, excessive size and log failures', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => { logs.push(msg); throw new Error('sink failed'); });
  const broken = new Proxy([] as MarketDataPoint[], { get() { throw new Error('sensitive'); } });
  withFlag('true', () => {
    recordWindowShadow(broken, target, false);
    recordWindowShadow(new Array<MarketDataPoint>(10001), target, false);
  });
  assert.deepEqual(logs.map(line => JSON.parse(line).status), ['inspection_error', 'skipped_size']);
  assert.ok(!logs.join('').includes('sensitive'));
});

it('flags a missing Thanksgiving label only in shadow, even with a later bar', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => logs.push(msg));
  const rows = fixture().filter(r => r.symbol !== 'VIX' || !r.date.toISOString().startsWith('2026-11-26'));
  rows.push({ ...rows.find(r => r.symbol === 'VIX')!, date: new Date('2026-12-21T00:00Z') });
  withFlag('true', () => recordWindowShadow(rows, target, true));
  assert.deepEqual(JSON.parse(logs[0]), {
    event: 'ghostregime_window_shadow_v1', target, writesCompleted: true,
    status: 'blocked', errors: { 'VIX:vix_window': 1 }, warnings: {},
  });
});

it('keeps delayed targets distinct from historical gaps and accepts later delivery', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => logs.push(msg));
  const rows = fixture();
  const late = rows.filter(r => r.symbol !== 'VIX' || !r.date.toISOString().startsWith(target));
  withFlag('true', () => {
    recordWindowShadow(late, target, false);
    recordWindowShadow(rows, target, true);
  });
  const [before, after] = logs.map(line => JSON.parse(line));
  assert.deepEqual(before.errors, { 'VIX:missing_session_observation': 1 });
  assert.equal(before.writesCompleted, false);
  assert.equal(after.status, 'clean');
});
