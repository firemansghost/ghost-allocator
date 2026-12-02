/**
 * US equity session calendar + eligibility (weekends, holidays, early close, DST, year boundary)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  PROVIDER_FINALIZATION_LAG_MINUTES,
  US_EQUITY_CALENDAR_COVERAGE,
  formatDateInTimeZone,
  getUsEquityCalendarStatus,
  getUsEquitySessionInfo,
  getSessionFinalizationInstant,
  isSessionFinalized,
  isUsEquityTradingSession,
  resolveLatestEligibleUsEquitySession,
  zonedWallTimeToUtc,
} from '../usEquityCalendar';

describe('usEquityCalendar coverage', () => {
  it('documents supported coverage window', () => {
    assert.strictEqual(US_EQUITY_CALENDAR_COVERAGE.start, '2024-01-01');
    assert.strictEqual(US_EQUITY_CALENDAR_COVERAGE.end, '2027-12-31');
    assert.ok(PROVIDER_FINALIZATION_LAG_MINUTES >= 0);
  });
});

describe('weekend / holiday / early-close', () => {
  it('excludes weekends', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2026-12-05'), 'weekend'); // Saturday
    assert.strictEqual(getUsEquityCalendarStatus('2026-12-06'), 'weekend'); // Sunday
    assert.strictEqual(isUsEquityTradingSession('2026-12-05'), false);
  });

  it('excludes exchange holidays (Good Friday 2026, Independence observed 2026)', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2026-04-03'), 'holiday');
    assert.strictEqual(getUsEquityCalendarStatus('2026-07-03'), 'holiday');
    assert.strictEqual(isUsEquityTradingSession('2026-04-03'), false);
  });

  it('marks early-close sessions with 13:00 ET close', () => {
    const info = getUsEquitySessionInfo('2026-11-27');
    assert.ok(info);
    assert.strictEqual(info!.kind, 'early_close');
    assert.strictEqual(info!.closeHourEt, 13);
  });

  it('regular sessions close at 16:00 ET', () => {
    const info = getUsEquitySessionInfo('2026-12-01');
    assert.ok(info);
    assert.strictEqual(info!.kind, 'regular');
    assert.strictEqual(info!.closeHourEt, 16);
  });
});

describe('DST and year-boundary', () => {
  it('converts EST (standard) wall time correctly', () => {
    // 2026-01-02 16:00 EST = 21:00 UTC
    const close = zonedWallTimeToUtc('2026-01-02', 16, 0);
    assert.strictEqual(close.toISOString(), '2026-01-02T21:00:00.000Z');
  });

  it('converts EDT (daylight) wall time correctly', () => {
    // 2026-06-12 16:00 EDT = 20:00 UTC
    const close = zonedWallTimeToUtc('2026-06-12', 16, 0);
    assert.strictEqual(close.toISOString(), '2026-06-12T20:00:00.000Z');
  });

  it('handles calendar year boundary (NYE → first session)', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2025-12-31'), 'ok');
    assert.strictEqual(getUsEquityCalendarStatus('2026-01-01'), 'holiday');
    assert.strictEqual(isUsEquityTradingSession('2026-01-02'), true);
  });

  it('formats America/New_York civil date across UTC midnight', () => {
    const instant = new Date('2026-06-15T03:30:00.000Z'); // Sun evening ET
    assert.strictEqual(formatDateInTimeZone(instant), '2026-06-14');
  });
});

describe('finalization cutoff', () => {
  it('before finalization: session not eligible', () => {
    const close = getSessionFinalizationInstant('2026-12-01');
    assert.ok(close);
    const before = new Date(close!.getTime() - 60_000);
    assert.strictEqual(isSessionFinalized('2026-12-01', before), false);
    const resolved = resolveLatestEligibleUsEquitySession(before);
    assert.notStrictEqual(resolved.sessionDate, '2026-12-01');
  });

  it('after finalization: session eligible', () => {
    const close = getSessionFinalizationInstant('2026-12-01');
    assert.ok(close);
    const after = new Date(close!.getTime() + 60_000);
    assert.strictEqual(isSessionFinalized('2026-12-01', after), true);
    const resolved = resolveLatestEligibleUsEquitySession(after);
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.sessionDate, '2026-12-01');
  });

  it('Friday evening Central cron instant finalizes Friday session', () => {
    // Proposed schedule: Sat 03:30 UTC = Fri 21:30 CST / Fri 22:30 CDT
    // 2026-12-05 is Saturday; 03:30 UTC is Fri Dec 4 evening CT — use Dec 2026 Friday:
    // Friday 2026-12-04 21:30 CST = Saturday 03:30 UTC
    const cron = new Date('2026-12-05T03:30:00.000Z');
    const resolved = resolveLatestEligibleUsEquitySession(cron);
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.sessionDate, '2026-12-04');
  });

  it('weekend resolves to prior Friday session when finalized', () => {
    const sundayEvening = new Date('2026-06-15T03:30:00.000Z'); // historical Mon-slot → Sunday ET
    const resolved = resolveLatestEligibleUsEquitySession(sundayEvening);
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.sessionDate, '2026-06-12');
  });
});

describe('unsupported calendar', () => {
  it('fails closed outside supported coverage', () => {
    const farFuture = new Date('2030-06-15T03:30:00.000Z');
    const resolved = resolveLatestEligibleUsEquitySession(farFuture);
    assert.strictEqual(resolved.ok, false);
    assert.strictEqual(resolved.reason, 'calendar_unsupported');
    assert.strictEqual(resolved.sessionDate, null);
  });
});
