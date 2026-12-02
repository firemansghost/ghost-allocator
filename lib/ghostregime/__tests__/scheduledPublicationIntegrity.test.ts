/**
 * Engine-level scheduled publication integrity (Correction G/H).
 * Mocked providers + isolated local storage only — no live network / blob.
 */

import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  writeFileSync,
  mkdirSync,
  existsSync,
  unlinkSync,
  readFileSync,
  readdirSync,
  rmdirSync,
} from 'fs';
import { join } from 'path';
import type { GhostRegimeRow, MarketDataPoint } from '../types';
import { MARKET_SYMBOLS, MODEL_VERSION } from '../config';
import { TARGET_SESSION_MANDATORY_SYMBOLS, marketPointDateKey } from '../targetSession';
import { defaultMarketDataProvider } from '../marketData';

const GHOSTREGIME_DIR = '.ghostregime';
const LATEST_PATH = join(GHOSTREGIME_DIR, 'latest.json');
const HISTORY_PATH = join(GHOSTREGIME_DIR, 'history.jsonl');
const META_PATH = join(GHOSTREGIME_DIR, 'meta.json');

const TARGET = '2026-06-15'; // Monday session
const PRIOR = '2026-06-12'; // prior Friday tip
const RUN_AFTER_MONDAY = new Date('2026-06-16T03:30:00.000Z');

type SavedFile = { existed: boolean; bytes: Buffer | null };

function captureFile(path: string): SavedFile {
  const existed = existsSync(path);
  return { existed, bytes: existed ? readFileSync(path) : null };
}

function restoreFile(path: string, saved: SavedFile): void {
  if (saved.existed) {
    writeFileSync(path, saved.bytes!);
    return;
  }
  if (existsSync(path)) unlinkSync(path);
}

function captureLocalState() {
  return {
    dirExisted: existsSync(GHOSTREGIME_DIR),
    latest: captureFile(LATEST_PATH),
    history: captureFile(HISTORY_PATH),
    meta: captureFile(META_PATH),
  };
}

function restoreLocalState(saved: ReturnType<typeof captureLocalState>): void {
  if (!existsSync(GHOSTREGIME_DIR)) {
    mkdirSync(GHOSTREGIME_DIR, { recursive: true });
  }
  restoreFile(LATEST_PATH, saved.latest);
  restoreFile(HISTORY_PATH, saved.history);
  restoreFile(META_PATH, saved.meta);
  if (!saved.dirExisted && existsSync(GHOSTREGIME_DIR)) {
    const leftovers = readdirSync(GHOSTREGIME_DIR);
    if (leftovers.length === 0) rmdirSync(GHOSTREGIME_DIR);
  }
}

function point(symbol: string, isoInstant: string, close: number, returns = 0): MarketDataPoint {
  return {
    symbol,
    date: new Date(isoInstant),
    open: close,
    high: close,
    low: close,
    close,
    volume: 0,
    returns,
  };
}

function seriesEndingAt(
  symbol: string,
  endDateKey: string,
  count: number,
  timeSuffix = 'T00:00:00.000Z'
): MarketDataPoint[] {
  const endMidnight = new Date(`${endDateKey}T00:00:00.000Z`);
  const out: MarketDataPoint[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(endMidnight.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().split('T')[0];
    const instant = i === 0 ? `${endDateKey}${timeSuffix}` : `${key}T00:00:00.000Z`;
    const close = 100 + (count - i) * 0.02;
    const returns = i === count - 1 ? 0 : 0.0002;
    out.push(point(symbol, instant, close, returns));
  }
  return out;
}

function fullMandatoryAt(
  session: string,
  obs = 420,
  timeSuffix = 'T00:00:00.000Z'
): MarketDataPoint[] {
  let md: MarketDataPoint[] = [];
  for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
    // Mixed timestamps: SPY afternoon Yahoo-like; others midnight Stooq-like.
    const suffix = symbol === MARKET_SYMBOLS.SPY ? 'T14:30:00.000Z' : timeSuffix;
    md = md.concat(seriesEndingAt(symbol, session, obs, suffix));
  }
  return md;
}

function baseRow(date: string, overrides: Partial<GhostRegimeRow> = {}): GhostRegimeRow {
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
    row_build_commit: 'fixture-commit',
    row_engine_version: MODEL_VERSION,
    ...overrides,
  };
}

function readLatest(): GhostRegimeRow | null {
  if (!existsSync(LATEST_PATH)) return null;
  return JSON.parse(readFileSync(LATEST_PATH, 'utf-8')) as GhostRegimeRow;
}

