import { VAMS_MIN_OBSERVATIONS_AT_ASOF } from './config';
import { addCalendarDaysIso, isDateWithinCalendarCoverage, isUsEquityTradingSession } from './usEquityCalendar';

export function studyCalendar(target: string, daily: boolean) {
  const days: string[] = [];
  for (let day = target; days.length < VAMS_MIN_OBSERVATIONS_AT_ASOF; day = addCalendarDaysIso(day, -1)) {
    if (!isDateWithinCalendarCoverage(day)) throw new Error('CALENDAR_EXHAUSTED');
    if (daily || isUsEquityTradingSession(day)) days.push(day);
  }
  return days.reverse();
}
