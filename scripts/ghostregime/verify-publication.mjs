#!/usr/bin/env node
/**
 * GhostRegime bounded read-after-write publication verification.
 *
 * Pure Node ESM (no package imports). Used by:
 * - `.github/workflows/ghostregime-daily.yml` after a successful refresh
 * - deterministic unit tests via injectable fetch/sleep
 *
 * Does NOT call authenticated refresh endpoints.
 */

/** @typedef {'match' | 'stale_previous' | 'unexpected_newer_or_conflict' | 'endpoint_disagreement' | 'malformed' | 'http_error'} AttemptClass */

/**
 * @typedef {object} SnapshotIdentity
 * @property {string} date
 * @property {string | null} engineVersion
 * @property {string | null} buildCommit
 * @property {string | null} computedAt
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
 * @property {object | null} lastToday
 * @property {object | null} lastHealth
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

const PERSIST_OK_OUTCOMES = new Set([
  'scheduled_recomputed_and_persisted',
  'computed_and_persisted',
  'scheduled_served_persisted_no_fetch',
]);

const RECOMPUTE_OUTCOMES = new Set([
  'scheduled_recomputed_and_persisted',
  'computed_and_persisted',
]);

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
 * Extract expected persisted snapshot identity from a refresh API response.
 * @param {unknown} refreshData
 * @returns {{ ok: true, identity: SnapshotIdentity, refreshOutcome: string | null } | { ok: false, classification: string, reason: string }}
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

  const serveMetadata = isPlainObject(refreshData.serve_metadata)
    ? refreshData.serve_metadata
    : null;
  const refreshOutcome = serveMetadata
    ? asNonEmptyString(serveMetadata.refresh_outcome)
    : null;
  const refreshAttempt = serveMetadata
    ? asNonEmptyString(serveMetadata.refresh_attempt)
    : null;

  if (refreshAttempt === 'force' && refreshOutcome !== 'computed_and_persisted') {
    return {
      ok: false,
      classification: OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE,
      reason: `Force refresh did not persist (refresh_outcome=${refreshOutcome || 'missing'})`,
    };
  }

  if (refreshAttempt === 'scheduled' && refreshOutcome && !PERSIST_OK_OUTCOMES.has(refreshOutcome)) {
    return {
      ok: false,
      classification: OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE,
      reason: `Scheduled refresh unexpected outcome (refresh_outcome=${refreshOutcome})`,
    };
  }

  const date = asNonEmptyString(refreshData.date);
  if (!date) {
    return {
      ok: false,
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: 'Refresh response missing date',
    };
  }

  const engineVersion =
    asNonEmptyString(refreshData.row_engine_version) ||
    asNonEmptyString(refreshData.engine_version);
  const buildCommit =
    asNonEmptyString(refreshData.row_build_commit) ||
    asNonEmptyString(refreshData.build_commit);
  const computedAt = asNonEmptyString(refreshData.row_computed_at_utc);

  return {
    ok: true,
    identity: {
      date,
      engineVersion,
      buildCommit,
      computedAt,
    },
    refreshOutcome,
  };
}

/**
 * Map a successful refresh outcome + verification into a workflow classification.
 * @param {string | null} refreshOutcome
 * @returns {string}
 */
export function successClassificationForRefreshOutcome(refreshOutcome) {
  if (refreshOutcome === 'scheduled_served_persisted_no_fetch') {
    return OUTCOME.EXISTING_SNAPSHOT_SERVED_AND_VERIFIED;
  }
  if (refreshOutcome && RECOMPUTE_OUTCOMES.has(refreshOutcome)) {
    return OUTCOME.RECOMPUTED_PERSISTED_AND_VERIFIED;
  }
  // Force / other persist-success paths that still verified publicly.
  return OUTCOME.RECOMPUTED_PERSISTED_AND_VERIFIED;
}

/**
 * @param {unknown} todayData
 * @returns {{ ok: true, identity: SnapshotIdentity } | { ok: false, reason: string }}
 */
