import assert from 'node:assert/strict';
import { it } from 'node:test';
import { inspectCalculationWindows as inspect } from '../../../scripts/ghostregime/research/window-integrity';
import { TARGET_SESSION_MANDATORY_SYMBOLS } from '../targetSession';
import type { MarketDataPoint } from '../types';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';

const target = '2026-12-18';
const days = Array.from({ length: 610 }, (_, i) => addCalendarDaysIso(target, i - 609));
const sessions = days.filter(isUsEquityTradingSession);
const vix = sessions.slice(-21);
function fixture(): MarketDataPoint[] {
  return TARGET_SESSION_MANDATORY_SYMBOLS.flatMap(symbol =>
    (symbol === 'BTC-USD' ? days : sessions).slice(-401).map((d, i) => ({
      symbol, date: new Date(d), close: 100 + i, returns: i ? 1 / (99 + i) : 0,
    })));
}
function omit(symbol: string, offset: number) {
  const rows = fixture();
  const remove = rows.filter(r => r.symbol === symbol).at(-1 - offset);
  return rows.filter(r => r !== remove);
}

it('ignores later bars, accepts shuffled input and keeps the receipt free of prices', () => {
  const rows = fixture().reverse();
  rows.push({ symbol: 'SPY', date: new Date('2026-12-19'), close: 999 });
  assert.deepEqual(inspect(rows, target, vix), { target, status: 'clean', errors: [], warnings: [] });
});

it('distinguishes 252 active observations from older gaps without dropping the 400 minimum', () => {
  for (const symbol of ['SPY', 'GLD', 'BTC-USD']) {
    const active = inspect(omit(symbol, 251), target, vix);
    assert.equal(active.errors[0].reason, 'active_calendar');
    const older = omit(symbol, 252);
    const review = inspect(older, target, vix);
    assert.equal(review.status, 'review');
    assert.equal(review.warnings[0].reason, 'older_gap');
    older.splice(older.findIndex(r => r.symbol === symbol), 1);
    assert.equal(inspect(older, target, vix).errors[0].reason, 'insufficient_history');
  }
});

it('does not count a weekend ETF filler toward the 400 minimum', () => {
  const rows = omit('GLD', 280);
  rows.splice(rows.findIndex(r => r.symbol === 'GLD'), 1);
  rows.push({ symbol: 'GLD', date: new Date('2025-09-07'), close: 100 });
  assert.equal(inspect(rows, target, vix).errors[0].reason, 'insufficient_valid_sessions');
});

it('checks 63 changes against 64 closes and distinguishes zero from missing', () => {
  const rows = fixture();
  const spy = rows.filter(r => r.symbol === 'SPY');
  delete spy.at(-64)!.returns;
  assert.equal(inspect(rows, target, vix).status, 'clean');
  delete spy.at(-63)!.returns;
  assert.equal(inspect(rows, target, vix).errors[0].reason, 'return_mismatch');
  spy.at(-63)!.returns = 0;
  assert.equal(inspect(rows, target, vix).status, 'blocked');
  for (const row of spy) Object.assign(row, { close: 100, returns: 0 });
  const flat = inspect(rows, target, vix);
  assert.equal(flat.status, 'review');
  assert.equal(flat.warnings[0].reason, 'zero_volatility');
});

it('checks all three relative signals, including a lost HYG starting observation', () => {
  for (const [symbol, pair] of [['HYG','HYG/IEF'], ['EEM','EEM/SPY'], ['TIP','TIP/IEF']]) {
    const r = inspect(omit(symbol, 62), target, vix);
    assert.ok(r.errors.some(e => e.symbol === pair && e.reason === 'pair_mismatch'));
    assert.equal(inspect(omit(symbol, 63), target, vix).status, 'clean');
  }
});

it('rejects shared gaps even if both ratio legs agree with each other', () => {
  const rows = omit('HYG', 30).filter(r => r.symbol !== 'IEF' || r.date.toISOString().slice(0, 10) !== sessions.at(-31));
  const report = inspect(rows, target, vix);
  assert.equal(report.errors.filter(e => e.reason === 'active_calendar').length, 2);
});

it('requires independent VIX dates for a clean report', () => {
  const rows = fixture();
  assert.equal(inspect(rows, target).warnings[0].reason, 'vix_calendar_unverified');
  assert.equal(inspect(rows, target, vix.slice(1)).status, 'blocked');
  assert.equal(inspect(omit('VIX', 20), target, vix).status, 'blocked');
  assert.equal(inspect(omit('VIX', 21), target, vix).status, 'clean');
});

it('preserves duplicate and invalid-price protections, including outside the active horizon', () => {
  const rows = fixture();
  assert.equal(inspect([...rows, rows[0]], target, vix).status, 'blocked');
  rows[0].close = 0;
  assert.equal(inspect(rows, target, vix).status, 'blocked');
  assert.equal(inspect(rows, '2026-12-19', vix).status, 'blocked');
});
