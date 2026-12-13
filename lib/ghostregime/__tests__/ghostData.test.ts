import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  reconcileFundInterval, sessionMarks, validateWindow, selectRawAsOf, rawRatioAsOf, syntheticDecision,
  type Series, type Observation, type FundEvent,
} from '../../../scripts/ghostregime/research/ghost-data';

const first = '2026-10-30';
const last = '2026-12-11';
const clock = '12:30';
const btc: Series = {
  instrument: 'BTC-USD', venue: 'synthetic', provider: 'fixture', vintage: 'v1', lane: 'btc-hourly-spot',
};
const raw: Series = { ...btc, instrument: 'TEST', venue: 'XNYS', lane: 'signal-raw' };
const total: Series = { ...raw, lane: 'fund-total-return' };

function bar(series: Series, endUtc: string, value: number): Observation {
  const publishedUtc = new Date(Date.parse(endUtc) + 60_000).toISOString();
  return { series, endUtc, value, publishedUtc, firstSeenUtc: publishedUtc, final: true };
}

const hours = Array.from({ length: 1032 }, (_, i) =>
  bar(btc, new Date(Date.UTC(2026, 9, 30, i + 1)).toISOString(), i + 1));
const run = (rows: Observation[]) => validateWindow(btc, rows, first, last, clock);
const fri = bar(raw, '2026-10-30T20:00:00.000Z', 100);
const mon = bar(raw, '2026-11-02T21:00:00.000Z', 99);
function pair(a = fri, b = mon, series = raw) {
  return validateWindow(series, [a, b], first, '2026-11-02', clock);
}

describe('GhostData session alignment', () => {
  it('maps 1,032 hours to 30 ordered closes across DST and Thanksgiving without mutating the input', () => {
    const rows = [...hours].reverse();
    const marks = run(rows);
    assert.equal(rows[0].value, 1032);
    assert.equal(marks.length, 30);
    assert.equal(marks[0].value, 20);
    assert.equal(marks[1].value, 93);
    assert.equal(marks[29].value, 1029);
    assert.equal(marks.filter(m => m.closeUtc.endsWith('T21:00:00.000Z')).length, 28);
    assert.ok(!marks.some(m => m.session === '2026-11-26'));
    const early = marks.find(m => m.session === '2026-11-27')!;
    assert.equal(early.closeUtc, '2026-11-27T18:00:00.000Z');
    assert.equal(early.value, 28 * 24 + 18);
    assert.equal(early.cutoffUtc, '2026-11-28T12:30:00.000Z');
    assert.deepEqual(early.series, btc);
  });

  it('uses the hour ending at the close, never the later UTC price', () => {
    const rows = [...hours];
    rows[20] = { ...rows[20], value: 999999 };
    assert.equal(run(rows)[0].value, 20);
    rows[19] = { ...rows[19], firstSeenUtc: '2026-10-31T12:30:00.001Z' };
    assert.throws(() => run(rows), /LATE_OBSERVATION/);
  });

  it('rejects gaps on weekends and missing closes despite later timestamps', () => {
    for (const index of [19, 39, 1028]) {
      assert.throws(() => run(hours.filter((_, i) => i !== index)), /INCOMPLETE_WINDOW/);
    }
    assert.throws(() => pair(fri, fri), /DUPLICATE_BAR/);
    assert.throws(() => run([hours[0], ...hours.slice(0, -1)]), /DUPLICATE_BAR/);
  });

  it('rejects unsupported dates, invalid clocks, backwards ranges and holidays alone', () => {
    for (const day of ['2026-02-30', '2028-01-03']) {
      assert.throws(() => sessionMarks(day, day, clock), /UNSUPPORTED_DATE/);
    }
    assert.throws(() => sessionMarks(last, first, clock), /INVALID_WINDOW/);
    assert.throws(() => sessionMarks(first, last, '24:00'), /INVALID_WINDOW/);
    assert.throws(() => sessionMarks('2026-11-26', '2026-11-26', clock), /NO_SESSIONS/);
    assert.throws(() => pair(fri, bar(raw, '2026-11-02T20:00:00.000Z', 100)), /UNEXPECTED_BAR/);
    assert.throws(() => run([...hours, bar(btc, '2026-12-12T01:00:00.000Z', 1)]), /UNEXPECTED_BAR/);
    assert.throws(() => run([bar(btc, '2026-10-30T00:30:00.000Z', 1), ...hours]), /UNEXPECTED_BAR/);
  });

  it('retains a close observed at the deadline and rejects delayed evidence or revisions', () => {
    const cutoff = '2026-10-31T12:30:00.000Z';
    assert.equal(pair({ ...fri, firstSeenUtc: cutoff })[0].firstSeenUtc, cutoff);
    assert.throws(() => pair({ ...fri, firstSeenUtc: '2026-10-31T12:30:00.001Z' }), /LATE_OBSERVATION/);
    assert.throws(() => pair({ ...fri, publishedUtc: '2026-10-30T19:00:00.000Z' }), /INVALID_CHRONOLOGY/);
    assert.throws(() => pair({ ...fri, firstSeenUtc: fri.endUtc }), /INVALID_CHRONOLOGY/);
    assert.throws(() => pair({ ...fri, final: false }), /PROVISIONAL_BAR/);
    for (const invalid of ['2026-02-30T20:00:00.000Z', '2026-10-30', '']) {
      assert.throws(() => pair({ ...fri, publishedUtc: invalid }), /INVALID_UTC/);
    }
  });

  it('fails closed on malformed values, mixed vintages, identities and price conventions', () => {
    for (const value of [null, 0, -1, Infinity, NaN, '100']) {
      assert.throws(() => pair({ ...fri, value: value as number }), /INVALID_VALUE/);
    }
    for (const series of [total, { ...raw, provider: 'other' }, { ...raw, venue: 'other' },
      { ...raw, vintage: 'v2' }, { ...raw, instrument: 'proxy' }]) {
      assert.throws(() => pair({ ...fri, series }), /SERIES_MISMATCH/);
    }
    assert.throws(() => pair({ ...fri, series: { ...raw, provider: ' ' } }), /MISSING_PROVENANCE/);
    assert.throws(() => pair(fri, mon, { ...btc, lane: 'signal-raw' }), /INVALID_LANE/);
  });
});