export function extractTodayIdentity(todayData) {
  if (!isPlainObject(todayData)) {
    return { ok: false, reason: '/today response is not a JSON object' };
  }
  if ('error' in todayData) {
    return { ok: false, reason: `/today error: ${String(todayData.error)}` };
  }
  const date = asNonEmptyString(todayData.date);
  if (!date) {
    return { ok: false, reason: '/today missing date' };
  }
  return {
    ok: true,
    identity: {
      date,
      engineVersion:
        asNonEmptyString(todayData.row_engine_version) ||
        asNonEmptyString(todayData.engine_version),
      buildCommit:
        asNonEmptyString(todayData.row_build_commit) ||
        asNonEmptyString(todayData.build_commit),
      computedAt: asNonEmptyString(todayData.row_computed_at_utc),
    },
  };
}

/**
 * @param {unknown} healthData
 * @returns {{ ok: true, identity: SnapshotIdentity, freshnessStatus: string | null } | { ok: false, reason: string }}
 */
export function extractHealthIdentity(healthData) {
  if (!isPlainObject(healthData)) {
    return { ok: false, reason: '/health response is not a JSON object' };
  }
  if (healthData.ok === false || healthData.status === 'NOT_READY') {
    return {
      ok: false,
      reason: `/health not ready (${String(healthData.status || 'unknown')})`,
    };
  }

  const latest = isPlainObject(healthData.latest) ? healthData.latest : null;
  const freshness = isPlainObject(healthData.freshness) ? healthData.freshness : null;
  const date =
    (latest && asNonEmptyString(latest.date)) ||
    (freshness && asNonEmptyString(freshness.latest_date));
  if (!date) {
    return { ok: false, reason: '/health missing latest date' };
  }

  return {
    ok: true,
    identity: {
      date,
      engineVersion:
        (latest && asNonEmptyString(latest.row_engine_version)) ||
        asNonEmptyString(healthData.engine_version),
      buildCommit:
        (latest && asNonEmptyString(latest.row_build_commit)) ||
        asNonEmptyString(healthData.build_commit),
      computedAt: latest ? asNonEmptyString(latest.row_computed_at_utc) : null,
    },
    freshnessStatus: asNonEmptyString(healthData.status),
  };
}

/**
 * Compare observed identity to expected.
 * - exact match on date
 * - when expected provides provenance fields, observed must match those too
 * - older date => stale_previous (retry)
 * - newer date or same-date provenance conflict => unexpected
 *
 * @param {SnapshotIdentity} expected
 * @param {SnapshotIdentity} observed
 * @returns {'match' | 'stale_previous' | 'unexpected_newer_or_conflict'}
 */
export function compareIdentities(expected, observed) {
  if (observed.date < expected.date) {
    return 'stale_previous';
  }
  if (observed.date > expected.date) {
    return 'unexpected_newer_or_conflict';
  }

  // Same date — check available provenance.
  if (expected.engineVersion && observed.engineVersion && expected.engineVersion !== observed.engineVersion) {
    return 'unexpected_newer_or_conflict';
  }
  if (expected.buildCommit && observed.buildCommit && expected.buildCommit !== observed.buildCommit) {
    return 'unexpected_newer_or_conflict';
  }
  if (expected.computedAt && observed.computedAt && expected.computedAt !== observed.computedAt) {
    return 'unexpected_newer_or_conflict';
  }

  return 'match';
}

/**
 * @param {SnapshotIdentity} a
 * @param {SnapshotIdentity} b
 */
function identitiesAgree(a, b) {
  if (a.date !== b.date) return false;
  if (a.engineVersion && b.engineVersion && a.engineVersion !== b.engineVersion) return false;
  if (a.buildCommit && b.buildCommit && a.buildCommit !== b.buildCommit) return false;
  if (a.computedAt && b.computedAt && a.computedAt !== b.computedAt) return false;
  return true;
}

/**
 * Classify one paired observation of /today and /health.
 * @param {SnapshotIdentity} expected
 * @param {SnapshotIdentity} todayIdentity
 * @param {SnapshotIdentity} healthIdentity
 * @returns {AttemptClass}
 */
