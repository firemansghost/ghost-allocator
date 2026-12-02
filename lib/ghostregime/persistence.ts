/**
 * GhostRegime Persistence
 * Adapter pattern for storage (BlobStorageAdapter for prod, LocalFileAdapter for dev)
 *
 * Strict vs permissive reads:
 * - Permissive `readLatest` / `readHistory` preserve existing public-read / force / debug
 *   convenience (missing or soft-fail → null / []).
 * - Strict reads distinguish confirmed absence from transport/auth/parse failures.
 *   Scheduled publication must use strict reads so a failed read cannot authorize
 *   publication or rebuild history as empty.
 *
 * Writes remain separate (latest / history / meta) and are not transactional.
 */

import { put, head, BlobNotFoundError } from '@vercel/blob';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import type { GhostRegimeRow, StorageMeta } from './types';
import { BLOB_KEYS, MODEL_VERSION } from './config';
import { isIsoCalendarDate } from './usEquityCalendar';

/**
 * Get blob key with model version prefix
 */
function getBlobKey(key: string): string {
  return `${MODEL_VERSION}/${key}`;
}

export type StrictLatestRead =
  | { status: 'ok'; row: GhostRegimeRow }
  | { status: 'missing' }
  | { status: 'error'; reason: string };

export type StrictHistoryRead =
  | { status: 'ok'; rows: GhostRegimeRow[] }
  | { status: 'missing' }
  | { status: 'error'; reason: string };

/** Fixed diagnostic codes — do not embed arbitrary exception message text. */
export const STORAGE_REASON = {
  LATEST_HEAD_FAILED: 'latest_head_failed',
  LATEST_FETCH_HTTP: 'latest_fetch_http',
  LATEST_CONTENT_MISSING_AFTER_HEAD: 'latest_content_missing_after_head',
  LATEST_PARSE_INVALID_JSON: 'latest_parse_invalid_json',
  LATEST_RECORD_INVALID_SHAPE: 'latest_record_invalid_shape',
  LATEST_READ_FAILED: 'latest_read_failed',
  HISTORY_HEAD_FAILED: 'history_head_failed',
  HISTORY_FETCH_HTTP: 'history_fetch_http',
  HISTORY_CONTENT_MISSING_AFTER_HEAD: 'history_content_missing_after_head',
  HISTORY_PARSE_INVALID_JSON: 'history_parse_invalid_json',
  HISTORY_RECORD_INVALID_SHAPE: 'history_record_invalid_shape',
  HISTORY_READ_FAILED: 'history_read_failed',
} as const;

export interface StorageAdapter {
  readHistory(): Promise<GhostRegimeRow[]>;
  readLatest(): Promise<GhostRegimeRow | null>;
  readMeta(): Promise<StorageMeta | null>;
  /** Confirmed missing vs read/parse/transport failure — for scheduled publication gates. */
  readLatestStrict(): Promise<StrictLatestRead>;
  readHistoryStrict(): Promise<StrictHistoryRead>;
  appendToHistory(row: GhostRegimeRow): Promise<void>;
  writeLatest(row: GhostRegimeRow): Promise<void>;
  writeMeta(meta: StorageMeta): Promise<void>;
}

/**
 * Authoritative missing-object classification only:
 * - Vercel Blob SDK `BlobNotFoundError` (typed)
 * - Node filesystem `ENOENT`
 *
 * Deliberately ignores message/name/statusCode substring heuristics so a network
 * failure mentioning "not found" or "404" cannot authorize cold-start publication.
 */
export function isStorageNotFoundError(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false;
  if (error instanceof BlobNotFoundError) return true;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return true;
  // Unwrap one typed cause level (e.g. fs errors nested by wrappers).
  const cause = (error as { cause?: unknown }).cause;
  if (cause && cause !== error) return isStorageNotFoundError(cause);
  return false;
}

/**
 * After Blob `head` established object existence, content-fetch failures
 * (including HTTP 404) are inconsistent reads — never "confirmed missing".
 */