describe('GhostData fund distributions', () => {
  const event: FundEvent = {
    instrument: 'TEST', exDate: '2026-11-02', source: 'fixture', vintage: 'v1',
    firstSeenUtc: fri.firstSeenUtc, sharesPerOldShare: 1,
    ordinaryIncome: 0.5, shortGain: 0.2, longGain: 0.2, returnOfCapital: 0.1,
  };
  const adjusted = pair(bar(total, fri.endUtc, 50), bar(total, mon.endUtc, 50), total);
  it('accounts for income, both capital gains and return of capital once at ex-date', () => {
    assert.deepEqual(reconcileFundInterval(pair(), adjusted, event, 1e-9), { implied: 0, reported: 0, event });
    assert.throws(() => reconcileFundInterval(pair(), adjusted, { ...event, shortGain: 0 }, 1e-9), /RETURN_MISMATCH/);
    assert.throws(() => reconcileFundInterval(adjusted, adjusted, event, 0), /MISALIGNED_PAIR/);
  });
  it('rejects a later revision even if the stored mark had previously passed', () => {
    const revised = { ...adjusted[1], firstSeenUtc: '2026-11-03T12:30:00.001Z' };
    assert.throws(() => reconcileFundInterval(pair(), [adjusted[0], revised], event, 0), /LATE_OBSERVATION/);
    const wrongClock = { ...adjusted[1], cutoffUtc: '2026-11-03T13:30:00.000Z' };
    assert.throws(() => reconcileFundInterval(pair(), [adjusted[0], wrongClock], event, 0), /MISALIGNED_PAIR/);
  });
  it('checks a nonzero return without adding cash on no-event days', () => {
    const plain = { ...event, ordinaryIncome: 0, shortGain: 0, longGain: 0, returnOfCapital: 0 };
    const moved = pair(bar(total, fri.endUtc, 50), bar(total, mon.endUtc, 49.5), total);
    assert.ok(Math.abs(reconcileFundInterval(pair(), moved, plain, 1e-9).reported + 0.01) < 1e-9);
  });
  it('handles a split with cash per old share', () => {
    const split = pair(fri, { ...mon, value: 49.5 });
    assert.equal(reconcileFundInterval(split, adjusted, { ...event, sharesPerOldShare: 2 }, 0).implied, 0);
  });
  it('rejects unrelated, unknown, late or invalid events and misaligned dates', () => {
    for (const change of [{ exDate: first }, { instrument: 'wrong' }, { vintage: '' }]) {
      assert.throws(() => reconcileFundInterval(pair(), adjusted, { ...event, ...change }, 0), /EVENT_MISMATCH/);
    }
    assert.throws(() => reconcileFundInterval(pair(), adjusted, { ...event, firstSeenUtc: '2026-11-04T00:00:00.000Z' }, 0), /LATE_EVENT/);
    assert.throws(() => reconcileFundInterval(pair(), adjusted, { ...event, sharesPerOldShare: 0 }, 0), /INVALID_EVENT/);
    assert.throws(() => reconcileFundInterval(pair(), adjusted, { ...event, longGain: NaN }, 0), /INVALID_EVENT/);
    assert.throws(() => reconcileFundInterval(pair(), adjusted, event, Infinity), /INVALID_EVENT/);
    assert.throws(() => reconcileFundInterval(pair(), [...adjusted].reverse(), event, 0), /MISALIGNED_PAIR/);
    const [a, b] = pair();
    assert.throws(() => reconcileFundInterval([a, { ...b, session: '2026-11-03' }], adjusted, event, 0), /NON_ADJACENT/);
  });
});