export function classifyObservation(expected, todayIdentity, healthIdentity) {
  if (!identitiesAgree(todayIdentity, healthIdentity)) {
    return 'endpoint_disagreement';
  }

  const todayCmp = compareIdentities(expected, todayIdentity);
  const healthCmp = compareIdentities(expected, healthIdentity);

  if (todayCmp === 'match' && healthCmp === 'match') {
    return 'match';
  }
  if (todayCmp === 'stale_previous' || healthCmp === 'stale_previous') {
    // Prefer retry only when neither side is an unexpected newer/conflict.
    if (todayCmp === 'unexpected_newer_or_conflict' || healthCmp === 'unexpected_newer_or_conflict') {
      return 'unexpected_newer_or_conflict';
    }
    return 'stale_previous';
  }
  return 'unexpected_newer_or_conflict';
}

/**
 * @param {string} body
 * @returns {{ ok: true, data: unknown } | { ok: false, reason: string }}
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
 * @typedef {object} VerifyDeps
 * @property {(url: string, init?: RequestInit) => Promise<Response>} [fetchImpl]
 * @property {(ms: number) => Promise<void>} [sleep]
 * @property {() => number} [now]
 */

/**
 * Bounded public read-after-write verification.
 * Never issues an authenticated refresh.
 *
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
  const maxMs = options.maxMs ?? DEFAULT_MAX_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const fetchImpl = options.deps?.fetchImpl ?? globalThis.fetch;
  const sleep =
    options.deps?.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = options.deps?.now ?? Date.now;

  const started = now();
  const extracted = extractExpectedIdentity(options.refreshData);
  if (!extracted.ok) {
    return {
      ok: false,
      classification: extracted.classification,
      reason: extracted.reason,
      attempts: 0,
      elapsedMs: Math.max(0, now() - started),
      expectedDate: null,
      observedTodayDate: null,
      observedHealthDate: null,
      freshnessStatus: null,
      expected: null,
      lastToday: null,
      lastHealth: null,
    };
  }

  const expected = extracted.identity;
  /** @type {unknown} */
  let lastToday = null;
  /** @type {unknown} */
  let lastHealth = null;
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
    attempts += 1;
    const cb = now();
    const todayUrl = appendCacheBust(options.todayUrl, cb);
    const healthUrl = appendCacheBust(options.healthUrl, cb);

    const todayResult = await readEndpoint(fetchImpl, todayUrl, 'today');
    const healthResult = await readEndpoint(fetchImpl, healthUrl, 'health');

    if (!todayResult.ok) {
      lastReason = todayResult.reason;
      if (todayResult.fatal) {
        return finalizeFailure({
          classification: todayResult.classification,
          reason: todayResult.reason,
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
          lastToday,
          lastHealth,
        });
      }
    } else {
      lastToday = todayResult.data;
      const todayIdentity = extractTodayIdentity(todayResult.data);
      if (!todayIdentity.ok) {
        return finalizeFailure({
          classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
          reason: todayIdentity.reason,
          attempts,
          started,
          now,
          expected,
          observedTodayDate,
          observedHealthDate,
          freshnessStatus,
          lastToday,
          lastHealth,
        });
      }
      observedTodayDate = todayIdentity.identity.date;

      if (!healthResult.ok) {
        lastReason = healthResult.reason;
        if (healthResult.fatal) {
          return finalizeFailure({
            classification: healthResult.classification,
            reason: healthResult.reason,
            attempts,
            started,
            now,
            expected,
            observedTodayDate,
            observedHealthDate,
            freshnessStatus,
            lastToday,
            lastHealth,
          });
        }
      } else {
        lastHealth = healthResult.data;
        const healthIdentity = extractHealthIdentity(healthResult.data);
        if (!healthIdentity.ok) {
          return finalizeFailure({
            classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
            reason: healthIdentity.reason,
            attempts,
            started,
            now,
            expected,
            observedTodayDate,
            observedHealthDate,
            freshnessStatus,
            lastToday,
            lastHealth,
          });
        }
        observedHealthDate = healthIdentity.identity.date;
        freshnessStatus = healthIdentity.freshnessStatus;

        const attemptClass = classifyObservation(
          expected,
          todayIdentity.identity,
          healthIdentity.identity
        );

        if (attemptClass === 'match') {
          return {
            ok: true,
            classification: successClassificationForRefreshOutcome(extracted.refreshOutcome),
            reason: 'Public /today and /health agree with expected persisted snapshot',
            attempts,
            elapsedMs: Math.max(0, now() - started),
            expectedDate: expected.date,
            observedTodayDate,
            observedHealthDate,
            freshnessStatus,
            expected,
            lastToday,
            lastHealth,
          };
        }

        if (attemptClass === 'stale_previous') {
          lastReason = `Observed previous snapshot (today=${observedTodayDate}, health=${observedHealthDate}); waiting for expected ${expected.date}`;
        } else if (attemptClass === 'endpoint_disagreement') {
          // Hard failure — do not treat as success; do not keep retrying forever.
          return finalizeFailure({
            classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
            reason: `Public endpoints disagree (today=${observedTodayDate}, health=${observedHealthDate})`,
            attempts,
            started,
            now,
            expected,
            observedTodayDate,
            observedHealthDate,
            freshnessStatus,
            lastToday,
            lastHealth,
          });
        } else {
          return finalizeFailure({
            classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
            reason: `Unexpected public snapshot identity (today=${formatIdentity(todayIdentity.identity)}; health=${formatIdentity(healthIdentity.identity)}; expected=${formatIdentity(expected)})`,
            attempts,
            started,
            now,
            expected,
            observedTodayDate,
            observedHealthDate,
            freshnessStatus,
            lastToday,
            lastHealth,
          });
        }
      }
    }

    const elapsed = now() - started;
    if (elapsed + intervalMs > maxMs) {
      return finalizeFailure({
        classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
        reason: `Verification timed out after ${elapsed}ms (${attempts} attempts): ${lastReason}`,
        attempts,
        started,
        now,
        expected,
        observedTodayDate,
        observedHealthDate,
        freshnessStatus,
        lastToday,
        lastHealth,
      });
    }
    await sleep(intervalMs);
  }
}