export function classifyBlobContentFetchAfterHead(
  httpStatus: number,
  kind: 'latest' | 'history'
): { ok: true } | { ok: false; reason: string } {
  if (httpStatus === 404) {
    return {
      ok: false,
      reason:
        kind === 'latest'
          ? STORAGE_REASON.LATEST_CONTENT_MISSING_AFTER_HEAD
          : STORAGE_REASON.HISTORY_CONTENT_MISSING_AFTER_HEAD,
    };
  }
  if (httpStatus < 200 || httpStatus >= 300) {
    return {
      ok: false,
      reason: `${
        kind === 'latest' ? STORAGE_REASON.LATEST_FETCH_HTTP : STORAGE_REASON.HISTORY_FETCH_HTTP
      }_${httpStatus}`,
    };
  }
  return { ok: true };
}

/**
 * Minimal shape gate for strict publication reads.
 * Requires a real object with a valid ISO calendar `date`.
 * Does not require modern provenance fields (legacy/recovery tips remain identifiable).
 */
export function isStrictSnapshotRecord(value: unknown): value is GhostRegimeRow {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false;
  const date = (value as { date?: unknown }).date;
  return typeof date === 'string' && isIsoCalendarDate(date);
}

export function parseStrictLatestJson(text: string): StrictLatestRead {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 'error', reason: STORAGE_REASON.LATEST_PARSE_INVALID_JSON };
  }
  if (!isStrictSnapshotRecord(parsed)) {
    return { status: 'error', reason: STORAGE_REASON.LATEST_RECORD_INVALID_SHAPE };
  }
  return { status: 'ok', row: parsed };
}

export function parseStrictHistoryJsonl(text: string): StrictHistoryRead {
  if (!text.trim()) return { status: 'ok', rows: [] };
  const lines = text.trim().split('\n').filter((l) => l.trim());
  const rows: GhostRegimeRow[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(lines[i]);
    } catch {
      return { status: 'error', reason: STORAGE_REASON.HISTORY_PARSE_INVALID_JSON };
    }
    if (!isStrictSnapshotRecord(parsed)) {
      return { status: 'error', reason: STORAGE_REASON.HISTORY_RECORD_INVALID_SHAPE };
    }
    rows.push(parsed);
  }
  return { status: 'ok', rows };
}

/**
 * Reject scheduled candidates when history already has a newer market date or a
 * same-date/engine record (append would skip / diverge from writeLatest).
 */
export function scheduledHistoryBlocksPersist(
  history: GhostRegimeRow[],
  row: Pick<GhostRegimeRow, 'date' | 'row_engine_version'>
): string | null {
  for (const h of history) {
    if (typeof h.date === 'string' && h.date > row.date) {
      return `history_newer_date:${h.date}>${row.date}`;
    }
    if (h.date === row.date && h.row_engine_version === row.row_engine_version) {
      return 'history_same_date_engine_exists_recovery_requires_operator_authorization';
    }
  }
  return null;
}

/**
 * BlobStorageAdapter - Production storage using Vercel Blob
 */
export class BlobStorageAdapter implements StorageAdapter {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  async readHistoryStrict(): Promise<StrictHistoryRead> {
    try {
      const blobKey = getBlobKey(BLOB_KEYS.HISTORY);
      let blob;
      try {
        blob = await head(blobKey, { token: this.token });
      } catch (error) {
        if (isStorageNotFoundError(error)) return { status: 'missing' };
        return { status: 'error', reason: STORAGE_REASON.HISTORY_HEAD_FAILED };
      }
      const response = await fetch(blob.url, { cache: 'no-store' });
      const fetchGate = classifyBlobContentFetchAfterHead(response.status, 'history');
      if (!fetchGate.ok) return { status: 'error', reason: fetchGate.reason };
      const text = await response.text();
      return parseStrictHistoryJsonl(text);
    } catch (error) {
      if (isStorageNotFoundError(error)) return { status: 'missing' };
      return { status: 'error', reason: STORAGE_REASON.HISTORY_READ_FAILED };
    }
  }

