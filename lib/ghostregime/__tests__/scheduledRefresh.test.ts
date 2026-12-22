/**
 * Scheduled refresh preflight — session-aware eligibility (not four-day age gate)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { GhostRegimeRow } from '../types';
import {
  GHOSTREGIME_HEALTH_MAX_AGE_DAYS,
  computeSnapshotAgeDays,
  evaluateScheduledRefreshPreflight,
  isPersistedRowSchemaOutdated,
  isSnapshotFreshByHealthStandard,
} from '../scheduledRefresh';

function baseRow(overrides: Partial<GhostRegimeRow> = {}): GhostRegimeRow {
  return {
    date: '2026-06-13',
    run_date_utc: '2026-06-13',
    regime: 'GOLDILOCKS',
    risk_regime: 'RISK ON',
    risk_score: 1,
    infl_score: 0,
    infl_core_score: 0,
    infl_sat_score: 0,
    infl_total_score_pre_tiebreak: 1,
    risk_axis: 'RiskOn',
    infl_axis: 'Disinflation',
    risk_tiebreaker_used: false,
    infl_tiebreaker_used: false,
    stocks_vams_state: 0,
    gold_vams_state: 0,
    btc_vams_state: 0,
    stocks_target: 0.5,
    gold_target: 0.2,
    btc_target: 0.05,
    stocks_scale: 1,
    gold_scale: 1,
    btc_scale: 1,
    stocks_actual: 0.5,
    gold_actual: 0.2,
    btc_actual: 0.05,
    cash: 0.2,
    flip_watch_status: 'NONE',
    source: 'computed',
    row_computed_at_utc: '2026-06-13T12:00:00.000Z',
    row_build_commit: 'abc',
    row_engine_version: 'ghostregime-v1',
    ...overrides,
  };
}

describe('GHOSTREGIME_HEALTH_MAX_AGE_DAYS', () => {
  it('matches health endpoint max_age_days (diagnostic only)', () => {
    assert.strictEqual(GHOSTREGIME_HEALTH_MAX_AGE_DAYS, 4);
  });
});

describe('computeSnapshotAgeDays', () => {
  it('uses UTC days through DST changes and year boundaries, including future dates', () => {
    assert.equal(computeSnapshotAgeDays(new Date('2026-03-09T00:00:00Z'), '2026-03-06'), 3);
    assert.equal(computeSnapshotAgeDays(new Date('2026-11-02T23:59:59Z'), '2026-10-30'), 3);
    assert.equal(computeSnapshotAgeDays(new Date('2026-12-31T23:59:59Z'), '2027-01-01'), -1);
  });

  it('returns 3 for Monday run vs Friday snapshot (weekend-safe)', () => {
    const monday = new Date('2026-06-15T03:30:00.000Z');
    assert.strictEqual(computeSnapshotAgeDays(monday, '2026-06-12'), 3);
    assert.strictEqual(isSnapshotFreshByHealthStandard(3), true);
  });
});

describe('isPersistedRowSchemaOutdated', () => {
  it('flags missing modern fields', () => {
    assert.strictEqual(
      isPersistedRowSchemaOutdated(baseRow({ infl_total_score_pre_tiebreak: undefined })),
      true
    );
  });

  it('accepts finite zero score', () => {
    assert.strictEqual(
      isPersistedRowSchemaOutdated(baseRow({ infl_total_score_pre_tiebreak: 0 })),
      false
    );
  });
});

describe('evaluateScheduledRefreshPreflight', () => {
  const fridayEveningCron = new Date('2026-06-15T03:30:00.000Z');
  const afterMondaySession = new Date('2026-06-16T03:30:00.000Z');

  it('skips fetch when persisted row matches eligible Friday session', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: '2026-06-12', stale: undefined }),
      fridayEveningCron
    );
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.sessionStatus, 'session_current');
    assert.strictEqual(r.eligibleSessionDate, '2026-06-12');
    assert.strictEqual(r.failClosedWithoutFetch, undefined);
  });

  it('triggers calculation when a new eligible weekday session is behind', () => {
    const r = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-12' }), afterMondaySession);
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.sessionStatus, 'session_behind');
    assert.strictEqual(r.eligibleSessionDate, '2026-06-15');
  });

  it('future-dated fails closed before stale recovery can fetch', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: '2026-06-16', stale: true }),
      fridayEveningCron
    );
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.failClosedWithoutFetch, true);
    assert.strictEqual(r.denyReason, 'future_dated_persisted');
    assert.notStrictEqual(r.denyReason, 'latest_stale');
  });

  it('future-dated fails closed before schema recovery can fetch', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({
        date: '2026-06-16',
        infl_total_score_pre_tiebreak: undefined,
      }),
      fridayEveningCron
    );
    assert.strictEqual(r.failClosedWithoutFetch, true);
    assert.strictEqual(r.denyReason, 'future_dated_persisted');
  });

  it('invalid persisted date fails closed without fetch', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: 'not-a-date' }),
      fridayEveningCron
    );
    assert.strictEqual(r.failClosedWithoutFetch, true);
    assert.strictEqual(r.denyReason, 'invalid_persisted_date');
  });

  it('unsupported calendar fails closed with or without latest', () => {
    const far = new Date('2030-06-15T03:30:00.000Z');
    const withLatest = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-12' }), far);
    assert.strictEqual(withLatest.failClosedWithoutFetch, true);
    assert.strictEqual(withLatest.notReadyWithoutFetch, false);
    const without = evaluateScheduledRefreshPreflight(null, far);
    assert.strictEqual(without.failClosedWithoutFetch, true);
    assert.strictEqual(without.notReadyWithoutFetch, true);
    assert.strictEqual(without.shouldSkipFetch, true);
  });

  it('stale same-date tip allows recovery fetch', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: '2026-06-12', stale: true }),
      fridayEveningCron
    );
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.allowSameDateRecovery, true);
    assert.strictEqual(r.denyReason, 'latest_stale');
  });

  it('schema-outdated same-date tip allows recovery fetch', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: '2026-06-12', row_engine_version: undefined as unknown as string }),
      fridayEveningCron
    );
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.allowSameDateRecovery, true);
    assert.strictEqual(r.denyReason, 'schema_outdated');
  });

  it('missing latest with eligible target attempts compute', () => {
    const r = evaluateScheduledRefreshPreflight(null, fridayEveningCron);
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.denyReason, 'missing_latest');
    assert.strictEqual(r.eligibleSessionDate, '2026-06-12');
  });

  it('weekend: no unnecessary fetch when Friday tip is current', () => {
    const saturday = new Date('2026-06-13T18:00:00.000Z');
    const r = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-12' }), saturday);
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.sessionStatus, 'session_current');
  });
});
