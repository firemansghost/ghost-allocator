#!/usr/bin/env node
/**
 * GhostRegime bounded read-after-write publication verification.
 *
 * Pure Node ESM (no package imports). Used by:
 * - `.github/workflows/ghostregime-daily.yml` after a successful refresh
 * - deterministic unit tests via injectable fetch/sleep/now
 *
 * Does NOT call authenticated refresh endpoints.
 * Regex redaction is best-effort sanitization for known patterns only —
 * it does not guarantee removal of arbitrary secrets. Prefer allowlisted diagnostics.
 */

/** @typedef {'match' | 'stale_previous' | 'unexpected_newer_or_conflict'} AttemptClass */

/**
 * @typedef {object} SnapshotIdentity
 * @property {string} date
 * @property {string} engineVersion
 * @property {string} buildCommit
 * @property {string} computedAt
 */

/**
 * @typedef {object} VerificationOutcome
 * @property {boolean} ok
 * @property {string} classification
 * @property {string} reason
 * @property {number} attempts
 * @property {number} elapsedMs
 * @property {string | null} expectedDate
 * @property {string | null} observedTodayDate
 * @property {string | null} observedHealthDate
 * @property {string | null} freshnessStatus
 * @property {SnapshotIdentity | null} expected
 */

export const DEFAULT_MAX_MS = 120_000;
export const DEFAULT_INTERVAL_MS = 5_000;

export const OUTCOME = Object.freeze({
  RECOMPUTED_PERSISTED_AND_VERIFIED: 'recomputed_persisted_and_verified',
  EXISTING_SNAPSHOT_SERVED_AND_VERIFIED: 'existing_snapshot_served_and_verified',
  REFRESH_OR_PERSISTENCE_FAILURE: 'refresh_or_persistence_failure',
  PERSIST_CLAIMED_VERIFICATION_FAILED: 'persist_claimed_verification_failed',
  REQUIRED_CONFIGURATION_MISSING: 'required_configuration_missing',
  INVALID_OR_UNEXPECTED_RESPONSE: 'invalid_or_unexpected_response',
});