  async readLatestStrict(): Promise<StrictLatestRead> {
    try {
      const blobKey = getBlobKey(BLOB_KEYS.LATEST);
      let blob;
      try {
        blob = await head(blobKey, { token: this.token });
      } catch (error) {
        if (isStorageNotFoundError(error)) return { status: 'missing' };
        return { status: 'error', reason: STORAGE_REASON.LATEST_HEAD_FAILED };
      }
      const response = await fetch(blob.url, { cache: 'no-store' });
      const fetchGate = classifyBlobContentFetchAfterHead(response.status, 'latest');
      if (!fetchGate.ok) return { status: 'error', reason: fetchGate.reason };
      const text = await response.text();
      return parseStrictLatestJson(text);
    } catch (error) {
      if (isStorageNotFoundError(error)) return { status: 'missing' };
      return { status: 'error', reason: STORAGE_REASON.LATEST_READ_FAILED };
    }
  }

  async readHistory(): Promise<GhostRegimeRow[]> {
    const result = await this.readHistoryStrict();
    if (result.status === 'ok') return result.rows;
    return [];
  }

  async readLatest(): Promise<GhostRegimeRow | null> {
    const result = await this.readLatestStrict();
    if (result.status === 'ok') return result.row;
    return null;
  }

  async readMeta(): Promise<StorageMeta | null> {
    try {
      const blobKey = getBlobKey(BLOB_KEYS.META);
      const blob = await head(blobKey, { token: this.token });
      const response = await fetch(blob.url, { cache: 'no-store' });
      if (!response.ok) return null;

      const json = await response.json();
      return {
        version: json.version,
        lastUpdated: new Date(json.lastUpdated),
      };
    } catch (error) {
      return null;
    }
  }

  async appendToHistory(row: GhostRegimeRow): Promise<void> {
    // Strict read: never treat a failed read as empty history and overwrite bytes.
    const read = await this.readHistoryStrict();
    if (read.status === 'error') {
      throw new Error(`GHOSTREGIME_STORAGE_HISTORY_READ_FAILED:${read.reason}`);
    }
    const existing = read.status === 'ok' ? read.rows : [];

    if (existing.length > 0) {
      const lastRow = existing[existing.length - 1];
      if (lastRow.date === row.date && lastRow.row_engine_version === row.row_engine_version) {
        console.log(`Skipping history append: row for date ${row.date} already exists`);
        return;
      }
    }

    try {
      const blobKey = getBlobKey(BLOB_KEYS.HISTORY);
      const updated = [...existing, row];
      const content = updated.map((r) => JSON.stringify(r)).join('\n') + '\n';

      await put(blobKey, content, {
        access: 'public',
        token: this.token,
        addRandomSuffix: false,
        allowOverwrite: true,
      });
    } catch (error) {
      console.error('Error appending to history:', error);
      throw error;
    }
  }

  async writeLatest(row: GhostRegimeRow): Promise<void> {
    try {
      const blobKey = getBlobKey(BLOB_KEYS.LATEST);
      await put(blobKey, JSON.stringify(row, null, 2), {
        access: 'public',
        token: this.token,
        addRandomSuffix: false,
        allowOverwrite: true,
      });
    } catch (error) {
      console.error('Error writing latest:', error);
      throw error;
    }
  }

  async writeMeta(meta: StorageMeta): Promise<void> {
    try {
      const blobKey = getBlobKey(BLOB_KEYS.META);
      await put(
        blobKey,
        JSON.stringify({
          version: meta.version,
          lastUpdated: meta.lastUpdated.toISOString(),
        }),
        {
          access: 'public',
          token: this.token,
          addRandomSuffix: false,
          allowOverwrite: true,
        }
      );
    } catch (error) {
      console.error('Error writing meta:', error);
      throw error;
    }
  }
}

/**
 * LocalFileAdapter - Development/testing storage using local filesystem
 */
export class LocalFileAdapter implements StorageAdapter {
  private basePath: string;

  constructor(basePath: string = '.ghostregime') {
    this.basePath = basePath;
    if (!existsSync(this.basePath)) {
      mkdirSync(this.basePath, { recursive: true });
    }
  }

  private getHistoryPath(): string {
    return join(this.basePath, 'history.jsonl');
  }

  private getLatestPath(): string {
    return join(this.basePath, 'latest.json');
  }

