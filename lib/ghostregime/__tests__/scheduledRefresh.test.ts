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
  it('returns 3 for Monday run vs Friday snapshot (weekend-safe)', () => {
    const monday = new Date('2026-06-15T03:30:00.000Z');
    assert.strictEqual(computeSnapshotAgeDays(monday, '2026-06-12'), 3);
    assert.strictEqual(isSnapshotFreshByHealthStandard(3), true);
  });

  it('returns 5 when snapshot exceeds max age', () => {
    const run = new Date('2026-06-15T12:00:00.000Z');
    assert.strictEqual(computeSnapshotAgeDays(run, '2026-06-10'), 5);
    assert.strictEqual(isSnapshotFreshByHealthStandard(5), false);
  });
});

describe('isPersistedRowSchemaOutdated', () => {
  it('flags missing modern fields', () => {
    const row = baseRow({ infl_total_score_pre_tiebreak: undefined });
    assert.strictEqual(isPersistedRowSchemaOutdated(row), true);
  });

  it('accepts finite zero score (valid-zero schema correction)', () => {
    const row = baseRow({ infl_total_score_pre_tiebreak: 0 });
    assert.strictEqual(isPersistedRowSchemaOutdated(row), false);
  });

  it('rejects non-finite score', () => {
    const row = baseRow({ infl_total_score_pre_tiebreak: Number.NaN });
    assert.strictEqual(isPersistedRowSchemaOutdated(row), true);
  });
});

describe('evaluateScheduledRefreshPreflight', () => {
  // Sun 23:30 EDT — resolves eligible session to Friday 2026-06-12
  const fridayEveningCron = new Date('2026-06-15T03:30:00.000Z');
  // Tue 03:30 UTC after Monday session finalized — eligible = 2026-06-15 (Mon is holiday? Jun 15 2026 is Monday)
  // 2026-06-15 is Monday. Cron Tue Jun 16 03:30 UTC finalizes Monday Jun 15.
  const afterMondaySession = new Date('2026-06-16T03:30:00.000Z');

  it('skips fetch when persisted row matches eligible Friday session', () => {
    const latest = baseRow({ date: '2026-06-12', stale: undefined });
    const r = evaluateScheduledRefreshPreflight(latest, fridayEveningCron);
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.sessionStatus, 'session_current');
    assert.strictEqual(r.eligibleSessionDate, '2026-06-12');
    assert.strictEqual(r.denyReason, undefined);
  });

  it('triggers calculation when a new eligible weekday session is behind', () => {
    const latest = baseRow({ date: '2026-06-12' });
    const r = evaluateScheduledRefreshPreflight(latest, afterMondaySession);
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.sessionStatus, 'session_behind');
    assert.strictEqual(r.eligibleSessionDate, '2026-06-15');
    assert.ok(r.denyReason === 'session_behind' || r.denyReason === 'snapshot_too_old');
  });

  it('does not use four-day age alone to skip a behind session', () => {
    // Age 3 would have skipped under the old policy; session_behind must still compute.
    const latest = baseRow({ date: '2026-06-12' });
    const r = evaluateScheduledRefreshPreflight(latest, afterMondaySession);
    assert.strictEqual(r.ageDays, 4);
    assert.strictEqual(isSnapshotFreshByHealthStandard(r.ageDays!), true);
    assert.strictEqual(r.shouldSkipFetch, false);
  });

  it('denies when latest missing', () => {
    const r = evaluateScheduledRefreshPreflight(null, fridayEveningCron);
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.denyReason, 'missing_latest');
  });

  it('denies when latest stale', () => {
    const r = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-12', stale: true }), fridayEveningCron);
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.denyReason, 'latest_stale');
  });

  it('denies when schema outdated', () => {
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: '2026-06-12', row_engine_version: undefined as unknown as string }),
      fridayEveningCron
    );
    assert.strictEqual(r.shouldSkipFetch, false);
    assert.strictEqual(r.denyReason, 'schema_outdated');
  });

  it('fail-closes future-dated persisted row without fetch', () => {
    const r = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-16' }), fridayEveningCron);
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.failClosedWithoutFetch, true);
    assert.strictEqual(r.denyReason, 'future_dated_persisted');
    assert.strictEqual(r.sessionStatus, 'future_dated');
  });

  it('weekend: no unnecessary fetch when Friday tip is current', () => {
    const saturday = new Date('2026-06-13T18:00:00.000Z');
    const r = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-12' }), saturday);
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.sessionStatus, 'session_current');
  });

  it('holiday: Thanksgiving week skips when Wednesday tip matches eligible', () => {
    // 2026-11-26 Thanksgiving; Fri Nov 27 early close. Sat Nov 28 03:30 UTC → Fri Nov 27 eligible.
    const afterThanksgivingFriday = new Date('2026-11-28T03:30:00.000Z');
    const r = evaluateScheduledRefreshPreflight(
      baseRow({ date: '2026-11-27' }),
      afterThanksgivingFriday
    );
    assert.strictEqual(r.eligibleSessionDate, '2026-11-27');
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.sessionStatus, 'session_current');
  });

  it('unsupported calendar fail-closes without fetch', () => {
    const far = new Date('2030-06-15T03:30:00.000Z');
    const r = evaluateScheduledRefreshPreflight(baseRow({ date: '2026-06-12' }), far);
    assert.strictEqual(r.shouldSkipFetch, true);
    assert.strictEqual(r.failClosedWithoutFetch, true);
    assert.strictEqual(r.denyReason, 'calendar_unsupported');
    assert.strictEqual(r.sessionStatus, 'calendar_unavailable');
  });
});
