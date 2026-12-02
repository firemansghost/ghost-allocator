/**
 * Scheduled refresh preflight — session-aware eligibility for completed US equity sessions.
 *
 * Calendar age (max_age_days = 4) remains available for health/diagnostics compatibility.
 * It must NOT decide whether a new eligible session is processed.
 */

import { parseISO, differenceInDays, formatISO } from 'date-fns';
import type { GhostRegimeRow } from './types';
import {
  compareIsoDates,
  resolveLatestEligibleUsEquitySession,
  type EligibleSessionResult,
} from './usEquityCalendar';

/** Same standard as `app/api/ghostregime/health/route.ts` (diagnostic tolerance only). */
export const GHOSTREGIME_HEALTH_MAX_AGE_DAYS = 4;

export type ScheduledPreflightDenyReason =
  | 'missing_latest'
  | 'latest_stale'
  | 'schema_outdated'
  | 'snapshot_too_old'
  | 'future_dated_persisted'
  | 'calendar_unsupported'
  | 'no_eligible_session'
  | 'session_behind';

export type SessionFreshnessStatus =
  | 'session_current'
  | 'session_behind'
  | 'no_eligible_session'
  | 'future_dated'
  | 'calendar_unavailable';

export interface ScheduledRefreshPreflightResult {
  /** When true, serve persisted latest without calling market providers */
  shouldSkipFetch: boolean;
  denyReason?: ScheduledPreflightDenyReason;
  /** Calendar age for diagnostics/compatibility (not an eligibility gate). */
  ageDays?: number;
  maxAgeDays: number;
  eligibleSessionDate?: string | null;
  persistedSessionDate?: string | null;
  sessionStatus?: SessionFreshnessStatus;
  /** True when preflight fails closed without a market fetch (e.g. future-dated tip). */
  failClosedWithoutFetch?: boolean;
}

/**
 * Schema guard — must match engine `isRowOutdated` checks.
 * A finite score of zero is valid; missing/non-finite scores are not.
 */
export function isPersistedRowSchemaOutdated(row: GhostRegimeRow | null): boolean {
  if (!row) return false;
  const score = row.infl_total_score_pre_tiebreak;
  const scoreMissing = typeof score !== 'number' || !Number.isFinite(score);
  return (
    scoreMissing ||
    !row.row_computed_at_utc ||
    !row.row_build_commit ||
    !row.row_engine_version
  );
}

/** Calendar age from snapshot date to run date (UTC midnight), matching health endpoint */
export function computeSnapshotAgeDays(runDateUtc: Date, snapshotDateStr: string): number {
  const latestDate = parseISO(snapshotDateStr);
  const todayUtc = new Date(runDateUtc);
  todayUtc.setUTCHours(0, 0, 0, 0);
  const latestDateUtc = new Date(latestDate);
  latestDateUtc.setUTCHours(0, 0, 0, 0);
  return differenceInDays(todayUtc, latestDateUtc);
}

export function isSnapshotFreshByHealthStandard(
  ageDays: number,
  maxAgeDays: number = GHOSTREGIME_HEALTH_MAX_AGE_DAYS
): boolean {
  return ageDays <= maxAgeDays;
}

export function resolveEligibleSessionForRun(
  runDateUtc: Date
): EligibleSessionResult {
  return resolveLatestEligibleUsEquitySession(runDateUtc);
}

/**
 * Evaluate whether scheduled cron may return persisted latest without market fetch.
 * Eligibility is driven by completed US equity sessions, not the four-day health age gate.
 */
export function evaluateScheduledRefreshPreflight(
  latest: GhostRegimeRow | null,
  runDateUtc: Date,
  maxAgeDays: number = GHOSTREGIME_HEALTH_MAX_AGE_DAYS
): ScheduledRefreshPreflightResult {
  const eligible = resolveEligibleSessionForRun(runDateUtc);
  const eligibleSessionDate = eligible.sessionDate;
  const ageDays = latest ? computeSnapshotAgeDays(runDateUtc, latest.date) : undefined;

  if (!eligible.ok && eligible.reason === 'calendar_unsupported') {
    return {
      shouldSkipFetch: true,
      denyReason: 'calendar_unsupported',
      ageDays,
      maxAgeDays,
      eligibleSessionDate: null,
      persistedSessionDate: latest?.date ?? null,
      sessionStatus: 'calendar_unavailable',
      failClosedWithoutFetch: true,
    };
  }

  if (!latest) {
    return {
      shouldSkipFetch: false,
      denyReason: 'missing_latest',
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: null,
      sessionStatus:
        eligibleSessionDate == null ? 'no_eligible_session' : 'session_behind',
    };
  }

  if (latest.stale === true) {
    return {
      shouldSkipFetch: false,
      denyReason: 'latest_stale',
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: latest.date,
      sessionStatus:
        eligibleSessionDate == null
          ? 'no_eligible_session'
          : compareIsoDates(latest.date, eligibleSessionDate) === 0
            ? 'session_current'
            : 'session_behind',
    };
  }

  if (isPersistedRowSchemaOutdated(latest)) {
    return {
      shouldSkipFetch: false,
      denyReason: 'schema_outdated',
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: latest.date,
      sessionStatus:
        eligibleSessionDate == null
          ? 'no_eligible_session'
          : compareIsoDates(latest.date, eligibleSessionDate) === 0
            ? 'session_current'
            : 'session_behind',
    };
  }

  if (eligibleSessionDate == null) {
    // No completed+finalized session yet — do not fetch; preserve valid LKG.
    return {
      shouldSkipFetch: true,
      denyReason: 'no_eligible_session',
      ageDays,
      maxAgeDays,
      eligibleSessionDate: null,
      persistedSessionDate: latest.date,
      sessionStatus: 'no_eligible_session',
    };
  }

  const cmp = compareIsoDates(latest.date, eligibleSessionDate);
  if (cmp > 0) {
    return {
      shouldSkipFetch: true,
      denyReason: 'future_dated_persisted',
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: latest.date,
      sessionStatus: 'future_dated',
      failClosedWithoutFetch: true,
    };
  }

  if (cmp === 0) {
    return {
      shouldSkipFetch: true,
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: latest.date,
      sessionStatus: 'session_current',
    };
  }

  // Persisted tip predates the eligible target session — attempt scheduled computation.
  // Keep snapshot_too_old as a diagnostic alias when calendar age also exceeds health max.
  const denyReason: ScheduledPreflightDenyReason =
    ageDays !== undefined && !isSnapshotFreshByHealthStandard(ageDays, maxAgeDays)
      ? 'snapshot_too_old'
      : 'session_behind';

  return {
    shouldSkipFetch: false,
    denyReason,
    ageDays,
    maxAgeDays,
    eligibleSessionDate,
    persistedSessionDate: latest.date,
    sessionStatus: 'session_behind',
  };
}

/** Build a recent snapshot date string for tests (UTC date) */
export function formatRunDateUtc(date: Date): string {
  return formatISO(date, { representation: 'date' });
}
