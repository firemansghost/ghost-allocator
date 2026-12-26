import assert from 'node:assert/strict';
import { it } from 'node:test';
import { expectedVixWindow, isExpectedVixLabel } from '../vixCalendar';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';

it('bounds coverage and refuses invalid, closed and insufficient targets', () => {
  for (const day of ['2022-12-30', '2028-01-03', '2027-02-29', '2026-1-02', 'bad']) {
    assert.equal(isExpectedVixLabel(day), undefined);
    assert.equal(expectedVixWindow(day), undefined);
  }
  for (const day of ['2023-01-02', '2026-12-25', '2027-01-01', '2027-03-26', '2027-12-24', '2027-12-25']) {
    assert.equal(isExpectedVixLabel(day), false);
    assert.equal(expectedVixWindow(day), undefined);
  }
  assert.equal(expectedVixWindow('2023-01-30'), undefined);
  assert.equal(expectedVixWindow('2023-01-31')?.length, 21);
});

it('keeps exceptional sessions, leap day, early closes and domestic holiday mornings', () => {
  for (const day of ['2024-02-29', '2025-01-09', '2026-07-03', '2026-12-24', '2027-11-26']) {
    assert.equal(isExpectedVixLabel(day), true);
  }
  const additional: string[] = [];
  let count = 0;
  for (let day = '2027-01-01'; day <= '2027-12-31'; day = addCalendarDaysIso(day, 1)) {
    if (!isExpectedVixLabel(day)) continue;
    count++;
    if (!isUsEquityTradingSession(day)) additional.push(day);
  }
  assert.equal(count, 258);
  assert.deepEqual(additional, ['2027-01-18', '2027-02-15', '2027-05-31', '2027-06-18',
    '2027-07-05', '2027-09-06', '2027-11-25']);
});

it('keeps chronological windows across Christmas, year end and Good Friday', () => {
  assert.equal(expectedVixWindow('2026-12-24')?.[0], '2026-11-26');
  assert.deepEqual(expectedVixWindow('2027-01-04')?.slice(-3), ['2026-12-30', '2026-12-31', '2027-01-04']);
  assert.deepEqual(expectedVixWindow('2027-03-29')?.slice(-2), ['2027-03-25', '2027-03-29']);
  assert.deepEqual(expectedVixWindow('2027-12-27')?.slice(-2), ['2027-12-23', '2027-12-27']);
  assert.equal(expectedVixWindow('2027-12-31')?.at(-1), '2027-12-31');
});

it('ages an unresolved holiday omission out after 20 following labels', () => {
  let d = '2027-11-25';
  for (let i = 1; i <= 21; i++) {
    do { d = addCalendarDaysIso(d, 1); } while (!isExpectedVixLabel(d));
    assert.equal(expectedVixWindow(d)?.includes('2027-11-25'), i <= 20);
  }
});
