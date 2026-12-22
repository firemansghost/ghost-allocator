/**
 * Scheduled refresh preflight — session-aware eligibility for completed US equity sessions.
 *
 * Calendar age (max_age_days = 4) remains available for health/diagnostics compatibility.
 * It must NOT decide whether a new eligible session is processed.
 *
 * Control-flow order (fail closed before recovery/fetch):
 * 1. Unsupported calendar / invalid instant
 * 2. Validate persisted date (when latest exists)
 * 3. Require an eligible target for any fetch/compute path
 * 4. Future-dated tip (before stale/schema recovery can fetch)
 * 5. Valid current tip → no fetch
 * 6. Stale/schema on target or behind target → fetch (recovery / new session)
 */

import { parseISO } from 'date-fns';
import { marketPointDateKey } from './targetSession';
import type { GhostRegimeRow } from './types';
import {
  compareIsoDates,
  isIsoCalendarDate,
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
  | 'invalid_persisted_date'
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
  /** True when preflight fails closed without a market fetch. */
  failClosedWithoutFetch?: boolean;
  /**
   * When true with failClosedWithoutFetch and no usable LKG, engine must throw
   * GHOSTREGIME_NOT_READY without calling providers or writing storage.
   */
  notReadyWithoutFetch?: boolean;
  /** Same-date recovery of stale/schema-outdated tip is allowed when fetching. */
  allowSameDateRecovery?: boolean;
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
  const runDay = parseISO(`${formatRunDateUtc(runDateUtc)}T00:00:00Z`);
  const snapshotDay = parseISO(`${snapshotDateStr}T00:00:00Z`);
  // UTC midnights stay exactly one day apart across host daylight-saving changes.
  return (runDay.getTime() - snapshotDay.getTime()) / 86_400_000;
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

function failClosed(args: {
  denyReason: ScheduledPreflightDenyReason;
  maxAgeDays: number;
  ageDays?: number;
  eligibleSessionDate: string | null;
  persistedSessionDate: string | null;
  sessionStatus: SessionFreshnessStatus;
  notReadyWithoutFetch?: boolean;
}): ScheduledRefreshPreflightResult {
  return {
    shouldSkipFetch: true,
    denyReason: args.denyReason,
    ageDays: args.ageDays,
    maxAgeDays: args.maxAgeDays,
    eligibleSessionDate: args.eligibleSessionDate,
    persistedSessionDate: args.persistedSessionDate,
    sessionStatus: args.sessionStatus,
    failClosedWithoutFetch: true,
    notReadyWithoutFetch: args.notReadyWithoutFetch === true,
  };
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
  const persistedDateRaw = latest?.date ?? null;
  const ageDays =
    latest && persistedDateRaw && isIsoCalendarDate(persistedDateRaw)
      ? computeSnapshotAgeDays(runDateUtc, persistedDateRaw)
      : undefined;

  // 1. Calendar / instant failures — always fail closed (with or without latest).
  if (!eligible.ok && (eligible.reason === 'calendar_unsupported' || eligible.reason === 'invalid_instant')) {
    return failClosed({
      denyReason: 'calendar_unsupported',
      maxAgeDays,
      ageDays,
      eligibleSessionDate: null,
      persistedSessionDate: persistedDateRaw,
      sessionStatus: 'calendar_unavailable',
      notReadyWithoutFetch: !latest,
    });
  }

  // 2. Validate persisted date before any comparison / recovery fetch.
  if (latest && (!persistedDateRaw || !isIsoCalendarDate(persistedDateRaw))) {
    return failClosed({
      denyReason: 'invalid_persisted_date',
      maxAgeDays,
      ageDays,
      eligibleSessionDate: eligibleSessionDate ?? null,
      persistedSessionDate: persistedDateRaw,
      sessionStatus: 'calendar_unavailable',
      notReadyWithoutFetch: false,
    });
  }

  // 3. No eligible target — never enter scheduled market computation.
  if (eligibleSessionDate == null) {
    if (!latest) {
      return failClosed({
        denyReason: 'no_eligible_session',
        maxAgeDays,
        eligibleSessionDate: null,
        persistedSessionDate: null,
        sessionStatus: 'no_eligible_session',
        notReadyWithoutFetch: true,
      });
    }
    const unusable = latest.stale === true || isPersistedRowSchemaOutdated(latest);
    if (unusable) {
      return failClosed({
        denyReason: latest.stale === true ? 'latest_stale' : 'schema_outdated',
        maxAgeDays,
        ageDays,
        eligibleSessionDate: null,
        persistedSessionDate: persistedDateRaw,
        sessionStatus: 'no_eligible_session',
      });
    }
    return {
      shouldSkipFetch: true,
      denyReason: 'no_eligible_session',
      ageDays,
      maxAgeDays,
      eligibleSessionDate: null,
      persistedSessionDate: persistedDateRaw,
      sessionStatus: 'no_eligible_session',
    };
  }

  // 4. Future-dated tip — before stale/schema recovery can initiate a fetch.
  if (latest && persistedDateRaw && compareIsoDates(persistedDateRaw, eligibleSessionDate) > 0) {
    return failClosed({
      denyReason: 'future_dated_persisted',
      maxAgeDays,
      ageDays,
      eligibleSessionDate,
      persistedSessionDate: persistedDateRaw,
      sessionStatus: 'future_dated',
    });
  }

  // 5. Missing latest with a valid eligible target → authorized cold-start compute (fetch).
  if (!latest) {
    return {
      shouldSkipFetch: false,
      denyReason: 'missing_latest',
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: null,
      sessionStatus: 'session_behind',
      allowSameDateRecovery: false,
    };
  }

  const cmp = compareIsoDates(persistedDateRaw!, eligibleSessionDate);
  const schemaOutdated = isPersistedRowSchemaOutdated(latest);
  const isStale = latest.stale === true;

  // Valid tip already on target session → no fetch.
  if (cmp === 0 && !isStale && !schemaOutdated) {
    return {
      shouldSkipFetch: true,
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: persistedDateRaw,
      sessionStatus: 'session_current',
    };
  }

  // Stale or schema-outdated on the target session → recovery fetch (same-date allowed).
  if (cmp === 0 && (isStale || schemaOutdated)) {
    return {
      shouldSkipFetch: false,
      denyReason: isStale ? 'latest_stale' : 'schema_outdated',
      ageDays,
      maxAgeDays,
      eligibleSessionDate,
      persistedSessionDate: persistedDateRaw,
      sessionStatus: 'session_current',
      allowSameDateRecovery: true,
    };
  }

  // Tip predates eligible session → attempt scheduled computation for the new session.
  const denyReason: ScheduledPreflightDenyReason = isStale
    ? 'latest_stale'
    : schemaOutdated
      ? 'schema_outdated'
      : ageDays !== undefined && !isSnapshotFreshByHealthStandard(ageDays, maxAgeDays)
        ? 'snapshot_too_old'
        : 'session_behind';

  return {
    shouldSkipFetch: false,
    denyReason,
    ageDays,
    maxAgeDays,
    eligibleSessionDate,
    persistedSessionDate: persistedDateRaw,
    sessionStatus: 'session_behind',
    allowSameDateRecovery: false,
  };
}

/** UTC run day, independent of the host timezone */
export function formatRunDateUtc(date: Date): string {
  return marketPointDateKey(date);
}
