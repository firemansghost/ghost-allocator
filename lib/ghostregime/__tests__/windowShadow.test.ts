import assert from 'node:assert/strict';
import { it } from 'node:test';
import { recordWindowShadow } from '../windowShadow';
import type { MarketDataPoint } from '../types';
import { TARGET_SESSION_MANDATORY_SYMBOLS } from '../targetSession';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';

const target = '2026-12-18';
const schema = { schemaVersion: 2, calendarRevision: 'spot-vix-2023-2027-r1' };
function observed(rows: MarketDataPoint[]) {
  return rows.filter(r => r.symbol === 'VIX').map(r => r.date.toISOString().slice(0, 10))
    .filter(d => d <= target).sort().slice(-21);
}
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
    ...schema, status: 'clean', errors: {}, warnings: {},
    vix: { state: 'completed', result: 'match', dates: observed(rows) },
  });
  const bad = rows.filter(r => r.symbol !== 'HYG' || !r.date.toISOString().startsWith('2026-12-15'));
  withFlag('true', () => recordWindowShadow(bad, target, true));
  const report = JSON.parse(logs[1]);
  assert.equal(report.status, 'blocked');
  assert.deepEqual(report.vix, { state: 'completed', result: 'match', dates: observed(rows) });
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
  assert.deepEqual(logs.map(line => JSON.parse(line).vix), [
    { state: 'inconclusive', reason: 'inspection_error' },
    { state: 'skipped', reason: 'row_limit' },
  ]);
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
    ...schema, status: 'blocked', errors: { 'VIX:vix_window': 1 }, warnings: {},
    vix: { state: 'completed', result: 'mismatch', dates: observed(rows) },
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
  assert.deepEqual(before.vix, { state: 'skipped', reason: 'baseline_rejected' });
  assert.equal(after.vix.state, 'completed');
  assert.equal(before.writesCompleted, false);
  assert.equal(after.status, 'clean');
});

it('does not infer a VIX match from silence after another symbol fails the baseline', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => logs.push(msg));
  const rows = fixture();
  const duplicate = rows.find(r => r.symbol === 'VIX')!;
  withFlag('true', () => {
    recordWindowShadow(rows.filter(r => r.symbol !== 'SPY'), target, false);
    recordWindowShadow([...rows, duplicate], target, false);
    recordWindowShadow(rows, '2026-12-19', false);
  });
  assert.deepEqual(logs.map(s => JSON.parse(s).vix), [
    { state: 'skipped', reason: 'baseline_rejected' },
    { state: 'skipped', reason: 'baseline_rejected' },
    { state: 'skipped', reason: 'invalid_target' },
  ]);
});

it('uses only chronological date keys, resists untrusted fields and bounds output', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => logs.push(msg));
  const rows = fixture().reverse().map(row => ({ ...row, privateNote: 'never-export' }));
  const dates = observed(rows);
  withFlag('true', () => {
    recordWindowShadow(rows, target, false);
    recordWindowShadow(rows, ['2026-12-18'] as unknown as string, false);
    recordWindowShadow(rows, target, 'never-export' as unknown as boolean);
  });
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes('never-export'));
  assert.ok(Buffer.byteLength(logs[0]) < 1024);
  const parsed = JSON.parse(logs[0]);
  assert.equal(parsed.vix.dates.length, 21);
  assert.deepEqual(parsed.vix.dates, dates);
  assert.ok(dates.includes('2026-11-26'));
});

it('reports insufficient calendar coverage without exporting a partial window', t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (msg: string) => logs.push(msg));
  const early = '2025-01-06';
  const shift = Date.parse(target) - Date.parse(early);
  const rows = fixture().map(r => ({ ...r, date: new Date(r.date.getTime() - shift) }));
  withFlag('true', () => recordWindowShadow(rows, early, false));
  assert.deepEqual(JSON.parse(logs[0]).vix, { state: 'inconclusive', reason: 'calendar_unavailable' });
});