describe('GhostData decision-time archives', () => {
  const monday = '2026-11-02';
  const tuesday = '2026-11-03';
  const tue = bar(raw, '2026-11-03T21:00:00.000Z', 120);
  const other = { ...raw, instrument: 'OTHER' };
  const top = { expected: raw, rows: [tue, fri, mon] };
  const bottom = { expected: other, rows: [fri, mon, tue].map(r => bar(other, r.endUtc, 50)) };
  const revision = { ...fri, series: { ...raw, vintage: 'v2' }, value: 80,
    publishedUtc: '2026-11-03T12:29:00.000Z', firstSeenUtc: '2026-11-03T12:30:00.001Z' };
  const decide = (rows: Observation[]) => selectRawAsOf({ expected: raw, rows }, first, monday, clock);
  const ratio = (rows: Observation[]) => rawRatioAsOf(top, { ...bottom, rows }, first, tuesday, clock);

  it('freezes the earlier receipt and admits a correction only on the later decision', () => {
    const earlier = decide([revision, mon, fri]);
    assert.equal(earlier.excludedLate, 1);
    assert.deepEqual(earlier.selected, decide([fri, mon]).selected);
    const later = rawRatioAsOf({ ...top, rows: [...top.rows, revision] }, bottom, first, tuesday, clock);
    assert.equal(later.points[0].numerator.series.vintage, 'v2');
    assert.equal(later.ratioReturn, 2.4 / 1.6 - 1);
    assert.equal(earlier.selected[0].value, 100);
  });

  it('includes the exact deadline and orders by release even with delayed delivery', () => {
    const exact = { ...revision, firstSeenUtc: '2026-11-03T12:30:00.000Z' };
    const older = { ...fri, firstSeenUtc: exact.firstSeenUtc };
    assert.equal(decide([exact, older, mon]).selected[0].value, 80);
    assert.throws(() => decide([revision, mon]), /LATE_OBSERVATION/);
    assert.throws(() => decide([fri, mon, { ...exact, firstSeenUtc: '' }]), /INVALID_UTC/);
  });

  it('does not rescue a bad known update with a stale price', () => {
    const known = { ...revision, firstSeenUtc: revision.publishedUtc };
    assert.throws(() => decide([fri, mon, { ...known, final: false }]), /PROVISIONAL_BAR/);
    assert.throws(() => decide([fri, mon, { ...known, value: NaN }]), /INVALID_VALUE/);
    assert.throws(() => decide([fri, mon, known, known]), /DUPLICATE_BAR/);
    assert.throws(() => decide([fri, mon, known, { ...known, series: { ...raw, vintage: 'v3' } }]),
      /AMBIGUOUS_RELEASE/);
  });

  it('requires the actual target, matching provider, and a raw lane', () => {
    assert.throws(() => selectRawAsOf({ expected: raw, rows: [fri] }, first, '2026-10-31', clock),
      /INVALID_TARGET/);
    assert.throws(() => decide([fri, { ...mon, series: { ...raw, provider: 'fallback' } }]), /SERIES_MISMATCH/);
    assert.throws(() => selectRawAsOf({ expected: total, rows: [] }, first, monday, clock), /RAW_REQUIRED/);
    assert.throws(() => decide(top.rows), /UNEXPECTED_BAR/);
  });

  it('aligns unsorted observations across DST with both source receipts', () => {
    const result = ratio([...bottom.rows].reverse());
    assert.deepEqual(result.points.map(p => p.session), [first, monday, tuesday]);
    assert.deepEqual(result.points.map(p => p.ratio), [2, 1.98, 2.4]);
    assert.equal(result.points[1].denominator.endUtc, mon.endUtc);
    assert.equal(result.ratioReturn, 2.4 / 2 - 1);
  });

  it('rejects interior gaps, shifted timestamps, duplicate dates and late legs', () => {
    const [a, b, c] = bottom.rows;
    assert.throws(() => ratio([a, c]), /INCOMPLETE_WINDOW/);
    assert.throws(() => ratio([a, { ...b, endUtc: '2026-11-02T20:00:00.000Z' }, c]), /UNEXPECTED_BAR/);
    assert.throws(() => ratio([a, a, c]), /DUPLICATE_BAR/);
    assert.throws(() => ratio([a, b, { ...c, firstSeenUtc: '2026-11-04T12:30:00.001Z' }]), /LATE_OBSERVATION/);
  });

  it('rejects identical legs, singletons and overflow', () => {
    assert.throws(() => rawRatioAsOf(top, top, first, tuesday, clock), /IDENTICAL_LEGS/);
    assert.throws(() => rawRatioAsOf({ ...top, rows: [fri] }, { ...bottom, rows: [bottom.rows[0]] },
      first, first, clock), /INSUFFICIENT_SESSIONS/);
    assert.throws(() => ratio(bottom.rows.map(r => ({ ...r, value: Number.MIN_VALUE }))), /INVALID_RATIO/);
  });
});

