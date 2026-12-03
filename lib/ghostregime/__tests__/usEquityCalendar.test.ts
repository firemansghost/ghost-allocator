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
  getEquityFinalizationInstant,
  getUtcDayFinalizationInstant,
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

describe('weekend / holiday / early-close / exceptional closure', () => {
  it('excludes weekends', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2026-12-05'), 'weekend');
    assert.strictEqual(getUsEquityCalendarStatus('2026-12-06'), 'weekend');
    assert.strictEqual(isUsEquityTradingSession('2026-12-05'), false);
  });

  it('excludes exchange holidays (Good Friday 2026, Independence observed 2026)', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2026-04-03'), 'holiday');
    assert.strictEqual(getUsEquityCalendarStatus('2026-07-03'), 'holiday');
    assert.strictEqual(isUsEquityTradingSession('2026-04-03'), false);
  });

  it('excludes 2025-01-09 Carter national day of mourning', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2025-01-09'), 'holiday');
    assert.strictEqual(isUsEquityTradingSession('2025-01-09'), false);
    const around = resolveLatestEligibleUsEquitySession(new Date('2025-01-10T12:00:00.000Z'));
    assert.notStrictEqual(around.sessionDate, '2025-01-09');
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
    const close = zonedWallTimeToUtc('2026-01-02', 16, 0);
    assert.strictEqual(close.toISOString(), '2026-01-02T21:00:00.000Z');
  });

  it('converts EDT (daylight) wall time correctly', () => {
    const close = zonedWallTimeToUtc('2026-06-12', 16, 0);
    assert.strictEqual(close.toISOString(), '2026-06-12T20:00:00.000Z');
  });

  it('handles calendar year boundary (NYE → first session)', () => {
    assert.strictEqual(getUsEquityCalendarStatus('2025-12-31'), 'ok');
    assert.strictEqual(getUsEquityCalendarStatus('2026-01-01'), 'holiday');
    assert.strictEqual(isUsEquityTradingSession('2026-01-02'), true);
  });

  it('formats America/New_York civil date across UTC midnight', () => {
    const instant = new Date('2026-06-15T03:30:00.000Z');
    assert.strictEqual(formatDateInTimeZone(instant), '2026-06-14');
  });
});

describe('finalization cutoff (conservative multi-provider)', () => {
  it('summer regular: UTC-day bound dominates equity+180 (23:00 UTC < next midnight)', () => {
    const equity = getEquityFinalizationInstant('2026-06-12');
    const utcDay = getUtcDayFinalizationInstant('2026-06-12');
    const combined = getSessionFinalizationInstant('2026-06-12');
    assert.ok(equity && utcDay && combined);
    assert.strictEqual(equity!.toISOString(), '2026-06-12T23:00:00.000Z');
    assert.strictEqual(utcDay!.toISOString(), '2026-06-13T00:00:00.000Z');
    assert.strictEqual(combined!.toISOString(), '2026-06-13T00:00:00.000Z');
  });

  it('before finalization: session not eligible (summer)', () => {
    const before = new Date('2026-06-12T23:30:00.000Z'); // after equity+180, before UTC-day end
    assert.strictEqual(isSessionFinalized('2026-06-12', before), false);
    const resolved = resolveLatestEligibleUsEquitySession(before);
    assert.notStrictEqual(resolved.sessionDate, '2026-06-12');
  });

  it('after finalization: session eligible (summer)', () => {
    const after = new Date('2026-06-13T00:00:00.000Z');
    assert.strictEqual(isSessionFinalized('2026-06-12', after), true);
    const resolved = resolveLatestEligibleUsEquitySession(after);
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.sessionDate, '2026-06-12');
  });

  it('early-close summer: still waits for UTC-day end', () => {
    // 2025-07-03 early close; equity+180 = 13:00 EDT + 180m = 16:00 EDT = 20:00 UTC
    const equity = getEquityFinalizationInstant('2025-07-03');
    const combined = getSessionFinalizationInstant('2025-07-03');
    assert.ok(equity && combined);
    assert.strictEqual(equity!.toISOString(), '2025-07-03T20:00:00.000Z');
    assert.strictEqual(combined!.toISOString(), '2025-07-04T00:00:00.000Z');
    assert.strictEqual(isSessionFinalized('2025-07-03', new Date('2025-07-03T22:00:00.000Z')), false);
    assert.strictEqual(isSessionFinalized('2025-07-03', new Date('2025-07-04T00:00:00.000Z')), true);
  });

  it('Friday evening Central cron instant finalizes Friday session', () => {
    const cron = new Date('2026-12-05T03:30:00.000Z');
    const resolved = resolveLatestEligibleUsEquitySession(cron);
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.sessionDate, '2026-12-04');
  });

  it('manual scheduled before cutoff does not select unfinalized session', () => {
    const before = new Date('2026-06-12T22:00:00.000Z');
    const resolved = resolveLatestEligibleUsEquitySession(before);
    assert.notStrictEqual(resolved.sessionDate, '2026-06-12');
  });

  it('weekend resolves to prior Friday session when finalized', () => {
    const sundayEvening = new Date('2026-06-15T03:30:00.000Z');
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
