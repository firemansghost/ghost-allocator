/**
 * Deterministic US core equity (XNYS/NYSE) session calendar for GhostRegime scheduled processing.
 *
 * Authoritative holiday/early-close evidence:
 * - https://www.nyse.com/trade/hours-calendars
 * - Exceptional closure 2025-01-09 (Carter national day of mourning):
 *   https://ir.theice.com/press/news-details/2024/The-New-York-Stock-Exchange-Will-Close-Markets-on-January-9-to-Honor-the-Passing-of-Former-President-Jimmy-Carter-on-National-Day-of-Mourning/default.aspx
 *
 * No live calendar-service dependency. Fail closed outside the supported coverage window.
 *
 * Finalization policy (conservative, multi-provider):
 * - Equity/VIX/PDBC operational assumption: official close (16:00 ET regular / 13:00 ET early)
 *   plus PROVIDER_FINALIZATION_LAG_MINUTES.
 * - UTC-day safety for BTC/Yahoo date-key conventions: not before 00:00 UTC on sessionDate+1
 *   (end of the session's UTC calendar day). A summer 19:00 ET cutoff is 23:00 UTC and can
 *   precede completion of a UTC-dated BTC daily bar.
 * - Eligible instant = max(equity+lag, utcDayEnd).
 */

export const US_EQUITY_SESSION_TIME_ZONE = 'America/New_York';

/**
 * Minutes after official equity close (operational assumption for equity/VIX/PDBC readiness).
 * Not alone sufficient for BTC UTC-day bars — see UTC-day finalization bound.
 */
export const PROVIDER_FINALIZATION_LAG_MINUTES = 180;

/** Inclusive coverage for explicit holiday / early-close tables. */
export const US_EQUITY_CALENDAR_COVERAGE = {
  start: '2024-01-01',
  end: '2027-12-31',
} as const;

/** Full-day NYSE closures (no regular equity session). */
const NYSE_FULL_HOLIDAYS: ReadonlySet<string> = new Set([
  // 2024 — NYSE holiday calendar
  '2024-01-01',
  '2024-01-15',
  '2024-02-19',
  '2024-03-29',
  '2024-05-27',
  '2024-06-19',
  '2024-07-04',
  '2024-09-02',
  '2024-11-28',
  '2024-12-25',
  // 2025
  '2025-01-01',
  '2025-01-09', // Exceptional: Carter national day of mourning (ICE/NYSE press release)
  '2025-01-20',
  '2025-02-17',
  '2025-04-18',
  '2025-05-26',
  '2025-06-19',
  '2025-07-04',
  '2025-09-01',
  '2025-11-27',
  '2025-12-25',
  // 2026
  '2026-01-01',
  '2026-01-19',
  '2026-02-16',
  '2026-04-03',
  '2026-05-25',
  '2026-06-19',
  '2026-07-03', // Independence Day observed (Saturday Jul 4)
  '2026-09-07',
  '2026-11-26',
  '2026-12-25',
  // 2027
  '2027-01-01',
  '2027-01-18',
  '2027-02-15',
  '2027-03-26',
  '2027-05-31',
  '2027-06-18', // Juneteenth observed (Saturday Jun 19)
  '2027-07-05', // Independence Day observed (Sunday Jul 4)
  '2027-09-06',
  '2027-11-25',
  '2027-12-24', // Christmas observed (Saturday Dec 25)
]);

/** NYSE early closes (1:00 p.m. ET). */
const NYSE_EARLY_CLOSE_DATES: ReadonlySet<string> = new Set([
  // 2024
  '2024-07-03',
  '2024-11-29',
  '2024-12-24',
  // 2025
  '2025-07-03',
  '2025-11-28',
  '2025-12-24',
  // 2026
  '2026-11-27',
  '2026-12-24',
  // 2027
  '2027-11-26',
]);

export type UsEquitySessionKind = 'regular' | 'early_close';

export type UsEquityCalendarStatus =
  | 'ok'
  | 'weekend'
  | 'holiday'
  | 'outside_coverage'
  | 'invalid_date';

export interface UsEquitySessionInfo {
  date: string;
  kind: UsEquitySessionKind;
  /** Official close hour in America/New_York (24h). */
  closeHourEt: number;
  closeMinuteEt: number;
}