  private getMetaPath(): string {
    return join(this.basePath, 'meta.json');
  }

  async readHistoryStrict(): Promise<StrictHistoryRead> {
    const path = this.getHistoryPath();
    try {
      if (!existsSync(path)) return { status: 'missing' };
      const content = readFileSync(path, 'utf-8');
      return parseStrictHistoryJsonl(content);
    } catch (error) {
      if (isStorageNotFoundError(error)) return { status: 'missing' };
      return { status: 'error', reason: STORAGE_REASON.HISTORY_READ_FAILED };
    }
  }

  async readLatestStrict(): Promise<StrictLatestRead> {
    const path = this.getLatestPath();
    try {
      if (!existsSync(path)) return { status: 'missing' };
      const content = readFileSync(path, 'utf-8');
      return parseStrictLatestJson(content);
    } catch (error) {
      if (isStorageNotFoundError(error)) return { status: 'missing' };
      return { status: 'error', reason: STORAGE_REASON.LATEST_READ_FAILED };
    }
  }

  async readHistory(): Promise<GhostRegimeRow[]> {
    const result = await this.readHistoryStrict();
    if (result.status === 'ok') return result.rows;
    if (result.status === 'error') {
      console.error('Error reading history from file:', result.reason);
    }
    return [];
  }

  async readLatest(): Promise<GhostRegimeRow | null> {
    const result = await this.readLatestStrict();
    if (result.status === 'ok') return result.row;
    if (result.status === 'error') {
      console.error('Error reading latest from file:', result.reason);
    }
    return null;
  }

  async readMeta(): Promise<StorageMeta | null> {
    try {
      const path = this.getMetaPath();
      if (!existsSync(path)) return null;

      const content = readFileSync(path, 'utf-8');
      const json = JSON.parse(content);
      return {
        version: json.version,
        lastUpdated: new Date(json.lastUpdated),
      };
    } catch (error) {
      console.error('Error reading meta from file:', error);
      return null;
    }
  }

  async appendToHistory(row: GhostRegimeRow): Promise<void> {
    const read = await this.readHistoryStrict();
    if (read.status === 'error') {
      throw new Error(`GHOSTREGIME_STORAGE_HISTORY_READ_FAILED:${read.reason}`);
    }
    const existing = read.status === 'ok' ? read.rows : [];

    if (existing.length > 0) {
      const lastRow = existing[existing.length - 1];
      if (lastRow.date === row.date && lastRow.row_engine_version === row.row_engine_version) {
        console.log(`Skipping history append: row for date ${row.date} already exists`);
        return;
      }
    }

    try {
      const updated = [...existing, row];
      const content = updated.map((r) => JSON.stringify(r)).join('\n') + '\n';
      writeFileSync(this.getHistoryPath(), content, 'utf-8');
    } catch (error) {
      console.error('Error appending to history:', error);
      throw error;
    }
  }

  async writeLatest(row: GhostRegimeRow): Promise<void> {
    try {
      writeFileSync(this.getLatestPath(), JSON.stringify(row, null, 2), 'utf-8');
    } catch (error) {
      console.error('Error writing latest:', error);
      throw error;
    }
  }

  async writeMeta(meta: StorageMeta): Promise<void> {
    try {
      writeFileSync(
        this.getMetaPath(),
        JSON.stringify({
          version: meta.version,
          lastUpdated: meta.lastUpdated.toISOString(),
        }),
        'utf-8'
      );
    } catch (error) {
      console.error('Error writing meta:', error);
      throw error;
    }
  }
}

/**
 * Factory function to get appropriate storage adapter
 */
export function getStorageAdapter(): StorageAdapter {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const isDev = process.env.NODE_ENV === 'development';
  const isCliRuntime = process.env.GHOSTREGIME_RUNTIME === 'cli';

  if (isCliRuntime) {
    return new LocalFileAdapter();
  }

  if (isDev && !token) {
    return new LocalFileAdapter();
  }

  if (!token) {
    throw new Error('BLOB_READ_WRITE_TOKEN is required in production');
  }

  return new BlobStorageAdapter(token);
}
