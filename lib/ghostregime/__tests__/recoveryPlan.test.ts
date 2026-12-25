import { inspectBtc, studyBtcRecovery } from '../../../scripts/ghostregime/research/btc-integrity';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { planRecovery, type RecoveryInput } from '../../../scripts/ghostregime/research/recovery-plan';
import { TARGET_SESSION_MANDATORY_SYMBOLS as required } from '../targetSession';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';

const target = '2026-12-23';
const etfs = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
function sample(missing: string[] = etfs): RecoveryInput {
  return {
    target, vintage: 'fixture', evidence: required.map(symbol => ({
      symbol, target, vintage: 'fixture', state: missing.includes(symbol) ? 'missing_target' : 'complete',
      freeExhausted: true, verifiedExchange: 'TEST',
    })),
    rightsVerified: true, isolatedBudget: true, cycle: 'fixture',
    usage: { cycle: 'fixture', target, accountUsed: 7992, regimeUsed: 192,
      reservedSymbols: [], reconciled: true },
    simulatedEnv: { NODE_ENV: 'production', ALLOW_MARKETSTACK_FALLBACK: 'true' },
  };
}
const input = sample();
const change = (symbol: string, patch: Partial<RecoveryInput['evidence'][number]>) => ({
  ...input, evidence: input.evidence.map(e => e.symbol === symbol ? { ...e, ...patch } : e),
});
function blocked(x: RecoveryInput, reason: string) {
  assert.deepEqual(planRecovery(x), { simulationOnly: true, reason, symbols: [], attempts: 0 });
}

for (const symbol of ['BTC-USD', 'VIX', 'PDBC']) {
  it(symbol + ' blocks even eight ETF misses before budget evaluation', () => {
    blocked({ ...sample([...etfs, symbol]), get usage(): RecoveryInput['usage'] {
      throw Error('unexpected budget access');
    } }, 'non_etf_blocker');
  });
}

it('complete panel never proposes requests', () => blocked(sample([]), 'complete'));
it('plans only missing symbols in stable order without mutating counters', () => {
  const x = sample(['GLD', 'SPY']);
  const before = JSON.stringify(x);
  const expected = { simulationOnly: true, reason: 'study_candidate', symbols: ['SPY', 'GLD'], attempts: 2 };
  assert.deepEqual(planRecovery(x), expected);
  assert.deepEqual(planRecovery({ ...x, evidence: [...x.evidence].reverse() }), expected);
  assert.equal(JSON.stringify(x), before);
  assert.equal(planRecovery(input).attempts, 8);
});
it('never confuses an active gap or invalid batch with a late target', () => {
  blocked(change('SPY', { state: 'interior_gap' }), 'interior_gap');
  for (const state of ['invalid', 'unknown'] as const) blocked(change('TIP', { state }), 'review_input');
  blocked(change('GLD', { freeExhausted: false }), 'free_unresolved');
});
it('rejects mixed dates, mixed vintages, duplicate, missing and unknown lanes', () => {
  for (const patch of [{ target: '2026-12-22' }, { vintage: 'other' }, { symbol: 'TIP' }, { symbol: 'QQQ' }]) {
    blocked(change('SPY', patch), 'invalid_evidence');
  }
  blocked({ ...input, evidence: input.evidence.slice(1) }, 'invalid_evidence');
  blocked({ ...input, target: '2026-12-25' }, 'invalid_evidence');
});
it('requires independent controls', () => {
  blocked(change('SPY', { verifiedExchange: undefined }), 'unverified_controls');
  blocked({ ...input, rightsVerified: false }, 'unverified_controls');
  blocked({ ...input, isolatedBudget: false }, 'unverified_controls');
});
it('respects account, cycle, existing reservations, target, environment and full batch limits', () => {
  for (const patch of [{ regimeUsed: 193 }, { accountUsed: 7993 }, { reconciled: false },
    { cycle: 'other' }, { target: '2026-12-22' }, { reservedSymbols: ['TIP'] }]) {
    blocked({ ...input, usage: { ...input.usage, ...patch } }, 'budget_blocked');
  }
  blocked({ ...input, simulatedEnv: { NODE_ENV: 'production' } }, 'budget_blocked');
});


