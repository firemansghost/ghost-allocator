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