describe('Synthetic decision receipt', () => {
  const other = { ...raw, instrument: 'SECOND' };
  const start = '2026-11-24T21:00:00.000Z';
  const end = '2026-11-25T21:00:00.000Z';
  const correction = { ...bar({ ...raw, vintage: 'v2' }, start, 80),
    publishedUtc: '2026-11-26T12:29:00.000Z', firstSeenUtc: '2026-11-26T12:30:00.000Z' };
  const input = {
    numerator: { expected: raw, rows: [bar(raw, start, 100), bar(raw, end, 120), correction] },
    denominator: { expected: other, rows: [bar(other, start, 40), bar(other, end, 40)] },
    first: '2026-11-24', target: '2026-11-25', nextDayClock: clock,
    decidedUtc: '2026-11-26T12:31:00.000Z', publishedUtc: '2026-11-26T12:32:00.000Z',
    receivedUtc: '2026-11-27T17:44:59.999Z', orderLeadMinutes: 15,
  };

  it('records both vintages, decision times and the Thanksgiving week early close', () => {
    const record = syntheticDecision(input);
    assert.equal(record.cutoffUtc, correction.firstSeenUtc);
    assert.equal(record.decidedUtc, input.decidedUtc);
    assert.equal(record.publishedUtc, input.publishedUtc);
    assert.equal(record.receivedUtc, input.receivedUtc);
    assert.deepEqual(record.points.map(p => [p.numerator.vintage, p.denominator.vintage, p.ratio]),
      [['v2', 'v1', 2], ['v1', 'v1', 3]]);
    assert.equal(record.ratioReturn, 0.5);
    assert.equal(record.execution.orderDeadlineUtc, '2026-11-27T17:45:00.000Z');
    assert.equal(record.execution.earliestCloseUtc, '2026-11-27T18:00:00.000Z');
    assert.deepEqual(record.execution.missedSessions, []);
    assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
  });

  it('defers at or after the deadline without changing evidence', () => {
    for (const receivedUtc of ['2026-11-27T17:45:00.000Z', '2026-11-27T17:45:00.001Z']) {
      const record = syntheticDecision({ ...input, receivedUtc });
      assert.deepEqual(record.points, syntheticDecision(input).points);
      assert.deepEqual(record.execution.missedSessions, ['2026-11-27']);
      assert.equal(record.execution.earliestCloseUtc, '2026-11-30T21:00:00.000Z');
    }
  });

  it('keeps later revisions out of the entire receipt even before publication', () => {
    const future = { ...correction, series: { ...raw, vintage: 'v3' }, value: 999,
      publishedUtc: '2026-11-26T12:30:00.001Z', firstSeenUtc: '2026-11-26T12:30:00.002Z' };
    const numerator = { expected: raw, rows: [...input.numerator.rows, future] };
    assert.deepEqual(syntheticDecision({ ...input, numerator }), syntheticDecision(input));
  });

  it('blocks missing evidence, invalid clocks and unsupported execution', () => {
    assert.throws(() => syntheticDecision({ ...input, decidedUtc: correction.publishedUtc }), /BEFORE_INFORMATION/);
    assert.throws(() => syntheticDecision({ ...input, publishedUtc: correction.firstSeenUtc }), /INVALID_CHRONOLOGY/);
    assert.throws(() => syntheticDecision({ ...input, receivedUtc: input.decidedUtc }), /INVALID_CHRONOLOGY/);
    assert.throws(() => syntheticDecision({ ...input, receivedUtc: '' }), /INVALID_UTC/);
    for (const orderLeadMinutes of [0, 1.5, 210, NaN]) {
      assert.throws(() => syntheticDecision({ ...input, orderLeadMinutes }), /INVALID_ORDER_LEAD/);
    }
    assert.throws(() => syntheticDecision({ ...input, denominator: { expected: other, rows: [] } }), /INCOMPLETE/);
    assert.throws(() => syntheticDecision({ ...input, receivedUtc: '2028-01-01T00:00:00.000Z' }),
      /NO_SUPPORTED_EXECUTION/);
  });
});