const day = 86400;
const end = Date.parse(target + 'T00:00:00Z') / 1000;
const cutoff = end + day;
function fixture(skip: number[] = [], size = 402) {
  const offsets = Array.from({ length: size + 1 }, (_, i) => i - 1).filter(i => !skip.includes(i));
  const timestamp = offsets.map(i => end - i * day);
  const close: unknown[] = offsets.map(i => 100 + i % 7);
  const meta = { symbol: 'BTC-USD', currency: 'USD', instrumentType: 'CRYPTOCURRENCY',
    dataGranularity: '1d', gmtoffset: 0, exchangeTimezoneName: 'UTC' };
  const result = { meta, timestamp, indicators: { quote: [{ close }] } };
  return { raw: { chart: { error: null, result: [result] } }, timestamp, close, meta };
}

it('accepts exactly 400 completed days in descending order and excludes the open day', () => {
  const { raw } = fixture([], 400);
  const before = JSON.stringify(raw);
  const { btc, plan } = studyBtcRecovery(input, raw, cutoff);
  assert.deepEqual(btc, { state: 'complete', reason: 'covered', eligible: 400, excluded: 1, warnings: [] });
  assert.equal(plan.attempts, 8);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(inspectBtc(raw, target, cutoff - 1).reason, 'cutoff');
  assert.equal(inspectBtc(raw, target, cutoff * 1000).reason, 'cutoff');
  assert.equal(inspectBtc(raw, '2026-02-30', cutoff).reason, 'target');
});

for (const [offset, state] of [[0, 'missing_target'], [1, 'interior_gap'], [3, 'interior_gap'],
  [251, 'interior_gap'], [252, 'complete'], [300, 'complete']] as const) {
  it('classifies BTC omission at calendar offset ' + offset, () => {
    const { btc, plan } = studyBtcRecovery(input, fixture([offset]).raw, cutoff);
    assert.equal(btc.state, state);
    assert.deepEqual(btc.warnings, offset >= 252 ? ['older_gap'] : []);
    assert.equal(plan.attempts, offset >= 252 ? 8 : 0);
    if (offset < 252) assert.equal(plan.reason, 'non_etf_blocker');
  });
}

const defects: Record<string, (f: ReturnType<typeof fixture>) => void> = {
  symbol: f => { f.meta.symbol = 'ETH-USD'; },
  currency: f => { f.meta.currency = 'EUR'; },
  instrument: f => { f.meta.instrumentType = 'ETF'; },
  interval: f => { f.meta.dataGranularity = '1h'; },
  offset: f => { f.meta.gmtoffset = 3600; },
  timezone: f => { f.meta.exchangeTimezoneName = 'America/Chicago'; },
  multiple: f => f.raw.chart.result.push(f.raw.chart.result[0]),
  alignment: f => f.close.pop(),
  duplicate: f => { f.timestamp[2] = end; },
  duplicateLater: f => { f.timestamp[2] = cutoff; },
  timestamp: f => { f.timestamp[1]++; },
  milliseconds: f => { f.timestamp[1] *= 1000; },
  future: f => { f.timestamp[0] += day; },
  null: f => { f.close[1] = null; },
  zero: f => { f.close[1] = 0; },
  negative: f => { f.close[1] = -1; },
  string: f => { f.close[1] = '1'; },
  infinite: f => { f.close[1] = Infinity; },
  returnOverflow: f => { f.close[2] = Number.MIN_VALUE; },
  varianceOverflow: f => { f.close[1] = 1e200; },
};
for (const [name, mutate] of Object.entries(defects)) {
  it('blocks all ETF candidates on BTC defect ' + name, () => {
    const f = fixture();
    mutate(f);
    const { btc, plan } = studyBtcRecovery(input, f.raw, cutoff);
    assert.equal(btc.state, 'invalid');
    assert.equal(plan.reason, 'non_etf_blocker');
    assert.equal(plan.attempts, 0);
  });
}
it('rejects shallow or ambiguous records and retains panel checks', () => {
  assert.equal(inspectBtc(fixture([], 399).raw, target, cutoff).reason, 'depth');
  assert.equal(studyBtcRecovery(input, null, cutoff).plan.attempts, 0);
  const f = fixture();
  f.close.fill(1);
  assert.deepEqual(inspectBtc(f.raw, target, cutoff).warnings, ['zero_volatility']);
  assert.equal(studyBtcRecovery(change('BTC-USD', { vintage: 'other' }), f.raw, cutoff).plan.reason,
    'invalid_evidence');
});
