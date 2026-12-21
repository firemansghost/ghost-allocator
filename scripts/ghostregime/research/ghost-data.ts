/** Offline research only. No fetch, persistence, model imports or inferred availability. */
import {
  addCalendarDaysIso,
  getSessionFinalizationInstant,
  getUsEquitySessionInfo,
  isDateWithinCalendarCoverage,
  zonedWallTimeToUtc,
} from '../../../lib/ghostregime/usEquityCalendar';

const HOUR = 3_600_000;

export type Series = Readonly<{
  instrument: string;
  provider: string;
  venue: string;
  vintage: string;
  // Each lane fixes the role, sampling clock and price convention together.
  lane: 'signal-raw' | 'fund-total-return' | 'btc-hourly-spot';
}>;

export type Observation = Readonly<{
  series: Series;
  endUtc: string;
  publishedUtc: string;
  firstSeenUtc: string;
  final: boolean;
  value: number;
}>;

type Mark = Readonly<{ session: string; closeUtc: string; cutoffUtc: string }>;

function instant(utc: string): number {
  if (typeof utc !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(utc)) {
    throw new Error('INVALID_UTC');
  }
  const ms = Date.parse(utc);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== utc) throw new Error('INVALID_UTC');
  return ms;
}

function requireDay(day: string): void {
  if (typeof day !== 'string' || !isDateWithinCalendarCoverage(day)) {
    throw new Error('UNSUPPORTED_DATE');
  }
}

/** Explicit historical information deadline on the next UTC day, not an observed run time. */
export function sessionMarks(first: string, last: string, nextDayClock: string): Mark[] {
  requireDay(first);
  requireDay(last);
  if (first > last || typeof nextDayClock !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(nextDayClock)) {
    throw new Error('INVALID_WINDOW');
  }
  const marks: Mark[] = [];
  for (let day = first; day <= last; day = addCalendarDaysIso(day, 1)) {
    const info = getUsEquitySessionInfo(day);
    if (!info) continue;
    const close = zonedWallTimeToUtc(day, info.closeHourEt, info.closeMinuteEt);
    const cutoffUtc = addCalendarDaysIso(day, 1) + 'T' + nextDayClock + ':00.000Z';
    const floor = getSessionFinalizationInstant(day);
    if (!floor || instant(cutoffUtc) < floor.getTime()) throw new Error('SESSION_NOT_FINAL');
    marks.push({ session: day, closeUtc: close.toISOString(), cutoffUtc });
  }
  if (!marks.length) throw new Error('NO_SESSIONS');
  return marks;
}

function availability(end: number, publishedUtc: string, firstSeenUtc: string): number {
  const published = instant(publishedUtc);
  const observed = instant(firstSeenUtc);
  if (published < end || observed < published) throw new Error('INVALID_CHRONOLOGY');
  return observed;
}

function validateSeries(series: Series): void {
  validateDefinition(series);
  if (typeof series.vintage !== 'string' || !series.vintage.trim()) throw new Error('MISSING_PROVENANCE');
}

function validateDefinition(series: Omit<Series, 'vintage'>): void {
  for (const field of ['instrument', 'provider', 'venue'] as const) {
    if (typeof series?.[field] !== 'string' || !series[field].trim()) throw new Error('MISSING_PROVENANCE');
  }
  if (!['signal-raw', 'fund-total-return', 'btc-hourly-spot'].includes(series.lane) ||
      (series.lane === 'btc-hourly-spot') !== (series.instrument === 'BTC-USD')) {
    throw new Error('INVALID_LANE');
  }
}

/**
 * Input is one exact native window. Hourly bars are end-labelled, including the
 * last hour ending at midnight after the last date. Never select a later bar.
 */
export function validateWindow(
  expected: Series, rows: readonly Observation[], first: string, last: string, nextDayClock: string
) {
  validateSeries(expected);
  const marks = sessionMarks(first, last, nextDayClock);
  const hourly = expected.lane === 'btc-hourly-spot';
  const start = Date.parse(first + 'T00:00:00Z');
  const end = Date.parse(addCalendarDaysIso(last, 1) + 'T00:00:00Z');
  const byEnd = new Map<number, Observation>();
  const closes = new Set(marks.map(m => instant(m.closeUtc)));
  for (const row of rows) {
    validateSeries(row?.series);
    for (const key of ['instrument', 'provider', 'venue', 'vintage', 'lane'] as const) {
      if (row.series[key] !== expected[key]) throw new Error('SERIES_MISMATCH');
    }
    const ms = instant(row.endUtc);
    if (byEnd.has(ms)) throw new Error('DUPLICATE_BAR');
    if (hourly ? ms <= start || ms > end || ms % HOUR !== 0 : !closes.has(ms)) {
      throw new Error('UNEXPECTED_BAR');
    }
    if (!Number.isFinite(row.value) || row.value <= 0) throw new Error('INVALID_VALUE');
    if (row.final !== true) throw new Error('PROVISIONAL_BAR');
    availability(ms, row.publishedUtc, row.firstSeenUtc);
    byEnd.set(ms, row);
  }
  if (byEnd.size !== (hourly ? (end - start) / HOUR : marks.length)) throw new Error('INCOMPLETE_WINDOW');
  // Only selected observations enter the result. Later UTC bars check native
  // coverage, never the availability or value of an earlier session mark.
  return marks.map(mark => {
    const row = byEnd.get(instant(mark.closeUtc));
    if (!row) throw new Error('MISSING_CLOSE');
    if (instant(row.firstSeenUtc) > instant(mark.cutoffUtc)) throw new Error('LATE_OBSERVATION');
    return { ...mark, series: { ...expected }, value: row.value,
      publishedUtc: row.publishedUtc, firstSeenUtc: row.firstSeenUtc };
  });
}

