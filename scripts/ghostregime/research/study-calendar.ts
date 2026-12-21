import { VAMS_MIN_OBSERVATIONS_AT_ASOF } from '../../../lib/ghostregime/config';
import { addCalendarDaysIso, isDateWithinCalendarCoverage, isUsEquityTradingSession } from '../../../lib/ghostregime/usEquityCalendar';

export function studyCalendar(target: string, daily: boolean) {
  const days: string[] = [];
  for (let day = target; days.length < VAMS_MIN_OBSERVATIONS_AT_ASOF; day = addCalendarDaysIso(day, -1)) {
    if (!isDateWithinCalendarCoverage(day)) throw new Error('CALENDAR_EXHAUSTED');
    if (daily || isUsEquityTradingSession(day)) days.push(day);
  }
  return days.reverse();
}
