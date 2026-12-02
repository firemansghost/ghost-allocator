/**
 * Strict storage reads — confirmed missing vs failed read/parse.
 * Local fixtures + mocked Blob head/fetch only (no production Blob writes).
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
  readFileSync,
} from 'fs';
import { join } from 'path';
import {
  LocalFileAdapter,
  BlobStorageAdapter,
  isStorageNotFoundError,
  scheduledHistoryBlocksPersist,
} from '../persistence';
import type { GhostRegimeRow } from '../types';
import { MODEL_VERSION } from '../config';

const FIXTURE_DIR = join('.ghostregime-test-strict');

function sampleRow(date: string, overrides: Partial<GhostRegimeRow> = {}): GhostRegimeRow {
  return {
    date,
    run_date_utc: date,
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
    row_computed_at_utc: `${date}T12:00:00.000Z`,
    row_build_commit: 'test',
    row_engine_version: MODEL_VERSION,
    ...overrides,
  };
}

describe('isStorageNotFoundError', () => {
  it('recognizes 404 / not-found shapes', () => {
    assert.strictEqual(isStorageNotFoundError({ statusCode: 404 }), true);
    assert.strictEqual(isStorageNotFoundError({ code: 'ENOENT' }), true);
    assert.strictEqual(isStorageNotFoundError(new Error('Blob Not Found')), true);
    assert.strictEqual(isStorageNotFoundError({ statusCode: 500 }), false);
    assert.strictEqual(isStorageNotFoundError(new Error('timeout')), false);
  });
});

describe('scheduledHistoryBlocksPersist', () => {
  it('blocks newer history dates and same-date/engine rows', () => {
    const candidate = sampleRow('2026-06-15');
    assert.strictEqual(scheduledHistoryBlocksPersist([], candidate), null);
    assert.ok(
      scheduledHistoryBlocksPersist([sampleRow('2026-06-16')], candidate)?.startsWith(
        'history_newer_date:'
      )
    );
    assert.strictEqual(
      scheduledHistoryBlocksPersist([sampleRow('2026-06-15')], candidate),
      'history_same_date_engine_exists_recovery_requires_operator_authorization'
    );
  });
});

describe('LocalFileAdapter strict reads', () => {
  beforeEach(() => {
    if (existsSync(FIXTURE_DIR)) rmSync(FIXTURE_DIR, { recursive: true, force: true });
    mkdirSync(FIXTURE_DIR, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(FIXTURE_DIR)) rmSync(FIXTURE_DIR, { recursive: true, force: true });
  });

  it('distinguishes confirmed missing from malformed latest', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    const missing = await adapter.readLatestStrict();
    assert.strictEqual(missing.status, 'missing');

    writeFileSync(join(FIXTURE_DIR, 'latest.json'), '{broken', 'utf-8');
    const bad = await adapter.readLatestStrict();
    assert.strictEqual(bad.status, 'error');
    assert.ok(bad.status === 'error' && bad.reason.includes('latest_parse'));

    // Permissive path still collapses error → null (public-read contract).
    assert.strictEqual(await adapter.readLatest(), null);
  });

  it('distinguishes confirmed missing history from malformed history', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    assert.strictEqual((await adapter.readHistoryStrict()).status, 'missing');

    writeFileSync(join(FIXTURE_DIR, 'history.jsonl'), '{"date":"2026-06-12"}\n{not-json\n', 'utf-8');
    const bad = await adapter.readHistoryStrict();
    assert.strictEqual(bad.status, 'error');
    assert.ok(bad.status === 'error' && bad.reason.includes('history_parse_failed'));
  });

  it('failed history read inside append preserves existing history bytes', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    const prior = `${JSON.stringify(sampleRow('2026-06-12'))}\n`;
    writeFileSync(join(FIXTURE_DIR, 'history.jsonl'), prior, 'utf-8');
    // Corrupt after establishing bytes — append must not rewrite from a failed read.
    writeFileSync(join(FIXTURE_DIR, 'history.jsonl'), prior + '{bad-line\n', 'utf-8');
    const before = readFileSync(join(FIXTURE_DIR, 'history.jsonl'));
    await assert.rejects(
      () => adapter.appendToHistory(sampleRow('2026-06-15')),
      /GHOSTREGIME_STORAGE_HISTORY_READ_FAILED/
    );
    assert.ok(readFileSync(join(FIXTURE_DIR, 'history.jsonl')).equals(before));
  });

  it('successful append preserves prior rows', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    await adapter.appendToHistory(sampleRow('2026-06-12'));
    await adapter.appendToHistory(sampleRow('2026-06-15'));
    const hist = await adapter.readHistoryStrict();
    assert.strictEqual(hist.status, 'ok');
    if (hist.status === 'ok') {
      assert.strictEqual(hist.rows.length, 2);
      assert.strictEqual(hist.rows[0].date, '2026-06-12');
      assert.strictEqual(hist.rows[1].date, '2026-06-15');
    }
  });
});

describe('BlobStorageAdapter not-found classification (no live Blob I/O)', () => {
  it('treats vercel-blob style 404 errors as confirmed missing', () => {
    const err = Object.assign(new Error('The requested blob does not exist'), {
      statusCode: 404,
      name: 'BlobNotFoundError',
    });
    assert.strictEqual(isStorageNotFoundError(err), true);
    // Adapter construction remains cheap; methods share the same not-found helper.
    assert.ok(new BlobStorageAdapter('test-token'));
  });
});