/** Supported refresh_attempt → refresh_outcome combinations for successful verification. */
export const SUPPORTED_REFRESH_COMBINATIONS = Object.freeze({
  scheduled: Object.freeze([
    'scheduled_recomputed_and_persisted',
    'scheduled_served_persisted_no_fetch',
    'computed_and_persisted',
  ]),
  force: Object.freeze(['computed_and_persisted']),
});

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ENGINE_VERSION_RE = /^ghostregime-v\d+\.\d+\.\d+$/;
const GIT_COMMIT_RE = /^[0-9a-f]{7,40}$/i;
const COMPUTED_AT_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const RECOGNIZED_HEALTH_STATUS = new Set(['OK', 'WARN']);
const PUBLIC_READ_ATTEMPT = 'read';
const PUBLIC_READ_OUTCOME = 'served_persisted_snapshot';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function asNonEmptyString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isIsoCalendarDate(value) {
  if (!asNonEmptyString(value)) return false;
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isEngineVersion(value) {
  const s = asNonEmptyString(value);
  return Boolean(s && ENGINE_VERSION_RE.test(s));
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isGitCommit(value) {
  const s = asNonEmptyString(value);
  return Boolean(s && GIT_COMMIT_RE.test(s));
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isComputedAtUtc(value) {
  const s = asNonEmptyString(value);
  if (!s || !COMPUTED_AT_RE.test(s)) return false;
  const ms = Date.parse(s);
  return Number.isFinite(ms);
}

/**
 * Validate persisted-row provenance formats without echoing raw values.
 * @param {{ engineVersion: unknown, buildCommit: unknown, computedAt: unknown }} fields
 * @param {string} label
 * @returns {{ ok: true, engineVersion: string, buildCommit: string, computedAt: string } | { ok: false, reason: string }}
 */
export function validateProvenanceFields(fields, label) {
  if (!isEngineVersion(fields.engineVersion)) {
    return { ok: false, reason: `${label} invalid row_engine_version format` };
  }
  if (!isGitCommit(fields.buildCommit)) {
    return { ok: false, reason: `${label} invalid row_build_commit format` };
  }
  if (!isComputedAtUtc(fields.computedAt)) {
    return { ok: false, reason: `${label} invalid row_computed_at_utc format` };
  }
  return {
    ok: true,
    engineVersion: /** @type {string} */ (fields.engineVersion),
    buildCommit: /** @type {string} */ (fields.buildCommit),
    computedAt: /** @type {string} */ (fields.computedAt),
  };
}

/**
 * Validate configured timing values.
 * @param {unknown} maxMs
 * @param {unknown} intervalMs
 * @returns {{ ok: true, maxMs: number, intervalMs: number } | { ok: false, reason: string }}
 */
export function validateTimingArgs(maxMs, intervalMs) {
  if (!Number.isFinite(maxMs) || /** @type {number} */ (maxMs) <= 0) {
    return { ok: false, reason: `Invalid maxMs: ${String(maxMs)}` };
  }
  if (!Number.isFinite(intervalMs) || /** @type {number} */ (intervalMs) <= 0) {
    return { ok: false, reason: `Invalid intervalMs: ${String(intervalMs)}` };
  }
  return {
    ok: true,
    maxMs: /** @type {number} */ (maxMs),
    intervalMs: /** @type {number} */ (intervalMs),
  };
}

/**
 * Extract expected persisted-row identity from a refresh API response.
 * Uses row_* fields only (not serving-runtime engine_version/build_commit).
 * @param {unknown} refreshData
 */
export function extractExpectedIdentity(refreshData) {
  if (!isPlainObject(refreshData)) {
    return {
      ok: false,
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: 'Refresh response is not a JSON object',
    };
  }

  if ('error' in refreshData) {
    return {
      ok: false,
      classification: OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE,
      reason: `Refresh API error: ${String(refreshData.error)}`,
    };
  }

  if (refreshData.stale === true) {
    return {
      ok: false,
      classification: OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE,
      reason: `Refresh returned stale=true (${asNonEmptyString(refreshData.stale_reason) || 'no reason'})`,
    };
  }

  const dataSource = asNonEmptyString(refreshData.data_source);
  if (dataSource === 'computed_forced_unpersisted' || dataSource === 'computed_debug') {
    return {
      ok: false,
      classification: OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE,
      reason: `Refresh did not persist a latest snapshot (data_source=${dataSource})`,
    };
  }

  const serveMetadata = isPlainObject(refreshData.serve_metadata)
    ? refreshData.serve_metadata
    : null;
  const refreshOutcome = serveMetadata
    ? asNonEmptyString(serveMetadata.refresh_outcome)
    : null;
  const refreshAttempt = serveMetadata
    ? asNonEmptyString(serveMetadata.refresh_attempt)
    : null;

  if (!refreshAttempt || !refreshOutcome) {
    return {
      ok: false,
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: 'Refresh serve_metadata missing refresh_attempt or refresh_outcome',
    };
  }

  const supported = SUPPORTED_REFRESH_COMBINATIONS[refreshAttempt];
  if (!supported || !supported.includes(refreshOutcome)) {
    return {
      ok: false,
      classification: OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE,
      reason: 'Unsupported refresh_attempt/refresh_outcome combination',
    };
  }

  const date = asNonEmptyString(refreshData.date);
  if (!date || !isIsoCalendarDate(date)) {
    return {
      ok: false,
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: 'Refresh response missing valid ISO calendar date',
    };
  }

  const provenance = validateProvenanceFields(
    {
      engineVersion: refreshData.row_engine_version,
      buildCommit: refreshData.row_build_commit,
      computedAt: refreshData.row_computed_at_utc,
    },
    'Refresh response'
  );
  if (!provenance.ok) {
    return {
      ok: false,
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: provenance.reason,
    };
  }

  return {
    ok: true,
    identity: {
      date,
      engineVersion: provenance.engineVersion,
      buildCommit: provenance.buildCommit,
      computedAt: provenance.computedAt,
    },
    refreshOutcome,
    refreshAttempt,
  };
}

/**
 * Map a supported refresh outcome to a success classification.
 * Unsupported outcomes must not reach this helper.
 * @param {string} refreshOutcome
 */
export function successClassificationForRefreshOutcome(refreshOutcome) {
  if (refreshOutcome === 'scheduled_served_persisted_no_fetch') {
    return OUTCOME.EXISTING_SNAPSHOT_SERVED_AND_VERIFIED;
  }
  if (
    refreshOutcome === 'scheduled_recomputed_and_persisted' ||
    refreshOutcome === 'computed_and_persisted'
  ) {
    return OUTCOME.RECOMPUTED_PERSISTED_AND_VERIFIED;
  }
  throw new Error(`Unsupported refresh outcome for success classification: ${refreshOutcome}`);
}

/**
 * Extract persisted-row identity from public /today.
 * Requires persisted-read semantics from the live public contract.
 * Does not fall back to serving-runtime build_commit/engine_version.
 * @param {unknown} todayData
 */
export function extractTodayIdentity(todayData) {
  if (!isPlainObject(todayData)) {
    return { ok: false, reason: '/today response is not a JSON object' };
  }
  if ('error' in todayData) {
    return { ok: false, reason: '/today error response' };
  }
  if (todayData.stale === true) {
    return {
      ok: false,
      reason: '/today computation-stale=true',
    };
  }

  if (asNonEmptyString(todayData.data_source) !== 'persisted') {
    return {
      ok: false,
      reason: '/today missing or unsupported persisted-read data_source',
    };
  }

  const serveMetadata = isPlainObject(todayData.serve_metadata)
    ? todayData.serve_metadata
    : null;
  if (!serveMetadata) {
    return { ok: false, reason: '/today missing serve_metadata for persisted-read contract' };
  }
  if (asNonEmptyString(serveMetadata.refresh_attempt) !== PUBLIC_READ_ATTEMPT) {
    return {
      ok: false,
      reason: '/today serve_metadata.refresh_attempt must be read for public verification',
    };
  }
  if (asNonEmptyString(serveMetadata.refresh_outcome) !== PUBLIC_READ_OUTCOME) {
    return {
      ok: false,
      reason: '/today serve_metadata.refresh_outcome must be served_persisted_snapshot',
    };
  }
  if (serveMetadata.persisted_snapshot_preserved !== true) {
    return {
      ok: false,
      reason: '/today serve_metadata.persisted_snapshot_preserved must be true',
    };
  }

  const date = asNonEmptyString(todayData.date);
  if (!date || !isIsoCalendarDate(date)) {
    return { ok: false, reason: '/today missing valid ISO calendar date' };
  }

  const provenance = validateProvenanceFields(
    {
      engineVersion: todayData.row_engine_version,
      buildCommit: todayData.row_build_commit,
      computedAt: todayData.row_computed_at_utc,
    },
    '/today'
  );
  if (!provenance.ok) {
    return { ok: false, reason: provenance.reason };
  }

  return {
    ok: true,
    identity: {
      date,
      engineVersion: provenance.engineVersion,
      buildCommit: provenance.buildCommit,
      computedAt: provenance.computedAt,
    },
    servingBuildCommit: isGitCommit(todayData.build_commit)
      ? /** @type {string} */ (todayData.build_commit)
      : null,
    servingEngineVersion: isEngineVersion(todayData.engine_version)
      ? /** @type {string} */ (todayData.engine_version)
      : null,
  };
}

/**
 * Extract persisted-row identity + freshness from public /health.
 * Uses latest.row_* only — never health-level serving build_commit as row identity.
 * @param {unknown} healthData
 */
export function extractHealthIdentity(healthData) {
  if (!isPlainObject(healthData)) {
    return { ok: false, reason: '/health response is not a JSON object' };
  }
  if (healthData.ok !== true) {
    return { ok: false, reason: `/health ok!==true (${String(healthData.status || 'unknown')})` };
  }

  const status = asNonEmptyString(healthData.status);
  if (!status || !RECOGNIZED_HEALTH_STATUS.has(status)) {
    return {
      ok: false,
      reason: `/health unrecognized status (${String(healthData.status || 'missing')})`,
    };
  }

  const latest = isPlainObject(healthData.latest) ? healthData.latest : null;
  const freshness = isPlainObject(healthData.freshness) ? healthData.freshness : null;
  if (!latest || !freshness) {
    return { ok: false, reason: '/health missing latest or freshness object' };
  }

  const latestDate = asNonEmptyString(latest.date);
  const freshnessDate = asNonEmptyString(freshness.latest_date);
  if (!latestDate || !isIsoCalendarDate(latestDate)) {
    return { ok: false, reason: '/health.latest missing valid ISO calendar date' };
  }
  if (!freshnessDate || !isIsoCalendarDate(freshnessDate)) {
    return { ok: false, reason: '/health.freshness missing valid latest_date' };
  }
  if (latestDate !== freshnessDate) {
    return {
      ok: false,
      reason: `/health latest.date (${latestDate}) != freshness.latest_date (${freshnessDate})`,
    };
  }

  if (
    typeof freshness.age_days !== 'number' ||
    !Number.isFinite(freshness.age_days) ||
    typeof freshness.max_age_days !== 'number' ||
    !Number.isFinite(freshness.max_age_days) ||
    typeof freshness.is_fresh !== 'boolean'
  ) {
    return { ok: false, reason: '/health.freshness missing required numeric/boolean fields' };
  }

  if (latest.stale === true) {
    return {
      ok: false,
      reason: '/health.latest computation-stale=true',
    };
  }

  const provenance = validateProvenanceFields(
    {
      engineVersion: latest.row_engine_version,
      buildCommit: latest.row_build_commit,
      computedAt: latest.row_computed_at_utc,
    },
    '/health.latest'
  );
  if (!provenance.ok) {
    return { ok: false, reason: provenance.reason };
  }

  return {
    ok: true,
    identity: {
      date: latestDate,
      engineVersion: provenance.engineVersion,
      buildCommit: provenance.buildCommit,
      computedAt: provenance.computedAt,
    },
    freshnessStatus: status,
    servingBuildCommit: isGitCommit(healthData.build_commit)
      ? /** @type {string} */ (healthData.build_commit)
      : null,
    servingEngineVersion: isEngineVersion(healthData.engine_version)
      ? /** @type {string} */ (healthData.engine_version)
      : null,
  };
}

/**
 * Compare observed persisted identity to expected.
 * Required expected provenance fields must be present and equal on observed.
 * @param {SnapshotIdentity} expected
 * @param {SnapshotIdentity} observed
 * @returns {AttemptClass}
 */
export function compareIdentities(expected, observed) {
  if (observed.date < expected.date) return 'stale_previous';
  if (observed.date > expected.date) return 'unexpected_newer_or_conflict';

  if (observed.engineVersion !== expected.engineVersion) {
    return 'unexpected_newer_or_conflict';
  }
  if (observed.buildCommit !== expected.buildCommit) {
    return 'unexpected_newer_or_conflict';
  }
  if (observed.computedAt !== expected.computedAt) {
    return 'unexpected_newer_or_conflict';
  }
  return 'match';
}

// The query is restricted to the expected day. An empty array can be propagation
// lag. A second row or a different identity is a conflict, even on no-fetch runs.
function checkHistory(result, expected) {
  if (!result.ok) return result;
  const rows = result.data;
  if (Array.isArray(rows) && rows.length === 0) {
    return { ok: false, retryable: true, reason: '/history missing expected session' };
  }
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!isPlainObject(row) || row.date !== expected.date || 'error' in row || ('stale' in row && row.stale !== false) ||
      compareIdentities(expected, {
        date: row.date,
        engineVersion: row.row_engine_version,
        buildCommit: row.row_build_commit,
        computedAt: row.row_computed_at_utc,
      }) !== 'match') {
    return {
      ok: false,
      retryable: false,
      classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
      reason: '/history requires exactly one valid matching persisted row',
    };
  }
  return { ok: true };
}

/**
 * Classify paired /today and /health observations against expected.
 * Evaluate each endpoint vs expected first; transient expected-vs-older disagreement retries.
 * @param {SnapshotIdentity} expected
 * @param {SnapshotIdentity} todayIdentity
 * @param {SnapshotIdentity} healthIdentity
 * @returns {AttemptClass}
 */
export function classifyObservation(expected, todayIdentity, healthIdentity) {
  const todayCmp = compareIdentities(expected, todayIdentity);
  const healthCmp = compareIdentities(expected, healthIdentity);

  if (todayCmp === 'match' && healthCmp === 'match') {
    return 'match';
  }

  if (
    todayCmp === 'unexpected_newer_or_conflict' ||
    healthCmp === 'unexpected_newer_or_conflict'
  ) {
    return 'unexpected_newer_or_conflict';
  }

  // Remaining cases are combinations of match/stale_previous — retryable lag.
  return 'stale_previous';
}

/**
 * @param {string} body
 */
export function parseJsonBody(body) {
  try {
    return { ok: true, data: JSON.parse(body) };
  } catch (err) {
    return {
      ok: false,
      reason: `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Best-effort redaction of known secret patterns. Not a guarantee for arbitrary secrets.
 * @param {string} text
 */
export function redactSecrets(text) {
  return String(text)
    .replace(/x-ghostregime-cron\s*[:=]\s*\S+/gi, 'x-ghostregime-cron: [REDACTED]')
    .replace(/cron_secret=[^&\s]+/gi, 'cron_secret=[REDACTED]')
    .replace(/GHOSTREGIME_CRON_SECRET\s*[:=]\s*\S+/gi, 'GHOSTREGIME_CRON_SECRET=[REDACTED]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/SYNTHETIC_SECRET_[A-Za-z0-9_-]+/g, '[REDACTED]');
}

/**
 * Allowlisted diagnostic object for logs/summaries/JSON artifacts.
 * @param {VerificationOutcome} outcome
 * @param {object} [extra]
 */
export function toAllowlistedDiagnostic(outcome, extra = {}) {
  const expected =
    outcome.expected &&
    isIsoCalendarDate(outcome.expected.date) &&
    isEngineVersion(outcome.expected.engineVersion) &&
    isGitCommit(outcome.expected.buildCommit) &&
    isComputedAtUtc(outcome.expected.computedAt)
      ? {
          date: outcome.expected.date,
          engineVersion: outcome.expected.engineVersion,
          buildCommit: outcome.expected.buildCommit,
          computedAt: outcome.expected.computedAt,
        }
      : null;

  const refreshOutcomeRaw = asNonEmptyString(extra.refreshOutcome);
  const refreshOutcome =
    refreshOutcomeRaw &&
    (SUPPORTED_REFRESH_COMBINATIONS.scheduled.includes(refreshOutcomeRaw) ||
      SUPPORTED_REFRESH_COMBINATIONS.force.includes(refreshOutcomeRaw) ||
      refreshOutcomeRaw === PUBLIC_READ_OUTCOME)
      ? refreshOutcomeRaw
      : refreshOutcomeRaw
        ? 'unrecognized'
        : null;

  const marketstackUsedRaw = extra.marketstackUsed;
  const marketstackUsed =
    marketstackUsedRaw === 'yes' ||
    marketstackUsedRaw === 'no' ||
    marketstackUsedRaw === 'n/a (no fetch)' ||
    marketstackUsedRaw === 'unknown'
      ? marketstackUsedRaw
      : marketstackUsedRaw == null
        ? null
        : 'unknown';

  return {
    ok: outcome.ok,
    classification: outcome.classification,
    reason: redactSecrets(outcome.reason),
    attempts: outcome.attempts,
    elapsedMs: outcome.elapsedMs,
    expectedDate: isIsoCalendarDate(outcome.expectedDate) ? outcome.expectedDate : null,
    observedTodayDate: isIsoCalendarDate(outcome.observedTodayDate)
      ? outcome.observedTodayDate
      : null,
    observedHealthDate: isIsoCalendarDate(outcome.observedHealthDate)
      ? outcome.observedHealthDate
      : null,
    freshnessStatus:
      outcome.freshnessStatus && RECOGNIZED_HEALTH_STATUS.has(outcome.freshnessStatus)
        ? outcome.freshnessStatus
        : null,
    expected,
    refreshOutcome,
    providerRoutingSummary:
      typeof extra.providerRoutingSummary === 'string' &&
      !/SYNTHETIC_SECRET_/i.test(extra.providerRoutingSummary)
        ? redactSecrets(extra.providerRoutingSummary)
        : extra.providerRoutingSummary == null
          ? null
          : 'unavailable',
    marketstackUsed,
  };
}

/**
 * @param {VerificationOutcome} outcome
 * @param {object} [extra]
 */
export function formatVerificationSummary(outcome, extra = {}) {
  const diag = toAllowlistedDiagnostic(outcome, extra);
  const lines = [];
  lines.push('## Publication verification');
  lines.push('');
  lines.push(`- **Final verification outcome**: \`${diag.classification}\``);
  lines.push(`- **Refresh outcome**: \`${diag.refreshOutcome || '—'}\``);
  lines.push(`- **Expected snapshot date**: \`${diag.expectedDate || '—'}\``);
  lines.push(`- **Observed today date**: \`${diag.observedTodayDate || '—'}\``);
  lines.push(`- **Observed health date**: \`${diag.observedHealthDate || '—'}\``);
  lines.push(`- **Verification attempts**: \`${diag.attempts}\``);
  lines.push(`- **Elapsed verification time**: \`${diag.elapsedMs}ms\``);
  lines.push(`- **Freshness status**: \`${diag.freshnessStatus || '—'}\``);
  if (diag.providerRoutingSummary) {
    lines.push(`- **Provider routing**: ${diag.providerRoutingSummary}`);
  }
  if (diag.marketstackUsed != null) {
    lines.push(`- **Marketstack used**: \`${diag.marketstackUsed}\``);
  }
  if (!diag.ok) {
    lines.push(`- **Failure reason**: ${diag.reason}`);
  }
  return lines.join('\n');
}

/**
 * @typedef {object} VerifyDeps
 * @property {(url: string, init?: RequestInit) => Promise<Response>} [fetchImpl]
 * @property {(ms: number) => Promise<void>} [sleep]
 * @property {() => number} [now]
 */

/**
 * Bounded public read-after-write verification with a hard overall deadline.
 * @param {object} options
 * @param {unknown} options.refreshData
 * @param {string} options.todayUrl
 * @param {string} options.healthUrl
 * @param {number} [options.maxMs]
 * @param {number} [options.intervalMs]
 * @param {VerifyDeps} [options.deps]
 * @returns {Promise<VerificationOutcome>}
 */
export async function verifyPublication(options) {
  const fetchImpl = options.deps?.fetchImpl ?? globalThis.fetch;
  const sleep =
    options.deps?.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.deps?.now ?? (() => Date.now());

  const started = now();
  const timing = validateTimingArgs(
    options.maxMs ?? DEFAULT_MAX_MS,
    options.intervalMs ?? DEFAULT_INTERVAL_MS
  );
  if (!timing.ok) {
    return baseFailure({
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: timing.reason,
      attempts: 0,
      started,
      now,
    });
  }

  const { maxMs, intervalMs } = timing;
  const deadline = started + maxMs;

  const extracted = extractExpectedIdentity(options.refreshData);
  if (!extracted.ok) {
    return baseFailure({
      classification: extracted.classification,
      reason: extracted.reason,
      attempts: 0,
      started,
      now,
    });
  }

  const expected = extracted.identity;
  /** @type {string | null} */
  let observedTodayDate = null;
  /** @type {string | null} */
  let observedHealthDate = null;
  /** @type {string | null} */
  let freshnessStatus = null;
  let attempts = 0;
  /** @type {string} */
  let lastReason = 'Verification did not observe expected snapshot';

  while (true) {
    const remainingBeforeAttempt = deadline - now();
    if (remainingBeforeAttempt <= 0) {
      return timeoutFailure({
        attempts,
        started,
        now,
        deadline,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
        lastReason,
      });
    }

    attempts += 1;
    const cb = now();
    const todayUrl = appendCacheBust(options.todayUrl, cb);
    const healthUrl = appendCacheBust(options.healthUrl, cb);

    const todayResult = await readEndpoint(fetchImpl, todayUrl, 'today', deadline, now);
    if (now() > deadline) {
      return timeoutFailure({
        attempts,
        started,
        now,
        deadline,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
        lastReason: todayResult.ok
          ? lastReason
          : todayResult.reason || 'today request exceeded deadline',
      });
    }

    const healthResult = await readEndpoint(fetchImpl, healthUrl, 'health', deadline, now);
    if (now() > deadline) {
      return timeoutFailure({
        attempts,
        started,
        now,
        deadline,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
        lastReason: healthResult.ok
          ? lastReason
          : healthResult.reason || 'health request exceeded deadline',
      });
    }

    // Non-retryable transport failures fail closed immediately.
    if (!todayResult.ok && !todayResult.retryable) {
      return baseFailure({
        classification: todayResult.classification,
        reason: todayResult.reason,
        attempts,
        started,
        now,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
      });
    }
    if (!healthResult.ok && !healthResult.retryable) {
      return baseFailure({
        classification: healthResult.classification,
        reason: healthResult.reason,
        attempts,
        started,
        now,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
      });
    }

    /** @type {{ ok: true, identity: SnapshotIdentity } | { ok: false, reason: string } | null} */
    let todayIdentity = null;
    /** @type {{ ok: true, identity: SnapshotIdentity, freshnessStatus: string | null } | { ok: false, reason: string } | null} */
    let healthIdentity = null;

    if (todayResult.ok) {
      todayIdentity = extractTodayIdentity(todayResult.data);
      if (!todayIdentity.ok) {
        return baseFailure({
          classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
          reason: todayIdentity.reason,
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
        });
      }
      observedTodayDate = todayIdentity.identity.date;
      const todayCmp = compareIdentities(expected, todayIdentity.identity);
      if (todayCmp === 'unexpected_newer_or_conflict') {
        return baseFailure({
          classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
          reason: 'Unexpected public /today snapshot identity versus expected persisted row',
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
        });
      }
    }

    if (healthResult.ok) {
      healthIdentity = extractHealthIdentity(healthResult.data);
      if (!healthIdentity.ok) {
        return baseFailure({
          classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
          reason: healthIdentity.reason,
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
        });
      }
      observedHealthDate = healthIdentity.identity.date;
      freshnessStatus = healthIdentity.freshnessStatus;
      const healthCmp = compareIdentities(expected, healthIdentity.identity);
      if (healthCmp === 'unexpected_newer_or_conflict') {
        return baseFailure({
          classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
          reason: 'Unexpected public /health snapshot identity versus expected persisted row',
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
        });
      }
    }

    if (todayResult.ok && healthResult.ok && todayIdentity?.ok && healthIdentity?.ok) {
      const attemptClass = classifyObservation(
        expected,
        todayIdentity.identity,
        healthIdentity.identity
      );

      if (attemptClass === 'match') {
        const url = new URL('history', options.todayUrl);
        url.searchParams.set('startDate', expected.date);
        url.searchParams.set('endDate', expected.date);
        url.searchParams.set('cb', String(cb));
        const history = checkHistory(
          await readEndpoint(fetchImpl, url.href, 'history', deadline, now),
          expected
        );
        const context = {
          attempts, started, now, expected, observedTodayDate, observedHealthDate, freshnessStatus,
        };
        if (now() > deadline) {
          return timeoutFailure({
            ...context, deadline, lastReason: '/history exceeded verification deadline',
          });
        }
        if (history.ok) {
          return {
            ok: true,
            classification: successClassificationForRefreshOutcome(extracted.refreshOutcome),
            reason: 'Public /today, /health and /history agree with expected persisted snapshot',
            attempts,
            elapsedMs: Math.max(0, now() - started),
            expectedDate: expected.date,
            observedTodayDate,
            observedHealthDate,
            freshnessStatus,
            expected,
          };
        }
        if (!history.retryable) {
          return baseFailure({
            ...context, classification: history.classification, reason: history.reason,
          });
        }
        lastReason = history.reason;
      } else if (attemptClass === 'stale_previous') {
        lastReason = `Observed previous or lagging snapshot (today=${observedTodayDate}, health=${observedHealthDate}); waiting for expected ${expected.date}`;
      } else {
        return baseFailure({
          classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
          reason: 'Unexpected public snapshot identity versus expected persisted row',
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
        });
      }
    } else {
      // One or both endpoints retryable / unavailable: keep retrying within deadline.
      // Any successfully retrieved endpoint was already identity-checked above.
      const parts = [];
      if (!todayResult.ok) parts.push(todayResult.reason);
      if (!healthResult.ok) parts.push(healthResult.reason);
      if (todayIdentity?.ok) {
        parts.push(
          `today=${observedTodayDate} (${compareIdentities(expected, todayIdentity.identity)})`
        );
      }
      if (healthIdentity?.ok) {
        parts.push(
          `health=${observedHealthDate} (${compareIdentities(expected, healthIdentity.identity)})`
        );
      }
      lastReason = parts.join('; ') || 'Transient endpoint availability lag';
    }

    const remaining = deadline - now();
    if (remaining <= 0) {
      return timeoutFailure({
        attempts,
        started,
        now,
        deadline,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
        lastReason,
      });
    }
    if (intervalMs > remaining) {
      return timeoutFailure({
        attempts,
        started,
        now,
        deadline,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
        lastReason: `${lastReason}; retry interval ${intervalMs}ms exceeds remaining ${remaining}ms`,
      });
    }
    await sleep(intervalMs);
  }
}

/**
 * @param {object} args
 * @returns {VerificationOutcome}
 */
function baseFailure(args) {
  return {
    ok: false,
    classification: args.classification,
    reason: args.reason,
    attempts: args.attempts,
    elapsedMs: Math.max(0, args.now() - args.started),
    expectedDate: args.expected?.date ?? null,
    observedTodayDate: args.observedTodayDate ?? null,
    observedHealthDate: args.observedHealthDate ?? null,
    freshnessStatus: args.freshnessStatus ?? null,
    expected: args.expected ?? null,
  };
}

/**
 * @param {object} args
 * @returns {VerificationOutcome}
 */
function timeoutFailure(args) {
  const elapsed = Math.max(0, args.now() - args.started);
  return baseFailure({
    classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
    reason: `Verification timed out after ${elapsed}ms (${args.attempts} attempts): ${args.lastReason}`,
    attempts: args.attempts,
    started: args.started,
    now: args.now,
    expected: args.expected,
    observedTodayDate: args.observedTodayDate,
    observedHealthDate: args.observedHealthDate,
    freshnessStatus: args.freshnessStatus,
  });
}

/**
 * @param {string} url
 * @param {number|string} cb
 */
function appendCacheBust(url, cb) {
  const join = url.includes('?') ? '&' : '?';
  return `${url}${join}cb=${cb}`;
}

/**
 * @param {(url: string, init?: RequestInit) => Promise<Response>} fetchImpl
 * @param {string} url
 * @param {'today'|'health'|'history'} label
 * @param {number} deadline
 * @param {() => number} now
 */
async function readEndpoint(fetchImpl, url, label, deadline, now) {
  const remaining = deadline - now();
  if (remaining <= 0) {
    return {
      ok: false,
      retryable: false,
      classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
      reason: `/${label} skipped: verification deadline reached`,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remaining);

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    const bodyRemaining = deadline - now();
    if (bodyRemaining <= 0) {
      return {
        ok: false,
        retryable: false,
        classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
        reason: `/${label} response body exceeded verification deadline`,
      };
    }

    const text = await readTextWithDeadline(response, bodyRemaining, controller);
    if (now() > deadline) {
      return {
        ok: false,
        retryable: false,
        classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
        reason: `/${label} response completed after verification deadline`,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        retryable: false,
        classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
        reason: `/${label} HTTP ${response.status}`,
      };
    }

    const parsed = parseJsonBody(text);
    if (!parsed.ok) {
      return {
        ok: false,
        retryable: false,
        classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
        reason: `/${label} ${parsed.reason}`,
      };
    }

    return { ok: true, data: parsed.data };
  } catch (err) {
    const aborted =
      (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') ||
      controller.signal.aborted;
    if (aborted || now() > deadline) {
      return {
        ok: false,
        retryable: false,
        classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
        reason: `/${label} aborted at verification deadline`,
      };
    }
    return {
      ok: false,
      retryable: true,
      classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
      reason: `/${label} fetch failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {Response} response
 * @param {number} remainingMs
 * @param {AbortController} controller
 */
async function readTextWithDeadline(response, remainingMs, controller) {
  let timer;
  try {
    return await Promise.race([
      response.text(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new DOMException('Body read deadline exceeded', 'AbortError'));
        }, remainingMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function printUsage() {
  process.stderr.write(
    'Usage: node scripts/ghostregime/verify-publication.mjs --refresh-json <path> --today-url <url> --health-url <url> [--max-ms 120000] [--interval-ms 5000] [--summary-json <path>]\n'
  );
}

/**
 * CLI entry for GitHub Actions.
 * @param {string[]} argv
 * @param {object} [runtime]
 */
export async function main(argv = process.argv.slice(2), runtime = {}) {
  const writeStdout = runtime.stdoutWrite || ((s) => process.stdout.write(s));
  const writeStderr = runtime.stderrWrite || ((s) => process.stderr.write(s));
  const env = runtime.env || process.env;
  const exit = runtime.exit || ((code) => {
    process.exitCode = code;
  });

  /** @type {Record<string, string>} */
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      args[key.slice(2)] = 'true';
      continue;
    }
    args[key.slice(2)] = value;
    i += 1;
  }

  if (!args['refresh-json'] || !args['today-url'] || !args['health-url']) {
    printUsage();
    exit(2);
    return;
  }

  const fs = await import('node:fs');
  let refreshData;
  try {
    refreshData = JSON.parse(fs.readFileSync(args['refresh-json'], 'utf8'));
  } catch (err) {
    writeStderr(
      `Failed to read refresh JSON: ${redactSecrets(err instanceof Error ? err.message : String(err))}\n`
    );
    exit(1);
    return;
  }

  let outcome;
  try {
    outcome = await verifyPublication({
      refreshData,
      todayUrl: args['today-url'],
      healthUrl: args['health-url'],
      maxMs: args['max-ms'] ? Number(args['max-ms']) : DEFAULT_MAX_MS,
      intervalMs: args['interval-ms'] ? Number(args['interval-ms']) : DEFAULT_INTERVAL_MS,
      deps: runtime.deps,
    });
  } catch (err) {
    writeStderr(
      `::error::Verifier exception: ${redactSecrets(err instanceof Error ? err.message : String(err))}\n`
    );
    exit(1);
    return;
  }

  const serveMetadata = isPlainObject(refreshData.serve_metadata)
    ? refreshData.serve_metadata
    : null;
  const refreshOutcome = serveMetadata
    ? asNonEmptyString(serveMetadata.refresh_outcome)
    : null;
  const routing =
    serveMetadata && isPlainObject(serveMetadata.etf_provider_routing)
      ? serveMetadata.etf_provider_routing
      : null;

  let marketstackUsed = null;
  let providerRoutingSummary = null;
  if (refreshOutcome === 'scheduled_served_persisted_no_fetch') {
    marketstackUsed = 'n/a (no fetch)';
    providerRoutingSummary = 'No market fetch this run';
  } else if (routing && typeof routing.marketstack_used === 'boolean') {
    marketstackUsed = routing.marketstack_used ? 'yes' : 'no';
    const yahoo =
      typeof routing.yahoo_etf_fallback_used === 'boolean'
        ? routing.yahoo_etf_fallback_used
          ? 'yes'
          : 'no'
        : 'unknown';
    providerRoutingSummary = `marketstack=${marketstackUsed}; yahoo_etf=${yahoo}`;
  } else if (routing) {
    marketstackUsed = 'unknown';
    providerRoutingSummary = 'unavailable';
  }

  const diagnostic = toAllowlistedDiagnostic(outcome, {
    refreshOutcome,
    providerRoutingSummary,
    marketstackUsed,
  });
  const summary = formatVerificationSummary(outcome, {
    refreshOutcome,
    providerRoutingSummary,
    marketstackUsed,
  });

  if (env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`, 'utf8');
  }

  if (args['summary-json']) {
    fs.writeFileSync(args['summary-json'], `${JSON.stringify(diagnostic, null, 2)}\n`, 'utf8');
  }

  writeStdout(`${JSON.stringify(diagnostic)}\n`);
  if (!outcome.ok) {
    writeStderr(`::error::${diagnostic.reason}\n`);
    exit(1);
    return;
  }
  exit(0);
}

const isDirect =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('verify-publication.mjs') ||
    process.argv[1].endsWith('verify-publication.js'));

if (isDirect) {
  main().catch((err) => {
    process.stderr.write(
      `::error::${redactSecrets(err instanceof Error ? err.message : String(err))}\n`
    );
    process.exitCode = 1;
  });
}