/**
 * @param {object} args
 * @returns {VerificationOutcome}
 */
function finalizeFailure(args) {
  return {
    ok: false,
    classification: args.classification,
    reason: args.reason,
    attempts: args.attempts,
    elapsedMs: Math.max(0, args.now() - args.started),
    expectedDate: args.expected?.date ?? null,
    observedTodayDate: args.observedTodayDate,
    observedHealthDate: args.observedHealthDate,
    freshnessStatus: args.freshnessStatus,
    expected: args.expected,
    lastToday: args.lastToday,
    lastHealth: args.lastHealth,
  };
}

/**
 * @param {SnapshotIdentity} identity
 */
function formatIdentity(identity) {
  return `date=${identity.date}; engine=${identity.engineVersion || '—'}; commit=${identity.buildCommit || '—'}; computedAt=${identity.computedAt || '—'}`;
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
 * @param {'today'|'health'} label
 */
async function readEndpoint(fetchImpl, url, label) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    return {
      ok: false,
      fatal: false,
      classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
      reason: `/${label} fetch failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const text = await response.text();
  if (!response.ok) {
    return {
      ok: false,
      // Non-2xx is a hard failure for publication verification.
      fatal: true,
      classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
      reason: `/${label} HTTP ${response.status}`,
    };
  }

  const parsed = parseJsonBody(text);
  if (!parsed.ok) {
    return {
      ok: false,
      fatal: true,
      classification: OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE,
      reason: `/${label} ${parsed.reason}`,
    };
  }

  return { ok: true, data: parsed.data };
}

/**
 * Redact anything that looks like a secret from free-form text before logging.
 * @param {string} text
 */
export function redactSecrets(text) {
  return String(text)
    .replace(/x-ghostregime-cron\s*[:=]\s*\S+/gi, 'x-ghostregime-cron: [REDACTED]')
    .replace(/cron_secret=[^&\s]+/gi, 'cron_secret=[REDACTED]')
    .replace(/GHOSTREGIME_CRON_SECRET\s*[:=]\s*\S+/gi, 'GHOSTREGIME_CRON_SECRET=[REDACTED]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
}

/**
 * Build Markdown lines for GitHub Actions step summary.
 * @param {VerificationOutcome} outcome
 * @param {object} [extra]
 * @param {string | null} [extra.refreshOutcome]
 * @param {string | null} [extra.providerRoutingSummary]
 * @param {string | null} [extra.marketstackUsed]
 */
export function formatVerificationSummary(outcome, extra = {}) {
  const lines = [];
  lines.push('## Publication verification');
  lines.push('');
  lines.push(`- **Final verification outcome**: \`${outcome.classification}\``);
  lines.push(`- **Refresh outcome**: \`${extra.refreshOutcome || '—'}\``);
  lines.push(`- **Expected snapshot date**: \`${outcome.expectedDate || '—'}\``);
  lines.push(`- **Observed today date**: \`${outcome.observedTodayDate || '—'}\``);
  lines.push(`- **Observed health date**: \`${outcome.observedHealthDate || '—'}\``);
  lines.push(`- **Verification attempts**: \`${outcome.attempts}\``);
  lines.push(`- **Elapsed verification time**: \`${outcome.elapsedMs}ms\``);
  lines.push(`- **Freshness status**: \`${outcome.freshnessStatus || '—'}\``);
  if (extra.providerRoutingSummary) {
    lines.push(`- **Provider routing**: ${extra.providerRoutingSummary}`);
  }
  if (extra.marketstackUsed != null) {
    lines.push(`- **Marketstack used**: \`${extra.marketstackUsed}\``);
  }
  if (!outcome.ok) {
    lines.push(`- **Failure reason**: ${redactSecrets(outcome.reason)}`);
  }
  return lines.join('\n');
}

