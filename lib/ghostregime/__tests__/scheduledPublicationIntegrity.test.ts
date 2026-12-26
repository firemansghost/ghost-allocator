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
import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';
import { scheduledWindowFailure } from '../windowIntegrity';
import { chronologicalReturns } from '../dataWindows';
import type { GhostRegimeRow, MarketDataPoint } from '../types';
import { MARKET_SYMBOLS, MODEL_VERSION } from '../config';
import { TARGET_SESSION_MANDATORY_SYMBOLS, marketPointDateKey } from '../targetSession';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';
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

  describe('scheduled calculation-window protection', () => {
    const flag = 'GHOSTREGIME_ENFORCE_WINDOWS';
    let saved: string | undefined;
    beforeEach(() => {
      saved = process.env[flag];
      process.env[flag] = 'true';
    });
    afterEach(() => {
      if (saved === undefined) delete process.env[flag];
      else process.env[flag] = saved;
    });

    // Monday after a full weekend. Include market holidays and early closes in the lookback.
    const days = Array.from({ length: 620 }, (_, i) => addCalendarDaysIso(TARGET, i - 619));
    const sessions = days.filter(isUsEquityTradingSession);
    function panel(omit: (symbol: string, day: string) => boolean = () => false) {
      return TARGET_SESSION_MANDATORY_SYMBOLS.flatMap(symbol => {
        const dates = symbol === 'BTC-USD' ? days : sessions;
        const points = dates.slice(-410).map((day, i) =>
          point(symbol, day + 'T14:30:00.000Z', 100 + i / 10 + Math.sin(i))
        );
        return chronologicalReturns(points.filter(p => !omit(symbol, marketPointDateKey(p.date))));
      });
    }

    async function run(rows: MarketDataPoint[]) {
      const { getGhostRegimeToday } = await import('../engine');
      let calls = 0;
      defaultMarketDataProvider.getHistoricalPrices = async () => { calls++; return rows; };
      try {
        return await withFrozenNow(RUN_AFTER_MONDAY, () => getGhostRegimeToday(false, false, true));
      } finally {
        assert.equal(calls, 1);
      }
    }

    for (const [label, symbols, day] of [
      ['all eight ETFs', [...MARKETSTACK_ETF_FALLBACK_SYMBOLS], PRIOR],
      ['one ratio leg', ['HYG'], sessions.at(-63)!],
      ['momentum endpoint', ['GLD'], sessions.at(-252)!],
      ['Sunday BTC close', ['BTC-USD'], '2026-06-14'],
      ['commodity series', ['PDBC'], PRIOR],
    ] as const) {
      it(`preserves stored bytes with a gap in ${label}`, async () => {
        writeFileSync(HISTORY_PATH, JSON.stringify(baseRow(PRIOR)) + '\n');
        const initial = captureLocalState();
        const affected = new Set<string>(symbols);
        const row = await run(panel((s, d) => affected.has(s) && d === day));
        assert.equal(row.stale_reason, 'CALCULATION_WINDOW_INVALID');
        assert.equal(row.serve_metadata?.refresh_outcome, 'scheduled_stale_carry_forward');
        assert.equal(row.serve_metadata?.persisted_snapshot_preserved, true);
        assert.equal(row.date, PRIOR);
        assert.ok(row.stale_detail?.includes(day));
        assert.ok(row.stale_detail?.includes(symbols[0]));
        assert.deepStrictEqual(captureLocalState(), initial);
      });
    }

    it('rejects a corrupt recent return even when all dates are present', async () => {
      const rows = panel();
      rows.find(p => p.symbol === 'SPY' && marketPointDateKey(p.date) === PRIOR)!.returns = 0.9;
      const initial = captureLocalState();
      const row = await run(rows);
      assert.equal(row.stale_reason, 'CALCULATION_WINDOW_INVALID');
      assert.match(row.stale_detail ?? '', /return_mismatch/);
      assert.deepStrictEqual(captureLocalState(), initial);
    });

    it('does not fabricate a cold-start snapshot on a gap', async () => {
      unlinkSync(LATEST_PATH);
      const initial = captureLocalState();
      await assert.rejects(run(panel((s, d) => s === 'TLT' && d === PRIOR)),
        (err: Error & { diagnostics?: Record<string, unknown> }) =>
          err.message === 'GHOSTREGIME_NOT_READY' &&
          err.diagnostics?.stale_reason === 'CALCULATION_WINDOW_INVALID'
      );
      assert.deepStrictEqual(captureLocalState(), initial);
    });

    it('checks mapped DBC sessions and preserves proxy diagnostics', async t => {
      t.mock.method(defaultMarketDataProvider, 'getDiagnostics', () => ({
        resolvedIds: {}, errors: {}, proxies: { PDBC: 'DBC' },
      }));
      const row = await run(panel((s, d) => s === 'PDBC' && d === PRIOR));
      assert.equal(row.stale_reason, 'CALCULATION_WINDOW_INVALID');
      assert.equal(row.core_proxy_used?.PDBC, 'DBC');
    });

    it('fails closed on inspector exceptions without exposing their text', () => {
      const rows = new Proxy([] as MarketDataPoint[], {
        get() { throw new Error('private detail'); },
      });
      assert.deepStrictEqual(scheduledWindowFailure(rows, TARGET), {
        reason: 'CALCULATION_WINDOW_UNVERIFIED', detail: 'window_error=inspection_failed',
      });
    });

    it('preserves target failure precedence', async () => {
      const row = await run(panel((s, d) => s === 'HYG' && (d === TARGET || d === PRIOR)));
      assert.equal(row.stale_reason, 'TARGET_SESSION_INCOMPLETE');
    });

    it('publishes identical clean output and bytes with protection on or absent', async () => {
      const initial = captureLocalState();
      delete process.env[flag];
      const original = await run(panel());
      const published = captureLocalState();
      restoreLocalState(initial);
      process.env[flag] = 'true';
      const checked = await run(panel());
      assert.equal(checked.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
      assert.deepStrictEqual(checked, original);
      assert.deepStrictEqual(captureLocalState(), published);
    });

    it('allows an older gap with sufficient depth and ignores a later bar', async () => {
      const rows = panel((s, d) => s === 'SPY' && d === sessions.at(-253));
      rows.push(point('SPY', '2026-06-16T00:00:00Z', 80));
      assert.equal((await run(rows)).serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    });

    it('retains the 400-observation minimum despite an intact active window', async () => {
      const row = await run(panel((s, d) => s === 'GLD' && d < sessions.at(-399)!));
      assert.equal(row.stale_reason, 'INSUFFICIENT_HISTORY');
      assert.equal(readLatest()?.date, PRIOR);
    });

    it('requires literal opt-in to change the scheduled decision', async () => {
      const initial = captureLocalState();
      for (const value of [undefined, 'false', '1', 'TRUE']) {
        if (value === undefined) delete process.env[flag];
        else process.env[flag] = value;
        const row = await run(panel((s, d) => s === 'SPY' && d === PRIOR));
        assert.equal(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
        restoreLocalState(initial);
      }
    });
  });

  for (const [method, reason, preserved] of [
    ['writeLatest', 'LATEST_WRITE_UNCONFIRMED', null],
    ['appendToHistory', 'HISTORY_APPEND_UNCONFIRMED', false],
    ['writeMeta', 'METADATA_WRITE_UNCONFIRMED', false],
  ] as const) {
    it(`reports the last confirmed write when ${method} throws without retry or repair`, async t => {
      const { LocalFileAdapter } = await import('../persistence');
      const { getGhostRegimeToday } = await import('../engine');
      writeFileSync(HISTORY_PATH, JSON.stringify(baseRow(PRIOR)) + '\n');
      let fetches = 0;
      defaultMarketDataProvider.getHistoricalPrices = async () => {
        fetches++;
        return fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
      };
      const fault = t.mock.method(LocalFileAdapter.prototype, method, async () => {
        throw new Error('private adapter detail');
      });
      const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
        getGhostRegimeToday(false, false, true)
      );
      assert.equal(fetches, 1);
      assert.equal(fault.mock.callCount(), 1);
      assert.equal(row.stale, true);
      assert.equal(row.stale_reason, reason);
      assert.equal(row.serve_metadata?.refresh_outcome, 'error_carry_forward_with_diagnostics');
      assert.strictEqual(row.serve_metadata?.persisted_snapshot_preserved, preserved);
      assert.ok(!JSON.stringify(row).includes('private adapter detail'));
      assert.equal(readLatest()?.date, method === 'writeLatest' ? PRIOR : TARGET);
      assert.deepEqual(readHistory().map(r => r.date),
        method === 'writeMeta' ? [PRIOR, TARGET] : [PRIOR]);
    });
  }

  it('reports a cold-start history failure without inventing a prior snapshot', async t => {
    const { LocalFileAdapter } = await import('../persistence');
    const { getGhostRegimeToday } = await import('../engine');
    unlinkSync(LATEST_PATH);
    defaultMarketDataProvider.getHistoricalPrices = async () => fullMandatoryAt(TARGET);
    t.mock.method(LocalFileAdapter.prototype, 'appendToHistory', async () => {
      throw new Error('private adapter detail');
    });
    await assert.rejects(
      withFrozenNow(RUN_AFTER_MONDAY, () => getGhostRegimeToday(false, false, true)),
      (err: Error & { diagnostics?: Record<string, unknown> }) =>
        err.message === 'GHOSTREGIME_NOT_READY' &&
        err.diagnostics?.stale_reason === 'HISTORY_APPEND_UNCONFIRMED'
    );
    assert.equal(readLatest()?.date, TARGET);
    assert.equal(readHistory().length, 0);
  });

  it('shadow rejection cannot change scheduled writes, output, allocations or fetch count', async t => {
    const old = process.env.GHOSTREGIME_WINDOW_SHADOW;
    const logs: string[] = [];
    t.mock.method(console, 'info', (msg: string) => {
      if (String(msg).includes('ghostregime_window_shadow_v1')) logs.push(msg);
    });
    const { getGhostRegimeToday } = await import('../engine');
    let calls = 0;
    // Existing fixture uses calendar days for ETFs. Shadow should disagree.
    defaultMarketDataProvider.getHistoricalPrices = async () => { calls++; return fullMandatoryAt(TARGET); };
    const run = () => withFrozenNow(RUN_AFTER_MONDAY, () => getGhostRegimeToday(false, false, true));
    try {
      delete process.env.GHOSTREGIME_WINDOW_SHADOW;
      const initial = captureLocalState();
      const baseline = await run();
      const saved = captureLocalState();
      assert.equal(calls, 1);
      assert.equal(logs.length, 0);
      restoreLocalState(initial);
      process.env.GHOSTREGIME_WINDOW_SHADOW = 'true';
      const observed = await run();
      const published = baseline.serve_metadata?.refresh_outcome === 'scheduled_recomputed_and_persisted';
      assert.deepStrictEqual(observed, baseline);
      assert.deepStrictEqual(captureLocalState(), saved);
      assert.equal(calls, 2);
      assert.equal(logs.length, 1);
      assert.equal(JSON.parse(logs[0]).status, 'blocked');
      assert.equal(JSON.parse(logs[0]).writesCompleted, published);
      writeFileSync(LATEST_PATH, JSON.stringify(baseRow(TARGET)));
      await run(); // Current tip should skip both fetch and inspection.
      assert.equal(calls, 2);
      assert.equal(logs.length, 1);
    } finally {
      if (old === undefined) delete process.env.GHOSTREGIME_WINDOW_SHADOW;
      else process.env.GHOSTREGIME_WINDOW_SHADOW = old;
    }
  });

  it('shadow receipt for missing data cannot override stale carry forward', async t => {
    const old = process.env.GHOSTREGIME_WINDOW_SHADOW;
    const logs: string[] = [];
    t.mock.method(console, 'info', (msg: string) => {
      if (String(msg).includes('ghostregime_window_shadow_v1')) logs.push(msg);
    });
    let calls = 0;
    defaultMarketDataProvider.getHistoricalPrices = async () => {
      calls++;
      return fullMandatoryAt(TARGET).filter(r => r.symbol !== 'GLD' || marketPointDateKey(r.date) !== TARGET);
    };
    const before = captureLocalState();
    try {
      process.env.GHOSTREGIME_WINDOW_SHADOW = 'true';
      const { getGhostRegimeToday } = await import('../engine');
      const row = await withFrozenNow(RUN_AFTER_MONDAY, () => getGhostRegimeToday(false, false, true));
      assert.equal(row.stale, true);
      assert.equal(row.date, PRIOR);
      assert.equal(calls, 1);
      assert.deepStrictEqual(captureLocalState(), before);
      assert.equal(logs.length, 1);
      assert.equal(JSON.parse(logs[0]).writesCompleted, false);
      assert.equal(JSON.parse(logs[0]).status, 'blocked');
    } finally {
      if (old === undefined) delete process.env.GHOSTREGIME_WINDOW_SHADOW;
      else process.env.GHOSTREGIME_WINDOW_SHADOW = old;
    }
  });

  it('preserves the prior snapshot when 412 ETF rows include tomorrow but omit the target', async () => {
    const etfs = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
    const md = fullMandatoryAt(TARGET, 412).filter(r =>
      !etfs.includes(r.symbol) || marketPointDateKey(r.date) !== TARGET);
    for (const symbol of etfs) md.push(point(symbol, '2026-06-16T14:30:00Z', 101));
    defaultMarketDataProvider.getHistoricalPrices = async () => md;
    const { getGhostRegimeToday } = await import('../engine');
    const beforeLatest = readFileSync(LATEST_PATH);
    const row = await withFrozenNow(new Date('2026-06-16T15:36:00Z'), () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.equal(row.stale_reason, 'TARGET_SESSION_INCOMPLETE');
    assert.deepEqual(row.missing_core_symbols, etfs.sort());
    assert.equal(row.serve_metadata?.persisted_snapshot_preserved, true);
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.equal(readHistory().length, 0);
  });

  it('complete mixed-timestamp data publishes target once with matching latest/history', async () => {
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    let requestedTarget: string | undefined;
    defaultMarketDataProvider.getHistoricalPrices = async (_symbols, _start, _end, session) => {
      requestedTarget = session;
      return md;
    };

    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );

    assert.strictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.strictEqual(requestedTarget, TARGET);
    assert.strictEqual(row.date, TARGET);
    assert.strictEqual(row.run_date_utc, '2026-06-16');
    assert.strictEqual(row.serve_metadata?.run_date_utc, '2026-06-16');
    assert.strictEqual(row.serve_metadata?.market_snapshot_lag_days, 1);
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
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const { getGhostRegimeToday } = await import('../engine');

    // First publication establishes the computed regime/allocation fingerprint.
    const first = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(first.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.strictEqual(first.date, TARGET);

    // Reset tip to prior session while copying the *exact* computed regime/allocations.
    writeFileSync(
      LATEST_PATH,
      JSON.stringify(
        baseRow(PRIOR, {
          regime: first.regime,
          risk_regime: first.risk_regime,
          stocks_actual: first.stocks_actual,
          gold_actual: first.gold_actual,
          btc_actual: first.btc_actual,
          cash: first.cash,
          stocks_target: first.stocks_target,
          gold_target: first.gold_target,
          btc_target: first.btc_target,
        })
      ),
      'utf-8'
    );
    if (existsSync(HISTORY_PATH)) unlinkSync(HISTORY_PATH);

    const priorTip = readLatest()!;
    assert.strictEqual(priorTip.date, PRIOR);
    assert.strictEqual(priorTip.regime, first.regime);
    assert.strictEqual(priorTip.stocks_actual, first.stocks_actual);
    assert.strictEqual(priorTip.gold_actual, first.gold_actual);
    assert.strictEqual(priorTip.btc_actual, first.btc_actual);
    assert.strictEqual(priorTip.cash, first.cash);

    const second = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(second.date, TARGET);
    assert.strictEqual(second.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    // Explicit: previous tip and new session row share regime/allocation values.
    assert.strictEqual(second.regime, priorTip.regime);
    assert.strictEqual(second.stocks_actual, priorTip.stocks_actual);
    assert.strictEqual(second.gold_actual, priorTip.gold_actual);
    assert.strictEqual(second.btc_actual, priorTip.btc_actual);
    assert.strictEqual(second.cash, priorTip.cash);
    assert.notStrictEqual(second.date, priorTip.date);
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

  it('invalid mandatory observation date alongside valid data fails closed', async () => {
    let md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    md.push({
      symbol: MARKET_SYMBOLS.SPY,
      date: new Date(Number.NaN),
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 0,
      returns: 0,
    });
    // Also include a valid later-session bar (must not be treated as the failure mode).
    md.push(point(MARKET_SYMBOLS.SPY, '2026-06-16T14:30:00.000Z', 130));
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

  it('history containing a newer date than the candidate blocks publication', async () => {
    writeFileSync(
      HISTORY_PATH,
      `${JSON.stringify(baseRow(PRIOR))}\n${JSON.stringify(baseRow('2026-06-16'))}\n`,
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
    assert.notStrictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.ok(
      String(row.serve_metadata?.persist_rejected_reason ?? '').startsWith('history_newer_date:') ||
        row.serve_metadata?.persisted_snapshot_preserved === true
    );
    assert.ok(readFileSync(LATEST_PATH).equals(beforeLatest));
    assert.ok(readFileSync(HISTORY_PATH).equals(beforeHistory));
  });

  it('failed initial scheduled latest strict read fails closed without fetch', async () => {
    writeFileSync(LATEST_PATH, '{broken-tip', 'utf-8');
    let fetched = false;
    defaultMarketDataProvider.getHistoricalPrices = (async () => {
      fetched = true;
      return [];
    }) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const { getGhostRegimeToday } = await import('../engine');
    await assert.rejects(
      () => withFrozenNow(RUN_AFTER_MONDAY, () => getGhostRegimeToday(false, false, true)),
      (err: Error & { diagnostics?: Record<string, unknown> }) => {
        assert.strictEqual(err.message, 'GHOSTREGIME_NOT_READY');
        assert.strictEqual(err.diagnostics?.stale_reason, 'STORAGE_LATEST_READ_FAILED');
        return true;
      }
    );
    assert.strictEqual(fetched, false);
    assert.strictEqual(readHistory().length, 0);
  });

  it('failed pre-persist latest strict read blocks publication', async () => {
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => {
      // Corrupt tip after initial strict read so pre-persist strict parse fails.
      writeFileSync(LATEST_PATH, '{not-json', 'utf-8');
      return md;
    }) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.notStrictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    assert.ok(
      String(row.serve_metadata?.persist_rejected_reason ?? '').startsWith('storage_latest_read_failed:')
    );
    assert.strictEqual(readHistory().length, 0);
    // Tip remains the corrupted bytes — publication did not overwrite with a new snapshot.
    assert.strictEqual(readFileSync(LATEST_PATH, 'utf-8'), '{not-json');
  });

  it('successful normal append preserves prior historical rows and matching identities', async () => {
    writeFileSync(HISTORY_PATH, `${JSON.stringify(baseRow(PRIOR))}\n`, 'utf-8');
    const md = fullMandatoryAt(TARGET, 420, 'T00:00:00.000Z');
    defaultMarketDataProvider.getHistoricalPrices = (async () => md) as typeof defaultMarketDataProvider.getHistoricalPrices;
    const { getGhostRegimeToday } = await import('../engine');
    const row = await withFrozenNow(RUN_AFTER_MONDAY, () =>
      getGhostRegimeToday(false, false, true)
    );
    assert.strictEqual(row.serve_metadata?.refresh_outcome, 'scheduled_recomputed_and_persisted');
    const history = readHistory();
    assert.strictEqual(history.length, 2);
    assert.strictEqual(history[0].date, PRIOR);
    assert.strictEqual(history[1].date, TARGET);
    const latest = readLatest()!;
    assert.strictEqual(history[1].row_computed_at_utc, latest.row_computed_at_utc);
    assert.strictEqual(history[1].row_build_commit, latest.row_build_commit);
    assert.strictEqual(history[1].row_engine_version, latest.row_engine_version);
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
