/**
 * GhostRegime workflow publication verification — deterministic fixtures only.
 * Never calls production refresh or paid providers.
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

type SnapshotIdentity = {
  date: string;
  engineVersion: string | null;
  buildCommit: string | null;
  computedAt: string | null;
};

type VerificationOutcome = {
  ok: boolean;
  classification: string;
  reason: string;
  attempts: number;
  elapsedMs: number;
  expectedDate: string | null;
  observedTodayDate: string | null;
  observedHealthDate: string | null;
  freshnessStatus: string | null;
};

type VerifyModule = {
  OUTCOME: Record<string, string>;
  extractExpectedIdentity: (data: unknown) =>
    | { ok: true; identity: SnapshotIdentity; refreshOutcome: string | null }
    | { ok: false; classification: string; reason: string };
  verifyPublication: (options: {
    refreshData: unknown;
    todayUrl: string;
    healthUrl: string;
    maxMs?: number;
    intervalMs?: number;
    deps?: {
      fetchImpl?: (url: string) => Promise<Response>;
      sleep?: (ms: number) => Promise<void>;
      now?: () => number;
    };
  }) => Promise<VerificationOutcome>;
  redactSecrets: (text: string) => string;
  compareIdentities: (
    expected: SnapshotIdentity,
    observed: SnapshotIdentity
  ) => 'match' | 'stale_previous' | 'unexpected_newer_or_conflict';
};

let OUTCOME: VerifyModule['OUTCOME'];
let extractExpectedIdentity: VerifyModule['extractExpectedIdentity'];
let verifyPublication: VerifyModule['verifyPublication'];
let redactSecrets: VerifyModule['redactSecrets'];
let compareIdentities: VerifyModule['compareIdentities'];

before(async () => {
  const modulePath = join(
    process.cwd(),
    'scripts',
    'ghostregime',
    'verify-publication.mjs'
  );
  const mod = (await import(pathToFileURL(modulePath).href)) as VerifyModule;
  OUTCOME = mod.OUTCOME;
  extractExpectedIdentity = mod.extractExpectedIdentity;
  verifyPublication = mod.verifyPublication;
  redactSecrets = mod.redactSecrets;
  compareIdentities = mod.compareIdentities;
});

function refreshOk(overrides: Record<string, unknown> = {}) {
  return {
    date: '2026-12-01',
    regime: 'DEFLATION',
    stale: false,
    row_engine_version: 'ghostregime-v1.0.4',
    engine_version: 'ghostregime-v1.0.4',
    row_build_commit: 'abc123',
    build_commit: 'abc123',
    row_computed_at_utc: '2026-12-02T15:06:42Z',
    data_source: 'computed',
    serve_metadata: {
      refresh_attempt: 'scheduled',
      refresh_outcome: 'scheduled_recomputed_and_persisted',
      latest_snapshot_date: '2026-12-01',
    },
    ...overrides,
  };
}

function todayOk(overrides: Record<string, unknown> = {}) {
  return {
    date: '2026-12-01',
    stale: false,
    row_engine_version: 'ghostregime-v1.0.4',
    engine_version: 'ghostregime-v1.0.4',
    row_build_commit: 'abc123',
    build_commit: 'abc123',
    row_computed_at_utc: '2026-12-02T15:06:42Z',
    data_source: 'persisted',
    serve_metadata: {
      refresh_attempt: 'read',
      refresh_outcome: 'served_persisted_snapshot',
    },
    ...overrides,
  };
}

function healthOk(overrides: Record<string, unknown> = {}) {
  const latestOverrides =
    overrides.latest && typeof overrides.latest === 'object'
      ? (overrides.latest as Record<string, unknown>)
      : {};
  const { latest: _ignored, ...rest } = overrides;
  return {
    ok: true,
    status: 'OK',
    engine_version: 'ghostregime-v1.0.4',
    build_commit: 'abc123',
    latest: {
      date: '2026-12-01',
      row_engine_version: 'ghostregime-v1.0.4',
      row_build_commit: 'abc123',
      row_computed_at_utc: '2026-12-02T15:06:42Z',
      ...latestOverrides,
    },
    freshness: {
      latest_date: '2026-12-01',
      age_days: 1,
      max_age_days: 4,
      is_fresh: true,
    },
    ...rest,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain' },
  });
}

type ScriptedFetch = {
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  calls: string[];
  authHeaderSeen: boolean;
};

function scriptedFetch(plan: {
  today: Array<Response | (() => Response)>;
  health: Array<Response | (() => Response)>;
}): ScriptedFetch {
  const calls: string[] = [];
  let todayIdx = 0;
  let healthIdx = 0;
  let authHeaderSeen = false;

  const api: ScriptedFetch = {
    calls,
    get authHeaderSeen() {
      return authHeaderSeen;
    },
    fetchImpl: async (url: string, init?: RequestInit) => {
      calls.push(url);
      const headers = init?.headers;
      if (headers) {
        const asRecord =
          headers instanceof Headers
            ? Object.fromEntries(headers.entries())
            : Array.isArray(headers)
              ? Object.fromEntries(headers)
              : (headers as Record<string, string>);
        for (const [k, v] of Object.entries(asRecord)) {
          if (/cron|secret|authorization/i.test(k) || /cron|secret/i.test(String(v))) {
            authHeaderSeen = true;
          }
        }
      }
      if (/ghostregime\/today/.test(url) || /\/today(\?|$)/.test(url)) {
        const item = plan.today[Math.min(todayIdx, plan.today.length - 1)];
        todayIdx += 1;
        return typeof item === 'function' ? item() : item;
      }
      if (/ghostregime\/health/.test(url) || /\/health(\?|$)/.test(url)) {
        const item = plan.health[Math.min(healthIdx, plan.health.length - 1)];
        healthIdx += 1;
        return typeof item === 'function' ? item() : item;
      }
      throw new Error(`Unexpected URL in test fetch: ${url}`);
    },
  };
  return api;
}

function fakeClock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('workflowPublicationVerify', () => {
  it('1. immediate successful convergence', async () => {
    const script = scriptedFetch({
      today: [jsonResponse(todayOk())],
      health: [jsonResponse(healthOk())],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.classification, OUTCOME.RECOMPUTED_PERSISTED_AND_VERIFIED);
    assert.equal(outcome.attempts, 1);
    assert.equal(outcome.expectedDate, '2026-12-01');
    assert.equal(outcome.observedTodayDate, '2026-12-01');
    assert.equal(outcome.observedHealthDate, '2026-12-01');
    assert.equal(outcome.freshnessStatus, 'OK');
  });

  it('2. old row followed by expected new row', async () => {
    const script = scriptedFetch({
      today: [
        jsonResponse(todayOk({ date: '2026-11-06', row_computed_at_utc: '2026-11-09T03:32:00Z' })),
        jsonResponse(todayOk()),
      ],
      health: [
        jsonResponse(
          healthOk({
            latest: { date: '2026-11-06', row_computed_at_utc: '2026-11-09T03:32:00Z' },
            freshness: { latest_date: '2026-11-06', age_days: 6, max_age_days: 4, is_fresh: false },
            status: 'WARN',
          })
        ),
        jsonResponse(healthOk()),
      ],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.attempts, 2);
    assert.equal(outcome.classification, OUTCOME.RECOMPUTED_PERSISTED_AND_VERIFIED);
  });

  it('3. persistent old row until timeout', async () => {
    const script = scriptedFetch({
      today: [() => jsonResponse(todayOk({ date: '2026-11-06' }))],
      health: [
        () =>
          jsonResponse(
            healthOk({
              latest: { date: '2026-11-06' },
              freshness: { latest_date: '2026-11-06', age_days: 26, max_age_days: 4, is_fresh: false },
              status: 'WARN',
            })
          ),
      ],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 12_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.classification, OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED);
    assert.match(outcome.reason, /timed out/i);
    assert.ok(outcome.attempts >= 2);
  });

  it('4. today and health disagree', async () => {
    const script = scriptedFetch({
      today: [jsonResponse(todayOk({ date: '2026-12-01' }))],
      health: [
        jsonResponse(
          healthOk({
            latest: { date: '2026-11-06' },
            freshness: { latest_date: '2026-11-06', age_days: 26, max_age_days: 4, is_fresh: false },
          })
        ),
      ],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.classification, OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED);
    assert.match(outcome.reason, /disagree/i);
    assert.equal(outcome.attempts, 1);
  });

  it('5. matching date but conflicting row identity', async () => {
    const script = scriptedFetch({
      today: [
        jsonResponse(
          todayOk({
            row_build_commit: 'differentcommit',
            build_commit: 'differentcommit',
            row_computed_at_utc: '2026-12-02T10:00:00Z',
          })
        ),
      ],
      health: [
        jsonResponse(
          healthOk({
            latest: {
              row_build_commit: 'differentcommit',
              row_computed_at_utc: '2026-12-02T10:00:00Z',
            },
            build_commit: 'differentcommit',
          })
        ),
      ],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.classification, OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED);
    assert.match(outcome.reason, /Unexpected public snapshot identity/i);
  });

  it('6. malformed JSON', async () => {
    const script = scriptedFetch({
      today: [textResponse('{not-json')],
      health: [jsonResponse(healthOk())],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.classification, OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE);
    assert.match(outcome.reason, /Malformed JSON/i);
  });

  it('7. non-successful HTTP response', async () => {
    const script = scriptedFetch({
      today: [jsonResponse({ error: 'boom' }, 503)],
      health: [jsonResponse(healthOk())],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.classification, OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED);
    assert.match(outcome.reason, /HTTP 503/);
  });

  it('8. legitimate scheduled no-fetch outcome', async () => {
    const refresh = refreshOk({
      data_source: 'persisted',
      serve_metadata: {
        refresh_attempt: 'scheduled',
        refresh_outcome: 'scheduled_served_persisted_no_fetch',
        persisted_snapshot_preserved: true,
        latest_snapshot_date: '2026-12-01',
      },
    });
    const script = scriptedFetch({
      today: [jsonResponse(todayOk())],
      health: [jsonResponse(healthOk())],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refresh,
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.classification, OUTCOME.EXISTING_SNAPSHOT_SERVED_AND_VERIFIED);
  });

  it('9. missing seed or required configuration is classified distinctly', () => {
    // Guard-level classification is owned by the workflow; helper exposes the token.
    assert.equal(OUTCOME.REQUIRED_CONFIGURATION_MISSING, 'required_configuration_missing');
    const missingDate = extractExpectedIdentity({
      stale: false,
      serve_metadata: {
        refresh_attempt: 'scheduled',
        refresh_outcome: 'scheduled_recomputed_and_persisted',
      },
    });
    assert.equal(missingDate.ok, false);
    if (!missingDate.ok) {
      assert.equal(missingDate.classification, OUTCOME.INVALID_OR_UNEXPECTED_RESPONSE);
    }
  });

  it('10. existing stale or failed refresh response', async () => {
    const stale = await verifyPublication({
      refreshData: {
        date: '2026-11-06',
        stale: true,
        stale_reason: 'MISSING_CORE_SERIES',
        serve_metadata: {
          refresh_attempt: 'scheduled',
          refresh_outcome: 'scheduled_refresh_failed_served_previous',
          persisted_snapshot_preserved: true,
        },
      },
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      deps: {
        fetchImpl: async () => {
          throw new Error('fetch should not run for failed refresh');
        },
      },
    });
    assert.equal(stale.ok, false);
    assert.equal(stale.classification, OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE);
    assert.equal(stale.attempts, 0);

    const errored = extractExpectedIdentity({
      error: 'UNAUTHORIZED',
      message: 'missing cron secret',
    });
    assert.equal(errored.ok, false);
    if (!errored.ok) {
      assert.equal(errored.classification, OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE);
    }
  });

  it('11. no second authenticated refresh attempt during verification', async () => {
    const script = scriptedFetch({
      today: [
        jsonResponse(todayOk({ date: '2026-11-06' })),
        jsonResponse(todayOk()),
      ],
      health: [
        jsonResponse(
          healthOk({
            latest: { date: '2026-11-06' },
            freshness: { latest_date: '2026-11-06', age_days: 6, max_age_days: 4, is_fresh: false },
          })
        ),
        jsonResponse(healthOk()),
      ],
    });
    const clock = fakeClock();
    await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.ok(script.calls.length >= 4);
    for (const url of script.calls) {
      assert.doesNotMatch(url, /refresh=|force=|debug=/i);
      assert.doesNotMatch(url, /cron_secret=/i);
    }
    assert.equal(script.authHeaderSeen, false);
  });

  it('12. no secret disclosure in redaction helper', () => {
    const raw =
      'header x-ghostregime-cron: super-secret-value cron_secret=also-secret GHOSTREGIME_CRON_SECRET=env-secret Bearer tok_abc';
    const redacted = redactSecrets(raw);
    assert.doesNotMatch(redacted, /super-secret-value/);
    assert.doesNotMatch(redacted, /also-secret/);
    assert.doesNotMatch(redacted, /env-secret/);
    assert.doesNotMatch(redacted, /tok_abc/);
    assert.match(redacted, /\[REDACTED\]/);
  });

  it('compareIdentities distinguishes older vs conflicting same-date rows', () => {
    const expected: SnapshotIdentity = {
      date: '2026-12-01',
      engineVersion: 'ghostregime-v1.0.4',
      buildCommit: 'abc123',
      computedAt: '2026-12-02T15:06:42Z',
    };
    assert.equal(
      compareIdentities(expected, { ...expected, date: '2026-11-06' }),
      'stale_previous'
    );
    assert.equal(
      compareIdentities(expected, { ...expected, date: '2026-12-02' }),
      'unexpected_newer_or_conflict'
    );
    assert.equal(
      compareIdentities(expected, { ...expected, buildCommit: 'zzz' }),
      'unexpected_newer_or_conflict'
    );
    assert.equal(compareIdentities(expected, { ...expected }), 'match');
  });
});