export type SessionObservation = ReturnType<typeof validateWindow>[number];

export type FundEvent = Readonly<{
  instrument: string;
  exDate: string;
  source: string;
  vintage: string;
  firstSeenUtc: string;
  ordinaryIncome: number;
  shortGain: number;
  longGain: number;
  returnOfCapital: number;
  sharesPerOldShare: number;
}>;

/**
 * One ex-date reconciliation, using unadjusted closes and cash per OLD share.
 * The caller supplies a complete event (explicit zeroes on no-event days).
 * A total-return index must never receive a second cash or split adjustment.
 */
export function reconcileFundInterval(
  rawPair: readonly SessionObservation[],
  totalPair: readonly SessionObservation[],
  event: FundEvent, tolerance: number
) {
  if (rawPair.length !== 2 || totalPair.length !== 2) throw new Error('EXPECTED_PAIR');
  const [before, after] = rawPair;
  instant(before.cutoffUtc);
  const sessions = sessionMarks(before.session, after.session, before.cutoffUtc.slice(11, 16));
  if (sessions.length !== 2) throw new Error('NON_ADJACENT');
  for (const [pair, lane] of [[rawPair, 'signal-raw'], [totalPair, 'fund-total-return']] as const) {
    for (const [index, row] of pair.entries()) {
      validateSeries(row.series);
      if (row.series.lane !== lane || row.series.instrument !== before.series.instrument ||
          row.series.venue !== before.series.venue || row.series.vintage !== pair[0].series.vintage ||
          row.series.provider !== pair[0].series.provider || row.session !== sessions[index].session ||
          row.closeUtc !== sessions[index].closeUtc || row.cutoffUtc !== sessions[index].cutoffUtc ||
          !Number.isFinite(row.value) || row.value <= 0) {
        throw new Error('MISALIGNED_PAIR');
      }
      if (availability(instant(row.closeUtc), row.publishedUtc, row.firstSeenUtc) > instant(row.cutoffUtc)) {
        throw new Error('LATE_OBSERVATION');
      }
    }
  }
  if (event.instrument !== after.series.instrument || event.exDate !== after.session ||
      typeof event.source !== 'string' || !event.source.trim() ||
      typeof event.vintage !== 'string' || !event.vintage.trim()) throw new Error('EVENT_MISMATCH');
  if (instant(event.firstSeenUtc) > instant(after.cutoffUtc)) throw new Error('LATE_EVENT');
  const cash = [event.ordinaryIncome, event.shortGain, event.longGain, event.returnOfCapital];
  const split = event.sharesPerOldShare;
  if (!cash.every(x => Number.isFinite(x) && x >= 0) || !Number.isFinite(split) || split <= 0 ||
      !Number.isFinite(tolerance) || tolerance < 0) throw new Error('INVALID_EVENT_OR_TOLERANCE');
  const implied = (after.value * split + cash.reduce((a, b) => a + b, 0)) / before.value - 1;
  const reported = totalPair[1].value / totalPair[0].value - 1;
  if (!Number.isFinite(implied) || !Number.isFinite(reported) || Math.abs(implied - reported) > tolerance) {
    throw new Error('RETURN_MISMATCH');
  }
  return { implied, reported, event: { ...event } };
}

type RawArchive = Readonly<{
  expected: Omit<Series, 'vintage'>;
  rows: readonly Observation[];
}>;

/** One decision, using the last session's deadline for the entire lookback.
 * Publication orders versions. First observation determines eligibility.
 * Each vintage denotes a distinct release for a given close.
 */
