/**
 * Target-session completeness + publication safeguards
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { MarketDataPoint } from '../types';
import { MARKET_SYMBOLS } from '../config';
import {
  TARGET_SESSION_MANDATORY_SYMBOLS,
  hasObservationOnSession,
  validateTargetSessionCompleteness,
} from '../targetSession';

function point(symbol: string, dateStr: string, close = 100): MarketDataPoint {
  return {
    symbol,
    date: new Date(`${dateStr}T00:00:00.000Z`),
    open: close,
    high: close,
    low: close,
    close,
    volume: 0,
  };
}

function series(symbol: string, endDate: string, count: number): MarketDataPoint[] {
  const end = new Date(`${endDate}T00:00:00.000Z`);
  const out: MarketDataPoint[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(end.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().split('T')[0];
    out.push(point(symbol, key, 100 + (count - i) * 0.01));
  }
  return out;
}

function fullMandatoryAt(session: string, obs = 420): MarketDataPoint[] {
  let md: MarketDataPoint[] = [];
  for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
    md = md.concat(series(symbol, session, obs));
  }
  return md;
}

describe('validateTargetSessionCompleteness', () => {
  const target = '2026-12-01';

  it('accepts complete mandatory observations for the target session', () => {
    const md = fullMandatoryAt(target);
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.candidateAsofDate, target);
  });

  it('flags required input missing target-session observation', () => {
    const md = fullMandatoryAt(target).filter(
      (p) => !(p.symbol === MARKET_SYMBOLS.SPY && p.date.toISOString().startsWith(target))
    );
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'missing_session_observation');
    assert.ok(r.missingSymbols.includes(MARKET_SYMBOLS.SPY));
  });

  it('flags lagging provider (candidate as-of behind target)', () => {
    // All symbols end on prior session except we remove target bars entirely for HYG
    let md = fullMandatoryAt('2026-11-28');
    // Add target bars for all but HYG
    for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
      if (symbol === MARKET_SYMBOLS.HYG) continue;
      md.push(point(symbol, target));
    }
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-26',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'missing_session_observation');
    assert.ok(r.missingSymbols.includes(MARKET_SYMBOLS.HYG));
  });

  it('rejects future-dated or mismatched candidate relative to target', () => {
    // Build data whose min latest across core is prior day while all mandatory still have target bars
    // Impossible if all have target — simulate by making one core symbol only have future bar without target.
    // Use missing target for TIP and a later bar only.
    let md = fullMandatoryAt('2026-11-28');
    for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
      if (symbol === MARKET_SYMBOLS.TIP) {
        md.push(point(symbol, '2026-12-02'));
        continue;
      }
      md.push(point(symbol, target));
    }
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.ok(
      r.reason === 'missing_session_observation' || r.reason === 'future_or_mismatched_candidate'
    );
  });

  it('rejects duplicate / older candidate that would not advance tip', () => {
    const md = fullMandatoryAt(target);
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: target,
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'duplicate_or_not_newer');
  });

  it('rejects as-of regression when persisted tip is after target', () => {
    const md = fullMandatoryAt(target);
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-12-02',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'asof_regression');
  });

  it('unchanged allocations still allow a new session observation (validation independent of regime)', () => {
    const md = fullMandatoryAt(target);
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-30',
    });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(hasObservationOnSession(md, MARKET_SYMBOLS.SPY, target), true);
  });

  it('flags insufficient history windows', () => {
    const md = fullMandatoryAt(target, 30);
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'insufficient_history');
  });
});
