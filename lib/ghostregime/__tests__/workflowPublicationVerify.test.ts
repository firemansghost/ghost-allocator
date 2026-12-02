/**
 * GhostRegime workflow publication verification — deterministic fixtures only.
 * Never calls production refresh or paid providers.
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

type SnapshotIdentity = {
  date: string;
  engineVersion: string;
  buildCommit: string;
  computedAt: string;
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
  expected: SnapshotIdentity | null;
};

type VerifyModule = {
  OUTCOME: Record<string, string>;
  extractExpectedIdentity: (data: unknown) =>
    | { ok: true; identity: SnapshotIdentity; refreshOutcome: string; refreshAttempt: string }
    | { ok: false; classification: string; reason: string };
  extractTodayIdentity: (data: unknown) =>
    | { ok: true; identity: SnapshotIdentity; servingBuildCommit: string | null }
    | { ok: false; reason: string };
  extractHealthIdentity: (data: unknown) =>
    | {
        ok: true;
        identity: SnapshotIdentity;
        freshnessStatus: string;
        servingBuildCommit: string | null;
      }
    | { ok: false; reason: string };
  verifyPublication: (options: {
    refreshData: unknown;
    todayUrl: string;
    healthUrl: string;
    maxMs?: number;
    intervalMs?: number;
    deps?: {
      fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
      sleep?: (ms: number) => Promise<void>;
      now?: () => number;
    };
  }) => Promise<VerificationOutcome>;
  classifyObservation: (
    expected: SnapshotIdentity,
    today: SnapshotIdentity,
    health: SnapshotIdentity
  ) => 'match' | 'stale_previous' | 'unexpected_newer_or_conflict';
  compareIdentities: (
    expected: SnapshotIdentity,
    observed: SnapshotIdentity
  ) => 'match' | 'stale_previous' | 'unexpected_newer_or_conflict';
  redactSecrets: (text: string) => string;
  toAllowlistedDiagnostic: (outcome: VerificationOutcome, extra?: Record<string, unknown>) => Record<string, unknown>;
  validateTimingArgs: (
    maxMs: unknown,
    intervalMs: unknown
  ) => { ok: true; maxMs: number; intervalMs: number } | { ok: false; reason: string };
  successClassificationForRefreshOutcome: (outcome: string) => string;
  main: (
    argv?: string[],
    runtime?: {
      stdoutWrite?: (s: string) => void;
      stderrWrite?: (s: string) => void;
      env?: NodeJS.ProcessEnv;
      exit?: (code: number) => void;
      deps?: {
        fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
        sleep?: (ms: number) => Promise<void>;
        now?: () => number;
      };
    }
  ) => Promise<void>;
};

type GuardModule = {
  checkWorkflowConfig: (options?: {
    seedPath?: string;
    cronSecret?: string | null;
    exists?: (path: string) => boolean;
    stat?: (path: string) => { size: number };
  }) =>
    | { ok: true; classification: string }
    | { ok: false; classification: string; reasons: string[]; reason: string };
  main: (argv?: string[], env?: NodeJS.ProcessEnv) => unknown;
};

let OUTCOME: VerifyModule['OUTCOME'];
let extractExpectedIdentity: VerifyModule['extractExpectedIdentity'];
let extractTodayIdentity: VerifyModule['extractTodayIdentity'];
let extractHealthIdentity: VerifyModule['extractHealthIdentity'];
let verifyPublication: VerifyModule['verifyPublication'];
let classifyObservation: VerifyModule['classifyObservation'];
let compareIdentities: VerifyModule['compareIdentities'];
let redactSecrets: VerifyModule['redactSecrets'];
let toAllowlistedDiagnostic: VerifyModule['toAllowlistedDiagnostic'];
let validateTimingArgs: VerifyModule['validateTimingArgs'];
let successClassificationForRefreshOutcome: VerifyModule['successClassificationForRefreshOutcome'];
let verifyMain: VerifyModule['main'];
let checkWorkflowConfig: GuardModule['checkWorkflowConfig'];

before(async () => {
  const verifyPath = join(process.cwd(), 'scripts', 'ghostregime', 'verify-publication.mjs');
  const guardPath = join(process.cwd(), 'scripts', 'ghostregime', 'check-workflow-config.mjs');
  const mod = (await import(pathToFileURL(verifyPath).href)) as VerifyModule;
  const guard = (await import(pathToFileURL(guardPath).href)) as GuardModule;
  OUTCOME = mod.OUTCOME;
  extractExpectedIdentity = mod.extractExpectedIdentity;
  extractTodayIdentity = mod.extractTodayIdentity;
  extractHealthIdentity = mod.extractHealthIdentity;
  verifyPublication = mod.verifyPublication;
  classifyObservation = mod.classifyObservation;
  compareIdentities = mod.compareIdentities;
  redactSecrets = mod.redactSecrets;
  toAllowlistedDiagnostic = mod.toAllowlistedDiagnostic;
  validateTimingArgs = mod.validateTimingArgs;
  successClassificationForRefreshOutcome = mod.successClassificationForRefreshOutcome;
  verifyMain = mod.main;
  checkWorkflowConfig = guard.checkWorkflowConfig;
});

function refreshOk(overrides: Record<string, unknown> = {}) {
  const serveOverrides =
    overrides.serve_metadata && typeof overrides.serve_metadata === 'object'
      ? (overrides.serve_metadata as Record<string, unknown>)
      : {};
  const { serve_metadata: _ignored, ...rest } = overrides;
  return {
    date: '2026-12-01',
    regime: 'DEFLATION',
    stale: false,
    row_engine_version: 'ghostregime-v1.0.4',
    engine_version: 'ghostregime-v1.0.4',
    row_build_commit: 'abc123persist',
    build_commit: 'serving999',
    row_computed_at_utc: '2026-12-02T15:06:42Z',
    data_source: 'computed',
    serve_metadata: {
      refresh_attempt: 'scheduled',
      refresh_outcome: 'scheduled_recomputed_and_persisted',
      latest_snapshot_date: '2026-12-01',
      ...serveOverrides,
    },
    ...rest,
  };
}

function todayOk(overrides: Record<string, unknown> = {}) {
  return {
    date: '2026-12-01',
    stale: false,
    row_engine_version: 'ghostregime-v1.0.4',
    engine_version: 'ghostregime-v1.0.4',
    row_build_commit: 'abc123persist',
    build_commit: 'serving999',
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
  const freshnessOverrides =
    overrides.freshness && typeof overrides.freshness === 'object'
      ? (overrides.freshness as Record<string, unknown>)
      : {};
  const { latest: _l, freshness: _f, ...rest } = overrides;
  const latestDate =
    typeof latestOverrides.date === 'string' ? latestOverrides.date : '2026-12-01';
  return {
    ok: true,
    status: 'OK',
    engine_version: 'ghostregime-v1.0.4',
    build_commit: 'serving999',
    latest: {
      date: latestDate,
      stale: false,
      row_engine_version: 'ghostregime-v1.0.4',
      row_build_commit: 'abc123persist',
      row_computed_at_utc: '2026-12-02T15:06:42Z',
      ...latestOverrides,
    },
    freshness: {
      latest_date: latestDate,
      age_days: 1,
      max_age_days: 4,
      is_fresh: true,
      ...freshnessOverrides,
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
      if (init?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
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

const expectedIdentity: SnapshotIdentity = {
  date: '2026-12-01',
  engineVersion: 'ghostregime-v1.0.4',
  buildCommit: 'abc123persist',
  computedAt: '2026-12-02T15:06:42Z',
};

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
  });

  it('2. old row followed by expected new row', async () => {
    const oldToday = todayOk({
      date: '2026-11-06',
      row_computed_at_utc: '2026-11-09T03:32:00Z',
      row_build_commit: 'oldpersist',
    });
    const oldHealth = healthOk({
      status: 'WARN',
      latest: {
        date: '2026-11-06',
        row_computed_at_utc: '2026-11-09T03:32:00Z',
        row_build_commit: 'oldpersist',
      },
      freshness: { latest_date: '2026-11-06', age_days: 26, max_age_days: 4, is_fresh: false },
    });
    const script = scriptedFetch({
      today: [jsonResponse(oldToday), jsonResponse(todayOk())],
      health: [jsonResponse(oldHealth), jsonResponse(healthOk())],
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
  });

  it('3. persistent old row until timeout', async () => {
    const script = scriptedFetch({
      today: [
        () =>
          jsonResponse(
            todayOk({
              date: '2026-11-06',
              row_build_commit: 'oldpersist',
              row_computed_at_utc: '2026-11-09T03:32:00Z',
            })
          ),
      ],
      health: [
        () =>
          jsonResponse(
            healthOk({
              status: 'WARN',
              latest: {
                date: '2026-11-06',
                row_build_commit: 'oldpersist',
                row_computed_at_utc: '2026-11-09T03:32:00Z',
              },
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
      maxMs: 12_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.equal(outcome.classification, OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED);
    assert.match(outcome.reason, /timed out/i);
  });

  it('4. today expected / health older retries then converges', async () => {
    assert.equal(
      classifyObservation(
        expectedIdentity,
        expectedIdentity,
        {
          date: '2026-11-06',
          engineVersion: 'ghostregime-v1.0.4',
          buildCommit: 'oldpersist',
          computedAt: '2026-11-09T03:32:00Z',
        }
      ),
      'stale_previous'
    );

    const script = scriptedFetch({
      today: [jsonResponse(todayOk()), jsonResponse(todayOk())],
      health: [
        jsonResponse(
          healthOk({
            status: 'WARN',
            latest: {
              date: '2026-11-06',
              row_build_commit: 'oldpersist',
              row_computed_at_utc: '2026-11-09T03:32:00Z',
            },
            freshness: { latest_date: '2026-11-06', age_days: 26, max_age_days: 4, is_fresh: false },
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
  });

  it('5. matching date but conflicting row identity fails immediately', async () => {
    const script = scriptedFetch({
      today: [
        jsonResponse(
          todayOk({
            row_build_commit: 'differentcommit',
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
    assert.equal(outcome.attempts, 1);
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
    assert.match(outcome.reason, /HTTP 503/);
  });

  it('8. legitimate scheduled no-fetch outcome', async () => {
    const refresh = refreshOk({
      data_source: 'persisted',
      serve_metadata: {
        refresh_attempt: 'scheduled',
        refresh_outcome: 'scheduled_served_persisted_no_fetch',
        persisted_snapshot_preserved: true,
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

  it('9. unsupported / missing refresh outcomes fail closed', () => {
    const missing = extractExpectedIdentity({
      date: '2026-12-01',
      stale: false,
      row_engine_version: 'ghostregime-v1.0.4',
      row_build_commit: 'abc',
      row_computed_at_utc: '2026-12-02T15:06:42Z',
      serve_metadata: { refresh_attempt: 'scheduled' },
    });
    assert.equal(missing.ok, false);

    const unsupported = extractExpectedIdentity(
      refreshOk({
        serve_metadata: {
          refresh_attempt: 'scheduled',
          refresh_outcome: 'scheduled_refresh_failed_served_previous',
        },
      })
    );
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) {
      assert.equal(unsupported.classification, OUTCOME.REFRESH_OR_PERSISTENCE_FAILURE);
    }

    assert.throws(() => successClassificationForRefreshOutcome('totally_unknown'));
  });

  it('10. stale or unpersisted refresh response', async () => {
    const stale = await verifyPublication({
      refreshData: {
        date: '2026-11-06',
        stale: true,
        stale_reason: 'MISSING_CORE_SERIES',
        serve_metadata: {
          refresh_attempt: 'scheduled',
          refresh_outcome: 'scheduled_refresh_failed_served_previous',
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

    const unpersisted = extractExpectedIdentity(
      refreshOk({
        data_source: 'computed_forced_unpersisted',
        serve_metadata: {
          refresh_attempt: 'force',
          refresh_outcome: 'computed_and_persisted',
        },
      })
    );
    // data_source unpersisted wins even if outcome metadata is inconsistent
    assert.equal(unpersisted.ok, false);
  });

  it('11. no second authenticated refresh attempt during verification', async () => {
    const script = scriptedFetch({
      today: [
        jsonResponse(
          todayOk({
            date: '2026-11-06',
            row_build_commit: 'oldpersist',
            row_computed_at_utc: '2026-11-09T03:32:00Z',
          })
        ),
        jsonResponse(todayOk()),
      ],
      health: [
        jsonResponse(
          healthOk({
            status: 'WARN',
            latest: {
              date: '2026-11-06',
              row_build_commit: 'oldpersist',
              row_computed_at_utc: '2026-11-09T03:32:00Z',
            },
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
    for (const url of script.calls) {
      assert.doesNotMatch(url, /refresh=|force=|debug=/i);
      assert.doesNotMatch(url, /cron_secret=/i);
    }
    assert.equal(script.authHeaderSeen, false);
  });

  it('12. allowlisted diagnostics redact synthetic secrets and omit raw bodies', () => {
    const raw =
      'header x-ghostregime-cron: SYNTHETIC_SECRET_CRON cron_secret=SYNTHETIC_SECRET_QUERY Bearer SYNTHETIC_SECRET_TOK';
    const redacted = redactSecrets(raw);
    assert.doesNotMatch(redacted, /SYNTHETIC_SECRET_/);
    const diag = toAllowlistedDiagnostic({
      ok: false,
      classification: OUTCOME.PERSIST_CLAIMED_VERIFICATION_FAILED,
      reason: raw,
      attempts: 1,
      elapsedMs: 10,
      expectedDate: '2026-12-01',
      observedTodayDate: '2026-11-06',
      observedHealthDate: '2026-11-06',
      freshnessStatus: 'WARN',
      expected: expectedIdentity,
    });
    assert.equal(Object.prototype.hasOwnProperty.call(diag, 'lastToday'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(diag, 'lastHealth'), false);
    assert.doesNotMatch(String(diag.reason), /SYNTHETIC_SECRET_/);
  });

  it('strict persisted-row identity ignores serving build_commit fallback', () => {
    const today = extractTodayIdentity(
      todayOk({
        row_build_commit: 'persistAAA',
        build_commit: 'servingBBB',
      })
    );
    assert.equal(today.ok, true);
    if (today.ok) {
      assert.equal(today.identity.buildCommit, 'persistAAA');
      assert.equal(today.servingBuildCommit, 'servingBBB');
    }

    const missingRowCommit = extractTodayIdentity(
      todayOk({
        row_build_commit: '',
        build_commit: 'servingBBB',
      })
    );
    assert.equal(missingRowCommit.ok, false);

    const health = extractHealthIdentity(
      healthOk({
        build_commit: 'servingNEWER',
        latest: { row_build_commit: 'persistAAA' },
      })
    );
    assert.equal(health.ok, true);
    if (health.ok) {
      assert.equal(health.identity.buildCommit, 'persistAAA');
      assert.equal(health.servingBuildCommit, 'servingNEWER');
    }

    assert.equal(
      compareIdentities(expectedIdentity, {
        ...expectedIdentity,
        buildCommit: 'zzz',
      }),
      'unexpected_newer_or_conflict'
    );
  });

  it('valid persisted row served by newer runtime still matches row identity', async () => {
    const script = scriptedFetch({
      today: [jsonResponse(todayOk({ build_commit: 'brand-new-serving' }))],
      health: [jsonResponse(healthOk({ build_commit: 'brand-new-serving' }))],
    });
    const clock = fakeClock();
    const outcome = await verifyPublication({
      refreshData: refreshOk({ build_commit: 'brand-new-serving' }),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 120_000,
      intervalMs: 5_000,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, true);
  });

  it('health freshness/date inconsistency fails closed', () => {
    const bad = extractHealthIdentity(
      healthOk({
        latest: { date: '2026-12-01' },
        freshness: { latest_date: '2026-11-06', age_days: 1, max_age_days: 4, is_fresh: true },
      })
    );
    assert.equal(bad.ok, false);
  });

  it('deadline: hanging HTTP request aborts without waiting 120s', async () => {
    const clock = fakeClock();
    const fetchImpl = async (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error('expected abort signal'));
          return;
        }
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
        // Advance fake clock when abort timer would fire by tying sleep/now externally.
      });

    // Drive abort via real short timeout by using real Date.now for this case.
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 30,
      intervalMs: 10,
      deps: {
        fetchImpl,
        sleep: async () => undefined,
        now: () => Date.now(),
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /timed out|aborted|deadline/i);
    assert.ok(outcome.elapsedMs < 5_000);
  });

  it('deadline: hanging response body aborts', async () => {
    const fetchImpl = async () =>
      ({
        ok: true,
        status: 200,
        text: () =>
          new Promise<string>(() => {
            /* never resolves */
          }),
      }) as Response;

    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 40,
      intervalMs: 10,
      deps: {
        fetchImpl,
        sleep: async () => undefined,
        now: () => Date.now(),
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /timed out|aborted|deadline|Body/i);
    assert.ok(outcome.elapsedMs < 5_000);
  });

  it('deadline: late matching response after deadline is rejected', async () => {
    let t = 1_000_000;
    const fetchImpl = async () => {
      t = 1_000_000 + 200; // jump past deadline before body completion check
      return jsonResponse(todayOk());
    };
    // health also returns match but deadline already exceeded after today
    const healthAwareFetch: typeof fetchImpl = async (url: string) => {
      if (/health/.test(url)) return jsonResponse(healthOk());
      return fetchImpl();
    };
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 50,
      intervalMs: 10,
      deps: {
        fetchImpl: healthAwareFetch as (url: string, init?: RequestInit) => Promise<Response>,
        sleep: async () => undefined,
        now: () => t,
      },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /deadline|timed out/i);
  });

  it('deadline: retry interval exceeding remaining time fails without sleeping forever', async () => {
    const clock = fakeClock();
    const script = scriptedFetch({
      today: [
        () =>
          jsonResponse(
            todayOk({
              date: '2026-11-06',
              row_build_commit: 'oldpersist',
              row_computed_at_utc: '2026-11-09T03:32:00Z',
            })
          ),
      ],
      health: [
        () =>
          jsonResponse(
            healthOk({
              status: 'WARN',
              latest: {
                date: '2026-11-06',
                row_build_commit: 'oldpersist',
                row_computed_at_utc: '2026-11-09T03:32:00Z',
              },
              freshness: { latest_date: '2026-11-06', age_days: 26, max_age_days: 4, is_fresh: false },
            })
          ),
      ],
    });
    const outcome = await verifyPublication({
      refreshData: refreshOk(),
      todayUrl: 'https://example.test/api/ghostregime/today',
      healthUrl: 'https://example.test/api/ghostregime/health',
      maxMs: 8_000,
      intervalMs: 7_500,
      deps: { fetchImpl: script.fetchImpl, sleep: clock.sleep, now: clock.now },
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.reason, /retry interval|timed out/i);
  });

  it('invalid timing arguments fail closed', () => {
    assert.equal(validateTimingArgs(-1, 1000).ok, false);
    assert.equal(validateTimingArgs(1000, 0).ok, false);
    assert.equal(validateTimingArgs(Number.NaN, 1000).ok, false);
    assert.equal(validateTimingArgs(1000, 100).ok, true);
  });

  it('configuration guard behavioral cases', () => {
    const missingSeed = checkWorkflowConfig({
      seedPath: 'missing.csv',
      cronSecret: 'synthetic',
      exists: () => false,
    });
    assert.equal(missingSeed.ok, false);
    if (!missingSeed.ok) {
      assert.deepEqual(missingSeed.reasons, ['seed_missing']);
      assert.equal(missingSeed.classification, OUTCOME.REQUIRED_CONFIGURATION_MISSING);
    }

    const emptySeed = checkWorkflowConfig({
      seedPath: 'empty.csv',
      cronSecret: 'synthetic',
      exists: () => true,
      stat: () => ({ size: 0 }),
    });
    assert.equal(emptySeed.ok, false);
    if (!emptySeed.ok) assert.ok(emptySeed.reasons.includes('seed_empty'));

    const missingSecret = checkWorkflowConfig({
      seedPath: 'seed.csv',
      cronSecret: '',
      exists: () => true,
      stat: () => ({ size: 10 }),
    });
    assert.equal(missingSecret.ok, false);
    if (!missingSecret.ok) assert.ok(missingSecret.reasons.includes('cron_secret_missing'));

    const valid = checkWorkflowConfig({
      seedPath: 'seed.csv',
      cronSecret: 'synthetic-not-real',
      exists: () => true,
      stat: () => ({ size: 10 }),
    });
    assert.equal(valid.ok, true);
  });

  it('CLI writes allowlisted summary JSON and redacts secrets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gr-verify-'));
    try {
      const refreshPath = join(dir, 'refresh.json');
      const summaryPath = join(dir, 'summary.json');
      writeFileSync(refreshPath, JSON.stringify(refreshOk()), 'utf8');
      let stdout = '';
      let stderr = '';
      let exitCode = 0;
      const script = scriptedFetch({
        today: [jsonResponse(todayOk())],
        health: [jsonResponse(healthOk())],
      });
      await verifyMain(
        [
          '--refresh-json',
          refreshPath,
          '--today-url',
          'https://example.test/api/ghostregime/today',
          '--health-url',
          'https://example.test/api/ghostregime/health',
          '--max-ms',
          '1000',
          '--interval-ms',
          '100',
          '--summary-json',
          summaryPath,
        ],
        {
          stdoutWrite: (s) => {
            stdout += s;
          },
          stderrWrite: (s) => {
            stderr += s;
          },
          exit: (code) => {
            exitCode = code;
          },
          env: {},
          deps: {
            fetchImpl: script.fetchImpl,
            sleep: async () => undefined,
            now: () => Date.now(),
          },
        }
      );
      assert.equal(exitCode, 0);
      assert.match(stdout, /recomputed_persisted_and_verified/);
      assert.equal(stderr.includes('SYNTHETIC_SECRET'), false);
      const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
      assert.equal(summary.ok, true);
      assert.equal(Object.prototype.hasOwnProperty.call(summary, 'lastToday'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('workflow config guard CLI exit behavior', () => {
  it('exits non-zero for missing cron secret and does not imply refresh ran', () => {
    const script = join(process.cwd(), 'scripts', 'ghostregime', 'check-workflow-config.mjs');
    const seed = join(process.cwd(), 'data', 'ghostregime', 'seed', 'ghostregime_replay_history.csv');
    const env = { ...process.env };
    delete env.GHOSTREGIME_CRON_SECRET;
    const result = spawnSync(process.execPath, [script, '--seed-path', seed], {
      encoding: 'utf8',
      env,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cron_secret_missing|Configuration guard failed/);
  });
});