function readHistory(): GhostRegimeRow[] {
  if (!existsSync(HISTORY_PATH)) return [];
  return readFileSync(HISTORY_PATH, 'utf-8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as GhostRegimeRow);
}

function withFrozenNow<T>(now: Date, fn: () => Promise<T>): Promise<T> {
  const RealDate = Date;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (global as any).Date = class extends RealDate {
    constructor(...args: ConstructorParameters<typeof RealDate>) {
      if (args.length === 0) super(now.getTime());
      else super(...args);
    }
    static now() {
      return now.getTime();
    }
  };
  return fn().finally(() => {
    global.Date = RealDate;
  });
}

describe('scheduled publication integrity (engine)', () => {
  let savedLocal: ReturnType<typeof captureLocalState> | undefined;
  let originalGetHistoricalPrices: typeof defaultMarketDataProvider.getHistoricalPrices;
  const savedEnv: Record<string, string | undefined> = {};

  before(() => {
    savedLocal = captureLocalState();
    savedEnv.GHOSTREGIME_RUNTIME = process.env.GHOSTREGIME_RUNTIME;
    savedEnv.NODE_ENV = process.env.NODE_ENV;
    process.env.GHOSTREGIME_RUNTIME = 'cli';
    process.env.NODE_ENV = 'development';
    originalGetHistoricalPrices = defaultMarketDataProvider.getHistoricalPrices.bind(
      defaultMarketDataProvider
    );
    if (!existsSync(GHOSTREGIME_DIR)) mkdirSync(GHOSTREGIME_DIR, { recursive: true });
  });

  after(() => {
    try {
      defaultMarketDataProvider.getHistoricalPrices = originalGetHistoricalPrices;
      if (savedEnv.GHOSTREGIME_RUNTIME === undefined) delete process.env.GHOSTREGIME_RUNTIME;
      else process.env.GHOSTREGIME_RUNTIME = savedEnv.GHOSTREGIME_RUNTIME;
      if (savedEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = savedEnv.NODE_ENV;
    } finally {
      if (savedLocal) restoreLocalState(savedLocal);
    }
  });

  beforeEach(() => {
    writeFileSync(LATEST_PATH, JSON.stringify(baseRow(PRIOR)), 'utf-8');
    if (existsSync(HISTORY_PATH)) unlinkSync(HISTORY_PATH);
    if (existsSync(META_PATH)) unlinkSync(META_PATH);
  });

  afterEach(() => {
    defaultMarketDataProvider.getHistoricalPrices = originalGetHistoricalPrices;
  });

  it('complete mixed-timestamp data publishes target once with matching latest/history', async () => {
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;

    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );

    assert.strictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.strictEqual(row.date, TARGET);
    assert.ok(row.stale !== true);
    const latest = readLatest();
    const history = readHistory();
    assert.ok(latest);
    assert.strictEqual(latest!.date, TARGET);
    assert.strictEqual(history.length, 1);
    assert.strictEqual(history[0].date, TARGET);
    assert.strictEqual(history[0].row_engine_version, latest!.row_engine_version);
    assert.strictEqual(history[0].row_computed_at_utc, latest!.row_computed_at_utc);
    assert.strictEqual(history[0].row_build_commit, latest!.row_build_commit);
  });

  it('unchanged regime/allocation still produces a new market-session row', async () => {
    // Prior tip already has same regime/allocations as compute will emit conceptually —
    // publication is session-driven, not change-driven.
    writeFileSync(
      LATEST_PATH,
      JSON.stringify(
        baseRow(PRIOR, {
          regime: 'GOLDILOCKS',
          stocks_actual: 0.5,
          gold_actual: 0.2,
          btc_actual: 0.05,
          cash: 0.25,
        })
      ),
      'utf-8'
    );
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.date, TARGET);
    assert.strictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.notStrictEqual(readLatest()!.date, PRIOR);
  });

  it('equal-close duplicate observation fails closed without writing', async () => {
    let md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    const spy = md.find(
      (p) => p.symbol === MARKET_SYMBOLS.SPY && marketPointDateKey(p.date) === TARGET
    )!;
    md = [...md, point(MARKET_SYMBOLS.SPY, '2026-06-15T18:00:00.000Z', spy.close)];
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const beforeLatest = readFileSync(LATEST_PATH);
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.stale, true);
    assert.strictEqual(row.date, PRIOR);
    assert.ok(
      row.serve_metadata?.refresh_outcome === 'scheduled_stale_carry_forward'
    );
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.strictEqual(readHistory().length, 0);
  });

  it('invalid target observation alongside valid peers fails closed', async () => {
    let md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    md = md.filter(
      (p) => !(p.symbol === MARKET_SYMBOLS.GLD && marketPointDateKey(p.date) === TARGET)
    );
    md.push(point(MARKET_SYMBOLS.GLD, '2026-06-15T00:00:00.000Z', -1));
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const beforeLatest = readFileSync(LATEST_PATH);
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.stale, true);
    assert.strictEqual(row.date, PRIOR);
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.strictEqual(readHistory().length, 0);
  });

  it('duplicate required historical observation cannot satisfy the window', async () => {
    let md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    md.push(point(MARKET_SYMBOLS.SPY, '2026-05-01T00:00:00.000Z', 99));
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const beforeLatest = readFileSync(LATEST_PATH);
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.stale, true);
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.strictEqual(readHistory().length, 0);
  });

  it('missing target observation preserves latest and history', async () => {
    let md = fullMandatoryAt(PRIOR, 420, 'T00:00:00.000Z');
    // All symbols except SPY get TARGET; SPY only has later session.
    for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
      if (symbol === MARKET_SYMBOLS.SPY) {
        md.push(point(symbol, '2026-06-16T14:30:00.000Z', 120));
      } else {
        md.push(point(symbol, `${TARGET}T00:00:00.000Z`, 120));
      }
    }
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    writeFileSync(HISTORY_PATH, `${JSON.stringify(baseRow(PRIOR))}\n`, 'utf-8');
    const beforeLatest = readFileSync(LATEST_PATH);
    const beforeHistory = readFileSync(HISTORY_PATH);
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.stale, true);
    assert.strictEqual(row.date, PRIOR);
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.ok(readFileSync(HISTORY_PATH).equals(beforeHistory));
  });

  it('same-date recovery with conflicting history cannot overwrite latest', async () => {
    const conflicting = baseRow(TARGET, {
      stale: true,
      stale_reason: 'PRIOR',
      row_computed_at_utc: '2026-06-15T10:00:00.000Z',
      row_build_commit: 'old-identity',
    });
    writeFileSync(LATEST_PATH, JSON.stringify(conflicting), 'utf-8');
    writeFileSync(
      HISTORY_PATH,
      `${JSON.stringify(
        baseRow(TARGET, {
          row_computed_at_utc: '2026-06-15T09:00:00.000Z',
          row_build_commit: 'history-identity',
        })
      )}\n`,
      'utf-8'
    );
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const beforeLatest = readFileSync(LATEST_PATH);
    const beforeHistory = readFileSync(HISTORY_PATH);
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    // May compute but must not claim successful divergent persist.
    assert.notStrictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.ok(readFileSync(HISTORY_PATH).equals(beforeHistory));
  });

  it('unexpected persisted identity change before persist blocks publication', async () => {
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => {
      // Simulate concurrent writer between initial read and pre-persist reread.
      writeFileSync(
        LATEST_PATH,
        JSON.stringify(
          baseRow(PRIOR, {
            row_computed_at_utc: '2026-06-12T99:00:00.000Z'.replace('99', '23'),
            row_build_commit: 'concurrent-writer',
          })
        ),
        'utf-8'
      );
      return md;
    }) as typeof defaultMarketDataProvider.getHistoricalPrices;

    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.notStrictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.ok(
      row.serve_metadata?.persist_rejected_reason === 'concurrent_latest_identity_changed' ||
        row.stale === true ||
        row.serve_metadata?.persisted_snapshot_preserved === true
    );
    const latest = readLatest();
    assert.ok(latest);
    assert.strictEqual(latest!.row_build_commit, 'concurrent-writer');
    assert.strictEqual(readHistory().length, 0);
  });

  it('safe same-date recovery without history conflict publishes matching identities', async () => {
    writeFileSync(
      LATEST_PATH,
      JSON.stringify(
        baseRow(TARGET, {
          stale: true,
          stale_reason: 'PRIOR',
          row_computed_at_utc: '2026-06-15T08:00:00.000Z',
          row_build_commit: 'stale-tip',
        })
      ),
      'utf-8'
    );
    // History lags tip (no same date+engine row) — append will succeed.
    writeFileSync(HISTORY_PATH, `${JSON.stringify(baseRow(PRIOR))}\n`, 'utf-8');
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    const latest = readLatest()!;
    const history = readHistory();
    const last = history[history.length - 1];
    assert.strictEqual(latest.date, TARGET);
    assert.strictEqual(last.date, TARGET);
    assert.strictEqual(last.row_computed_at_utc, latest.row_computed_at_utc);
    assert.strictEqual(last.row_build_commit, latest.row_build_commit);
    assert.strictEqual(last.row_engine_version, latest.row_engine_version);
  });
});
