/**
 * Strict storage reads — authoritative missing vs failed read/parse (Correction K).
 * Local fixtures + pure helpers only (no production Blob writes / live providers).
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
import { BlobNotFoundError, BlobAccessError, BlobStoreNotFoundError } from '@vercel/blob';
import {
  LocalFileAdapter,
  BlobStorageAdapter,
  isStorageNotFoundError,
  classifyBlobContentFetchAfterHead,
  isStrictSnapshotRecord,
  parseStrictLatestJson,
  parseStrictHistoryJsonl,
  scheduledHistoryBlocksPersist,
  STORAGE_REASON,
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

describe('isStorageNotFoundError (authoritative)', () => {
  it('accepts BlobNotFoundError and local ENOENT only', () => {
    assert.strictEqual(isStorageNotFoundError(new BlobNotFoundError()), true);
    assert.strictEqual(
      isStorageNotFoundError(Object.assign(new Error('gone'), { code: 'ENOENT' })),
      true
    );
    assert.strictEqual(
      isStorageNotFoundError({
        cause: Object.assign(new Error('nested'), { code: 'ENOENT' }),
      }),
      true
    );
  });

  it('rejects network messages, bare 404 codes, and other Blob errors', () => {
    assert.strictEqual(isStorageNotFoundError(new Error('resource not found upstream')), false);
    assert.strictEqual(isStorageNotFoundError(new Error('HTTP 404 from CDN edge')), false);
    assert.strictEqual(isStorageNotFoundError({ statusCode: 404 }), false);
    assert.strictEqual(isStorageNotFoundError({ status: 404, message: 'not found' }), false);
    assert.strictEqual(isStorageNotFoundError(new BlobAccessError()), false);
    assert.strictEqual(isStorageNotFoundError(new BlobStoreNotFoundError()), false);
    assert.strictEqual(isStorageNotFoundError({ code: 'EACCES' }), false);
    assert.strictEqual(isStorageNotFoundError(null), false);
  });
});

describe('classifyBlobContentFetchAfterHead', () => {
  it('treats post-head HTTP 404 as inconsistent error, not missing', () => {
    const r = classifyBlobContentFetchAfterHead(404, 'latest');
    assert.strictEqual(r.ok, false);
    if (!r.ok) {
      assert.strictEqual(r.reason, STORAGE_REASON.LATEST_CONTENT_MISSING_AFTER_HEAD);
    }
    const h = classifyBlobContentFetchAfterHead(404, 'history');
    assert.strictEqual(h.ok, false);
    if (!h.ok) {
      assert.strictEqual(h.reason, STORAGE_REASON.HISTORY_CONTENT_MISSING_AFTER_HEAD);
    }
  });

  it('maps other non-OK statuses to fixed fetch codes', () => {
    const r = classifyBlobContentFetchAfterHead(503, 'latest');
    assert.strictEqual(r.ok, false);
    if (!r.ok) assert.strictEqual(r.reason, `${STORAGE_REASON.LATEST_FETCH_HTTP}_503`);
    assert.deepStrictEqual(classifyBlobContentFetchAfterHead(200, 'history'), { ok: true });
  });
});

describe('strict snapshot record shape', () => {
  it('rejects null, primitives, arrays, and invalid dates', () => {
    assert.strictEqual(isStrictSnapshotRecord(null), false);
    assert.strictEqual(isStrictSnapshotRecord(42), false);
    assert.strictEqual(isStrictSnapshotRecord('2026-06-12'), false);
    assert.strictEqual(isStrictSnapshotRecord([{ date: '2026-06-12' }]), false);
    assert.strictEqual(isStrictSnapshotRecord({ date: 'not-a-date' }), false);
    assert.strictEqual(isStrictSnapshotRecord({ date: '2026-13-40' }), false);
    assert.strictEqual(isStrictSnapshotRecord({}), false);
  });

  it('accepts legacy objects with valid date without modern provenance', () => {
    assert.strictEqual(isStrictSnapshotRecord({ date: '2026-06-12' }), true);
    assert.strictEqual(isStrictSnapshotRecord(sampleRow('2026-06-15')), true);
  });

  it('parseStrictLatestJson rejects null JSON and malformed shapes', () => {
    assert.deepStrictEqual(parseStrictLatestJson('null'), {
      status: 'error',
      reason: STORAGE_REASON.LATEST_RECORD_INVALID_SHAPE,
    });
    assert.deepStrictEqual(parseStrictLatestJson('"x"'), {
      status: 'error',
      reason: STORAGE_REASON.LATEST_RECORD_INVALID_SHAPE,
    });
    assert.deepStrictEqual(parseStrictLatestJson('{'), {
      status: 'error',
      reason: STORAGE_REASON.LATEST_PARSE_INVALID_JSON,
    });
    const ok = parseStrictLatestJson(JSON.stringify({ date: '2026-06-12', regime: 'GOLDILOCKS' }));
    assert.strictEqual(ok.status, 'ok');
  });

  it('parseStrictHistoryJsonl rejects invalid lines with fixed codes', () => {
    assert.deepStrictEqual(parseStrictHistoryJsonl('null\n'), {
      status: 'error',
      reason: STORAGE_REASON.HISTORY_RECORD_INVALID_SHAPE,
    });
    assert.deepStrictEqual(parseStrictHistoryJsonl('{bad\n'), {
      status: 'error',
      reason: STORAGE_REASON.HISTORY_PARSE_INVALID_JSON,
    });
    const ok = parseStrictHistoryJsonl(`${JSON.stringify({ date: '2026-06-12' })}\n`);
    assert.strictEqual(ok.status, 'ok');
    if (ok.status === 'ok') assert.strictEqual(ok.rows.length, 1);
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
    assert.deepStrictEqual(bad, {
      status: 'error',
      reason: STORAGE_REASON.LATEST_PARSE_INVALID_JSON,
    });

    writeFileSync(join(FIXTURE_DIR, 'latest.json'), 'null', 'utf-8');
    const nullShape = await adapter.readLatestStrict();
    assert.deepStrictEqual(nullShape, {
      status: 'error',
      reason: STORAGE_REASON.LATEST_RECORD_INVALID_SHAPE,
    });

    assert.strictEqual(await adapter.readLatest(), null);
  });

  it('distinguishes confirmed missing history from malformed history', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    assert.strictEqual((await adapter.readHistoryStrict()).status, 'missing');

    writeFileSync(join(FIXTURE_DIR, 'history.jsonl'), '{"date":"2026-06-12"}\n{not-json\n', 'utf-8');
    const bad = await adapter.readHistoryStrict();
    assert.deepStrictEqual(bad, {
      status: 'error',
      reason: STORAGE_REASON.HISTORY_PARSE_INVALID_JSON,
    });
  });

  it('failed history read inside append preserves existing history bytes', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    const prior = `${JSON.stringify(sampleRow('2026-06-12'))}\n`;
    writeFileSync(join(FIXTURE_DIR, 'history.jsonl'), prior + '{bad-line\n', 'utf-8');
    const before = readFileSync(join(FIXTURE_DIR, 'history.jsonl'));
    await assert.rejects(
      () => adapter.appendToHistory(sampleRow('2026-06-15')),
      /GHOSTREGIME_STORAGE_HISTORY_READ_FAILED/
    );
    assert.ok(readFileSync(join(FIXTURE_DIR, 'history.jsonl')).equals(before));
  });

  it('invalid history record shape cannot authorize append overwrite', async () => {
    const adapter = new LocalFileAdapter(FIXTURE_DIR);
    const bytes = 'null\n';
    writeFileSync(join(FIXTURE_DIR, 'history.jsonl'), bytes, 'utf-8');
    await assert.rejects(
      () => adapter.appendToHistory(sampleRow('2026-06-15')),
      /GHOSTREGIME_STORAGE_HISTORY_READ_FAILED:history_record_invalid_shape/
    );
    assert.strictEqual(readFileSync(join(FIXTURE_DIR, 'history.jsonl'), 'utf-8'), bytes);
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

describe('BlobStorageAdapter classification wiring', () => {
  it('exposes BlobNotFoundError path via isStorageNotFoundError', () => {
    assert.strictEqual(isStorageNotFoundError(new BlobNotFoundError()), true);
    assert.ok(new BlobStorageAdapter('test-token'));
  });
});
