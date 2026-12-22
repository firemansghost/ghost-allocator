/**
 * Target-session completeness — shared observation boundary with compute filters
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { MarketDataPoint } from '../types';
import { MARKET_SYMBOLS } from '../config';
import {
  TARGET_SESSION_MANDATORY_SYMBOLS,
  filterMarketDataOnOrBeforeSession,
  formatTargetSessionDate,
  hasObservationOnSession,
  marketPointDateKey,
  resolveTargetSessionObservation,
  targetSessionInclusiveEnd,
  validateTargetSessionCompleteness,
} from '../targetSession';
import { calculateTR, getDataForSymbol } from '../dataWindows';

it('keeps both UTC session boundaries on the same key across host timezones', () => {
  const original = process.env.TZ;
  try {
    for (const zone of ['America/Chicago', 'Asia/Tokyo', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      for (const key of ['2026-03-09', '2026-11-02', '2026-12-31']) {
        assert.equal(formatTargetSessionDate(new Date(key + 'T00:00:00Z')), key, zone);
        assert.equal(formatTargetSessionDate(targetSessionInclusiveEnd(key)), key, zone);
      }
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

function point(symbol: string, isoInstant: string, close = 100): MarketDataPoint {
  return {
    symbol,
    date: new Date(isoInstant),
    open: close,
    high: close,
    low: close,
    close,
    volume: 0,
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
    out.push(point(symbol, instant, 100 + (count - i) * 0.01));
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
    md = md.concat(seriesEndingAt(symbol, session, obs, timeSuffix));
  }
  return md;
}

describe('observation boundary', () => {
  const target = '2026-12-01';

  it('inclusive end includes afternoon UTC target-day bars and excludes next day', () => {
    const end = targetSessionInclusiveEnd(target);
    const afternoon = new Date('2026-12-01T14:30:00.000Z');
    const nextMidnight = new Date('2026-12-02T00:00:00.000Z');
    assert.ok(afternoon.getTime() <= end.getTime());
    assert.ok(nextMidnight.getTime() > end.getTime());
  });

  it('accepts midnight and after-noon target observations', () => {
    for (const suffix of ['T00:00:00.000Z', 'T14:30:00.000Z'] as const) {
      const md = fullMandatoryAt(target, 420, suffix);
      const r = validateTargetSessionCompleteness({
        marketData: md,
        targetSessionDate: target,
        latestPersistedDate: '2026-11-28',
      });
      assert.strictEqual(r.ok, true, suffix);
      const spy = resolveTargetSessionObservation(md, MARKET_SYMBOLS.SPY, target);
      assert.ok(spy.ok);
      assert.ok(spy.ok && spy.point.date.getTime() <= targetSessionInclusiveEnd(target).getTime());
    }
  });

  it('mixed provider timestamps: Stooq midnight + Yahoo afternoon on target', () => {
    let md = fullMandatoryAt(target, 420, 'T00:00:00.000Z');
    // Replace SPY target bar with Yahoo-like afternoon timestamp
    md = md.filter(
      (p) => !(p.symbol === MARKET_SYMBOLS.SPY && marketPointDateKey(p.date) === target)
    );
    md.push(point(MARKET_SYMBOLS.SPY, '2026-12-01T14:30:00.000Z', 111));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, true);
    const bounded = filterMarketDataOnOrBeforeSession(md, target);
    const spy = getDataForSymbol(bounded, MARKET_SYMBOLS.SPY);
    const last = spy[spy.length - 1];
    assert.strictEqual(marketPointDateKey(last.date), target);
    assert.strictEqual(last.close, 111);
    // Prove calculateTR consumes the afternoon target bar under inclusive end
    const tr = calculateTR(spy, 2, targetSessionInclusiveEnd(target));
    assert.ok(Number.isFinite(tr));
  });

  it('later-session observations are present but excluded from target computation window', () => {
    let md = fullMandatoryAt(target, 420, 'T14:30:00.000Z');
    md.push(point(MARKET_SYMBOLS.SPY, '2026-12-02T14:30:00.000Z', 999));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, true);
    const bounded = filterMarketDataOnOrBeforeSession(md, target);
    assert.ok(!bounded.some((p) => p.close === 999));
    assert.ok(hasObservationOnSession(md, MARKET_SYMBOLS.SPY, target));
  });

  it('missing target observation despite later data fails', () => {
    let md = fullMandatoryAt('2026-11-28', 420);
    for (const symbol of TARGET_SESSION_MANDATORY_SYMBOLS) {
      if (symbol === MARKET_SYMBOLS.SPY) {
        md.push(point(symbol, '2026-12-02T14:30:00.000Z', 120));
        continue;
      }
      md.push(point(symbol, '2026-12-01T14:30:00.000Z', 120));
    }
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-26',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'missing_session_observation');
    assert.ok(r.missingSymbols.includes(MARKET_SYMBOLS.SPY));
  });

  it('disagreeing duplicates on target day fail', () => {
    let md = fullMandatoryAt(target, 420, 'T00:00:00.000Z');
    md.push(point(MARKET_SYMBOLS.SPY, '2026-12-01T14:30:00.000Z', 200));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'duplicate_session_observation');
  });

  it('equal-close duplicate observations on target day fail', () => {
    let md = fullMandatoryAt(target, 420, 'T00:00:00.000Z');
    const spyTarget = md.find(
      (p) => p.symbol === MARKET_SYMBOLS.SPY && marketPointDateKey(p.date) === target
    );
    assert.ok(spyTarget);
    md.push(point(MARKET_SYMBOLS.SPY, '2026-12-01T18:00:00.000Z', spyTarget!.close));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'duplicate_session_observation');
  });

  it('invalid non-positive target price fails closed', () => {
    let md = fullMandatoryAt(target, 420, 'T14:30:00.000Z');
    md = md.filter(
      (p) => !(p.symbol === MARKET_SYMBOLS.SPY && marketPointDateKey(p.date) === target)
    );
    md.push(point(MARKET_SYMBOLS.SPY, '2026-12-01T14:30:00.000Z', 0));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'invalid_session_observation');
  });

  it('invalid mandatory date fails closed before bound filter drops it', () => {
    let md = fullMandatoryAt(target, 420, 'T14:30:00.000Z');
    md.push({
      symbol: MARKET_SYMBOLS.SPY,
      date: new Date(Number.NaN),
      open: 1,
      high: 1,
      low: 1,
      close: 110,
      volume: 0,
    });
    // Valid later-session observation must remain excludable, not the failure reason.
    md.push(point(MARKET_SYMBOLS.SPY, '2026-12-02T14:30:00.000Z', 120));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'invalid_history_observation');
    assert.ok(r.detail?.includes('invalid_date'));
  });

  it('duplicate historical session keys cannot satisfy window sufficiency', () => {
    let md = fullMandatoryAt(target, 420, 'T14:30:00.000Z');
    // Duplicate an interior history key (not the target) for SPY.
    md.push(point(MARKET_SYMBOLS.SPY, '2026-11-15T00:00:00.000Z', 105));
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'duplicate_history_observation');
  });

  it('insufficient history fails', () => {
    const md = fullMandatoryAt(target, 30, 'T14:30:00.000Z');
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-28',
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'insufficient_history');
  });

  it('duplicate valid tip rejected unless same-date recovery allowed', () => {
    const md = fullMandatoryAt(target, 420, 'T14:30:00.000Z');
    const blocked = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: target,
      allowSameDateRecovery: false,
    });
    assert.strictEqual(blocked.reason, 'duplicate_or_not_newer');
    const allowed = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: target,
      allowSameDateRecovery: true,
    });
    assert.strictEqual(allowed.ok, true);
  });

  it('unchanged allocations still allow a new session observation', () => {
    const md = fullMandatoryAt(target, 420, 'T14:30:00.000Z');
    const r = validateTargetSessionCompleteness({
      marketData: md,
      targetSessionDate: target,
      latestPersistedDate: '2026-11-30',
    });
    assert.strictEqual(r.ok, true);
  });

  it('midnight-only fixtures: noon vs inclusive-end consume identical closes for TR', () => {
    const md = fullMandatoryAt(target, 50, 'T00:00:00.000Z');
    const spy = getDataForSymbol(md, MARKET_SYMBOLS.SPY);
    const noon = new Date(`${target}T12:00:00.000Z`);
    const eod = targetSessionInclusiveEnd(target);
    assert.strictEqual(calculateTR(spy, 21, noon), calculateTR(spy, 21, eod));
  });
});