function printUsage() {
  process.stderr.write(
    'Usage: node scripts/ghostregime/verify-publication.mjs --refresh-json <path> --today-url <url> --health-url <url> [--max-ms 120000] [--interval-ms 5000] [--summary-json <path>]\n'
  );
}

/**
 * CLI entry for GitHub Actions.
 * @param {string[]} argv
 */
export async function main(argv = process.argv.slice(2)) {
  /** @type {Record<string, string>} */
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) {
      args[key.slice(2)] = 'true';
      continue;
    }
    args[key.slice(2)] = value;
    i += 1;
  }

  if (!args['refresh-json'] || !args['today-url'] || !args['health-url']) {
    printUsage();
    process.exit(2);
  }

  const fs = await import('node:fs');
  let refreshData;
  try {
    refreshData = JSON.parse(fs.readFileSync(args['refresh-json'], 'utf8'));
  } catch (err) {
    process.stderr.write(
      `Failed to read refresh JSON: ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exit(1);
  }

  const outcome = await verifyPublication({
    refreshData,
    todayUrl: args['today-url'],
    healthUrl: args['health-url'],
    maxMs: args['max-ms'] ? Number(args['max-ms']) : DEFAULT_MAX_MS,
    intervalMs: args['interval-ms'] ? Number(args['interval-ms']) : DEFAULT_INTERVAL_MS,
  });

  const serveMetadata = isPlainObject(refreshData.serve_metadata)
    ? refreshData.serve_metadata
    : null;
  const refreshOutcome = serveMetadata
    ? asNonEmptyString(serveMetadata.refresh_outcome)
    : null;
  const routing = serveMetadata && isPlainObject(serveMetadata.etf_provider_routing)
    ? serveMetadata.etf_provider_routing
    : null;
  const marketstackUsed =
    routing && typeof routing.marketstack_used === 'boolean'
      ? routing.marketstack_used
        ? 'yes'
        : 'no'
      : refreshOutcome === 'scheduled_served_persisted_no_fetch'
        ? 'n/a (no fetch)'
        : null;
  const providerRoutingSummary = routing
    ? `marketstack=${routing.marketstack_used ? 'yes' : 'no'}; yahoo_etf=${routing.yahoo_etf_fallback_used ? 'yes' : 'no'}`
    : refreshOutcome === 'scheduled_served_persisted_no_fetch'
      ? 'No market fetch this run'
      : null;

  const summary = formatVerificationSummary(outcome, {
    refreshOutcome,
    providerRoutingSummary,
    marketstackUsed,
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, 'utf8');
  }

  if (args['summary-json']) {
    fs.writeFileSync(args['summary-json'], `${JSON.stringify(outcome, null, 2)}\n`, 'utf8');
  }

  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  if (!outcome.ok) {
    process.stderr.write(`::error::${redactSecrets(outcome.reason)}\n`);
    process.exit(1);
  }
}

const isDirect =
  process.argv[1] &&
  (process.argv[1].endsWith('verify-publication.mjs') ||
    process.argv[1].endsWith('verify-publication.js'));

if (isDirect) {
  main().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.stack || err.message : String(err)}\n`);
    process.exit(1);
  });
}