export function selectRawAsOf(archive: RawArchive, first: string, target: string, clock: string) {
  const marks = sessionMarks(first, target, clock);
  const decision = marks[marks.length - 1];
  if (decision.session !== target) throw new Error('INVALID_TARGET');
  const { expected, rows } = archive;
  validateDefinition(expected);
  if (expected.lane !== 'signal-raw') throw new Error('RAW_REQUIRED');
  const buckets = new Map(marks.map(m => [m.closeUtc, new Map<string, Observation>()]));
  const cutoff = instant(decision.cutoffUtc);
  let excludedLate = 0;
  for (const row of rows) {
    validateSeries(row?.series);
    for (const key of ['instrument', 'provider', 'venue', 'lane'] as const) {
      if (row.series[key] !== expected[key]) throw new Error('SERIES_MISMATCH');
    }
    const seen = availability(instant(row.endUtc), row.publishedUtc, row.firstSeenUtc);
    const versions = buckets.get(row.endUtc);
    if (!versions) throw new Error('UNEXPECTED_BAR');
    if (versions.has(row.series.vintage)) throw new Error('DUPLICATE_BAR');
    versions.set(row.series.vintage, row);
    if (seen > cutoff) excludedLate++;
  }
  const selected = marks.map(({ session, closeUtc }) => {
    const versions = buckets.get(closeUtc)!;
    if (!versions.size) throw new Error('INCOMPLETE_WINDOW');
    const eligible = [...versions.values()].filter(row => row.firstSeenUtc <= decision.cutoffUtc)
      .sort((a, b) => instant(b.publishedUtc) - instant(a.publishedUtc));
    const latest = eligible[0];
    if (!latest) throw new Error('LATE_OBSERVATION');
    if (eligible[1]?.publishedUtc === latest.publishedUtc) throw new Error('AMBIGUOUS_RELEASE');
    if (latest.final !== true) throw new Error('PROVISIONAL_BAR');
    if (!Number.isFinite(latest.value) || latest.value <= 0) throw new Error('INVALID_VALUE');
    return { ...latest, session, series: { ...latest.series } };
  });
  return { target, cutoffUtc: decision.cutoffUtc, selected, excludedLate };
}

/** Both archives must independently cover the entire same calendar grid. */
export function rawRatioAsOf(
  numerator: RawArchive, denominator: RawArchive, first: string, target: string, clock: string
) {
  const top = selectRawAsOf(numerator, first, target, clock);
  const bottom = selectRawAsOf(denominator, first, target, clock);
  if (numerator.expected.instrument === denominator.expected.instrument) throw new Error('IDENTICAL_LEGS');
  if (top.selected.length < 2) throw new Error('INSUFFICIENT_SESSIONS');
  const points = top.selected.map((a, i) => {
    const b = bottom.selected[i];
    const ratio = a.value / b.value;
    if (!Number.isFinite(ratio) || ratio <= 0) throw new Error('INVALID_RATIO');
    return { session: a.session, numerator: a, denominator: b, ratio };
  });
  const factor = points[points.length - 1].ratio / points[0].ratio;
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('INVALID_RATIO_RETURN');
  return { target, cutoffUtc: top.cutoffUtc, points, ratioReturn: factor - 1,
    excludedLate: { numerator: top.excludedLate, denominator: bottom.excludedLate } };
}

/** One synthetic evidence decision. No trading rule, order or assumed fill. */
export function syntheticDecision(input: {
  numerator: RawArchive;
  denominator: RawArchive;
  first: string;
  target: string;
  nextDayClock: string;
  decidedUtc: string;
  publishedUtc: string;
  receivedUtc: string;
  orderLeadMinutes: number;
}) {
  const { numerator, denominator, first, target, nextDayClock,
    decidedUtc, publishedUtc, receivedUtc, orderLeadMinutes } = input;
  const evidence = rawRatioAsOf(numerator, denominator, first, target, nextDayClock);
  if (instant(decidedUtc) < instant(evidence.cutoffUtc)) throw new Error('BEFORE_INFORMATION_CUTOFF');
  const received = availability(instant(decidedUtc), publishedUtc, receivedUtc);
  // Keep the assumed deadline inside even the shortest supported equity session.
  if (!Number.isInteger(orderLeadMinutes) || orderLeadMinutes < 1 || orderLeadMinutes >= 210) {
    throw new Error('INVALID_ORDER_LEAD');
  }

  // Never include retrospective exclusion counts or extra archive fields in decision inputs.
  function receipt(row: Observation) {
    const { instrument, provider, venue, lane, vintage } = row.series;
    return { instrument, provider, venue, lane, vintage, endUtc: row.endUtc, value: row.value,
      publishedUtc: row.publishedUtc, firstSeenUtc: row.firstSeenUtc, final: row.final };
  }
  const points = evidence.points.map(p => ({ session: p.session, ratio: p.ratio,
    numerator: receipt(p.numerator), denominator: receipt(p.denominator) }));

  const missedSessions: string[] = [];
  for (let day = addCalendarDaysIso(target, 1); isDateWithinCalendarCoverage(day);
    day = addCalendarDaysIso(day, 1)) {
    if (!getUsEquitySessionInfo(day)) continue;
    const [{ closeUtc }] = sessionMarks(day, day, nextDayClock);
    const deadline = instant(closeUtc) - orderLeadMinutes * 60_000;
    if (received >= deadline) {
      missedSessions.push(day);
      continue;
    }
    return {
      schema: 'synthetic-raw-ratio-v1' as const, target, cutoffUtc: evidence.cutoffUtc,
      decidedUtc, publishedUtc, receivedUtc, points, ratioReturn: evidence.ratioReturn,
      execution: { convention: 'first-subsequent-close-strict-deadline' as const,
        orderLeadMinutes, missedSessions, session: day,
        orderDeadlineUtc: new Date(deadline).toISOString(), earliestCloseUtc: closeUtc },
    };
  }
  throw new Error('NO_SUPPORTED_EXECUTION_SESSION');
}