export interface EligibleSessionResult {
  ok: boolean;
  /** Latest completed+finalized US equity session, or null when none / unavailable. */
  sessionDate: string | null;
  reason?:
    | 'ok'
    | 'no_eligible_session'
    | 'calendar_unsupported'
    | 'invalid_instant';
  detail?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function compareIsoDates(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function addCalendarDaysIso(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** America/New_York civil date for an absolute instant. */
export function formatDateInTimeZone(instant: Date, timeZone: string = US_EQUITY_SESSION_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Convert a wall-clock time in `timeZone` to a UTC Date.
 * Uses Intl offset probing (no external TZ dependency).
 */
export function zonedWallTimeToUtc(
  dateStr: string,
  hour: number,
  minute: number,
  timeZone: string = US_EQUITY_SESSION_TIME_ZONE
): Date {
  if (!isIsoCalendarDate(dateStr)) {
    throw new Error(`invalid_date:${dateStr}`);
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date(utcGuess))
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value])
  ) as Record<string, string>;
  const asWallUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return new Date(utcGuess - (asWallUtc - utcGuess));
}

export function isDateWithinCalendarCoverage(dateStr: string): boolean {
  if (!isIsoCalendarDate(dateStr)) return false;
  return (
    compareIsoDates(dateStr, US_EQUITY_CALENDAR_COVERAGE.start) >= 0 &&
    compareIsoDates(dateStr, US_EQUITY_CALENDAR_COVERAGE.end) <= 0
  );
}

export function getUsEquityCalendarStatus(dateStr: string): UsEquityCalendarStatus {
  if (!isIsoCalendarDate(dateStr)) return 'invalid_date';
  if (!isDateWithinCalendarCoverage(dateStr)) return 'outside_coverage';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat for civil date
  if (dow === 0 || dow === 6) return 'weekend';
  if (NYSE_FULL_HOLIDAYS.has(dateStr)) return 'holiday';
  return 'ok';
}

export function isUsEquityTradingSession(dateStr: string): boolean {
  return getUsEquityCalendarStatus(dateStr) === 'ok';
}

export function getUsEquitySessionInfo(dateStr: string): UsEquitySessionInfo | null {
  if (!isUsEquityTradingSession(dateStr)) return null;
  const early = NYSE_EARLY_CLOSE_DATES.has(dateStr);
  return {
    date: dateStr,
    kind: early ? 'early_close' : 'regular',
    closeHourEt: early ? 13 : 16,
    closeMinuteEt: 0,
  };
}

/** Equity-only finalization instant (close ET + lag). */
export function getEquityFinalizationInstant(dateStr: string): Date | null {
  const info = getUsEquitySessionInfo(dateStr);
  if (!info) return null;
  const closeUtc = zonedWallTimeToUtc(dateStr, info.closeHourEt, info.closeMinuteEt);
  return new Date(closeUtc.getTime() + PROVIDER_FINALIZATION_LAG_MINUTES * 60_000);
}

/**
 * End of the session's UTC calendar day (00:00 UTC on sessionDate+1).
 * Conservative bound so UTC-dated BTC/Yahoo daily bars for `sessionDate` can complete.
 */
export function getUtcDayFinalizationInstant(dateStr: string): Date | null {
  if (!isIsoCalendarDate(dateStr)) return null;
  return new Date(`${addCalendarDaysIso(dateStr, 1)}T00:00:00.000Z`);
}

/**
 * Conservative multi-provider finalization: max(equity+lag, UTC-day end).
 */
export function getSessionFinalizationInstant(dateStr: string): Date | null {
  const equity = getEquityFinalizationInstant(dateStr);
  const utcDay = getUtcDayFinalizationInstant(dateStr);
  if (!equity || !utcDay) return null;
  return new Date(Math.max(equity.getTime(), utcDay.getTime()));
}

export function isSessionFinalized(dateStr: string, now: Date): boolean {
  const cutoff = getSessionFinalizationInstant(dateStr);
  if (!cutoff) return false;
  return now.getTime() >= cutoff.getTime();
}

/**
 * Walk backward from `fromDate` (inclusive) to find the latest trading session date
 * that is within coverage. Returns null + unsupported when coverage is exhausted.
 */
export function findLatestTradingSessionOnOrBefore(fromDate: string): {
  sessionDate: string | null;
  unsupported: boolean;
  detail?: string;
} {
  if (!isIsoCalendarDate(fromDate)) {
    return { sessionDate: null, unsupported: true, detail: `invalid_date:${fromDate}` };
  }
  let cursor = fromDate;
  for (let i = 0; i < 370; i += 1) {
    const status = getUsEquityCalendarStatus(cursor);
    if (status === 'outside_coverage' || status === 'invalid_date') {
      return {
        sessionDate: null,
        unsupported: true,
        detail: `calendar_unsupported:${status}:${cursor}`,
      };
    }
    if (status === 'ok') {
      return { sessionDate: cursor, unsupported: false };
    }
    cursor = addCalendarDaysIso(cursor, -1);
  }
  return {
    sessionDate: null,
    unsupported: true,
    detail: 'calendar_unsupported:search_exhausted',
  };
}

/**
 * Latest US equity session that has completed and passed provider finalization as of `now`.
 */
export function resolveLatestEligibleUsEquitySession(now: Date = new Date()): EligibleSessionResult {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return { ok: false, sessionDate: null, reason: 'invalid_instant' };
  }

  const nyDate = formatDateInTimeZone(now, US_EQUITY_SESSION_TIME_ZONE);
  const anchor = findLatestTradingSessionOnOrBefore(nyDate);
  if (anchor.unsupported) {
    return {
      ok: false,
      sessionDate: null,
      reason: 'calendar_unsupported',
      detail: anchor.detail,
    };
  }
  if (!anchor.sessionDate) {
    return { ok: false, sessionDate: null, reason: 'no_eligible_session' };
  }

  let candidate = anchor.sessionDate;
  for (let i = 0; i < 20; i += 1) {
    if (!isDateWithinCalendarCoverage(candidate)) {
      return {
        ok: false,
        sessionDate: null,
        reason: 'calendar_unsupported',
        detail: `calendar_unsupported:outside_coverage:${candidate}`,
      };
    }
    if (isUsEquityTradingSession(candidate) && isSessionFinalized(candidate, now)) {
      return { ok: true, sessionDate: candidate, reason: 'ok' };
    }
    const prev = findLatestTradingSessionOnOrBefore(addCalendarDaysIso(candidate, -1));
    if (prev.unsupported) {
      return {
        ok: false,
        sessionDate: null,
        reason: 'calendar_unsupported',
        detail: prev.detail,
      };
    }
    if (!prev.sessionDate) {
      return { ok: true, sessionDate: null, reason: 'no_eligible_session' };
    }
    candidate = prev.sessionDate;
  }

  return { ok: true, sessionDate: null, reason: 'no_eligible_session' };
}
