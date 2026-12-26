import { TR_21 } from './config';
import { addCalendarDaysIso, isIsoCalendarDate } from './usEquityCalendar';

// Bounded spot-index label hypothesis for shadow diagnostics only. See the
// runbook for C1 holiday rules, qualifications and the annual review gate.
// A morning global session counts even when regular equity trading is closed.
const first = '2023-01-01';
const last = '2027-12-31';
const closed = new Set([
  '2023-01-02', '2023-04-07', '2023-12-25',
  '2024-01-01', '2024-03-29', '2024-12-25',
  '2025-01-01', '2025-04-18', '2025-12-25',
  '2026-01-01', '2026-04-03', '2026-12-25',
  '2027-01-01', '2027-03-26', '2027-12-24',
]);

/** A spot label never creates an equity publication target or certifies finality. */
export function isExpectedVixLabel(day: string): boolean | undefined {
  if (typeof day !== 'string' || !isIsoCalendarDate(day) || day < first || day > last) return undefined;
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  return weekday !== 0 && weekday !== 6 && !closed.has(day);
}

/** Oldest first. Never replace an unsupported target with an earlier label. */
export function expectedVixWindow(target: string): string[] | undefined {
  if (!isExpectedVixLabel(target)) return undefined;
  const dates: string[] = [];
  for (let day = target; dates.length < TR_21; day = addCalendarDaysIso(day, -1)) {
    const expected = isExpectedVixLabel(day);
    if (expected === undefined) return undefined;
    if (expected) dates.push(day);
  }
  return dates.reverse();
}
