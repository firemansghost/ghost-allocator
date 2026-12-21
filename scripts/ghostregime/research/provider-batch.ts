/** Offline replay of one sequential capture. Accept normalized in-memory fixtures
 * only. No transport, credential lookup, persistence or live authorization. */
import { VAMS_MIN_OBSERVATIONS_AT_ASOF as size, VAMS_THRESHOLD_HIGH, VAMS_THRESHOLD_LOW } from '../../../lib/ghostregime/config';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../../../lib/ghostregime/marketstackEod';
import type { MarketDataPoint } from '../../../lib/ghostregime/types';
import { addCalendarDaysIso, isDateWithinCalendarCoverage, isUsEquityTradingSession } from '../../../lib/ghostregime/usEquityCalendar';
import { simulateV2Batch } from './marketstack-v2';
import { compareProviderPanels } from './provider-study';

const etfs = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
const btc = 'BTC-USD';
const controls = ['VIX', 'PDBC'];
const lanes = [
  ...[...etfs, ...controls, btc].map(symbol => ({ source: 'Yahoo', symbol })),
  { source: 'Kraken', symbol: btc },
  ...etfs.map(symbol => ({ source: 'Marketstack', symbol })),
];
type Usage = Parameters<typeof simulateV2Batch>[0];
type Packet = {
  source: string; symbol: string; basis: 'rawUSD' | 'index'; vintage: string;
  status: number; startMs: number; endMs: number;
  rows: readonly { day: string; close: number }[];
};

function ranges(target: string) {
  if (!isUsEquityTradingSession(target)) throw new Error('TARGET');
  const equity: string[] = [];
  for (let d = target; equity.length < size + 9; d = addCalendarDaysIso(d, -1)) {
    if (!isDateWithinCalendarCoverage(d)) throw new Error('COVERAGE');
    if (isUsEquityTradingSession(d)) equity.push(d);
  }
  equity.reverse();
  const targets = equity.slice(-10);
  const daily = [];
  for (let d = addCalendarDaysIso(targets[0], 1 - size); d <= target; d = addCalendarDaysIso(d, 1)) {
    if (!isDateWithinCalendarCoverage(d)) throw new Error('COVERAGE');
    daily.push(d);
  }
  return { equity, daily, targets };
}

function distance(score: number | null) {
  return score === null ? null : Math.min(Math.abs(score - VAMS_THRESHOLD_LOW), Math.abs(score - VAMS_THRESHOLD_HIGH));
}

function summarize(report: Awaited<ReturnType<typeof compareProviderPanels>>) {
  const { yahoo, marketstackOnly, krakenOnly, combined, differences, target } = report;
  const changed = (arm: typeof yahoo) => {
    const keys = Object.keys(yahoo.state) as (keyof typeof yahoo.state)[];
    const fields: string[] = keys.filter(key => yahoo.state[key] !== arm.state[key]);
    if (JSON.stringify(arm.coreVotes) !== JSON.stringify(yahoo.coreVotes)) fields.push('coreVotes');
    return fields;
  };
  return { target, changed: { marketstackOnly: changed(marketstackOnly), krakenOnly: changed(krakenOnly),
    combined: changed(combined) }, yahoo, marketstackOnly, krakenOnly, combined,
    differences: differences.map(d => ({ ...d, referenceDistance: distance(d.yahoo.vams),
      candidateDistance: distance(d.candidate.vams) })) };
}

/** Keep the instance for the entire simulation. No retries after any attempt.
 * Usage must include all prior account and regime commitments for this cycle
 * and every previously attempted Marketstack symbol for the target.
 */
export function offlineBatch(usage: Usage, cycle: string, vintage: string) {
  if (!vintage.trim()) throw new Error('VINTAGE');
  const target = usage.target;
  const { equity, daily, targets } = ranges(target);
  const windows = etfs.map(symbol => ({ symbol, first: equity[0], target,
    exchange: ['IEF', 'TLT'].includes(symbol) ? 'XNAS' : 'ARCX' }));
  const plans = simulateV2Batch(usage, cycle, windows, { NODE_ENV: 'production', ALLOW_MARKETSTACK_FALLBACK: 'true' });
  const reservation = plans[plans.length - 1];
  let started = false;
  return async (packets: readonly Packet[]) => {
    if (started) throw new Error('RETRY_BLOCKED');
    started = true;
    const attempts = { Yahoo: 0, Kraken: 0, Marketstack: 0 };
    const receipt = () => ({ simulationOnly: true, attempts: { ...attempts },
      accountReserved: reservation.accountUsed, regimeReserved: reservation.regimeUsed,
      targetReserved: reservation.targetUsed });
    const stop = (reason: string) => ({ ok: false as const, reason, receipt: receipt() });
    if (packets.length > lanes.length) return stop('EXTRA_PACKET');
    let last = 0;
    const series: MarketDataPoint[][] = [];
    for (const [i, lane] of lanes.entries()) {
      const packet = packets[i];
      if (!packet) return stop('MISSING_PACKET');
      attempts[lane.source as keyof typeof attempts]++;
      if (packet.source !== lane.source || packet.symbol !== lane.symbol ||
          packet.basis !== (lane.symbol === 'VIX' ? 'index' : 'rawUSD') ||
          packet.vintage !== vintage) return stop('IDENTITY');
      const { startMs, endMs, rows } = packet;
      if (![startMs, endMs].every(Number.isSafeInteger) || startMs < last || endMs < startMs ||
          endMs - startMs > 10000 || endMs > 240000) return stop('TIMING');
      last = endMs;
      if (packet.status !== 200) return stop('HTTP');
      const days = lane.symbol === btc ? daily : equity;
      if (!Array.isArray(rows) || rows.length !== days.length ||
          days.some((d, j) => rows[j]?.day !== d || !Number.isFinite(rows[j].close) || rows[j].close <= 0)) {
        return stop('HISTORY');
      }
      series.push(rows.map(r => ({ symbol: lane.symbol, date: new Date(r.day), close: r.close })));
    }

    const reports = [];
    for (const day of targets) {
      const panel = { yahoo: [] as MarketDataPoint[], controls: [] as MarketDataPoint[],
        marketstack: [] as MarketDataPoint[], kraken: [] as MarketDataPoint[] };
      for (const [i, { source, symbol }] of lanes.entries()) {
        const slot = source === 'Kraken' ? 'kraken' : source === 'Marketstack' ? 'marketstack'
          : controls.includes(symbol) ? 'controls' : 'yahoo';
        panel[slot].push(...series[i].filter(row => row.date.getTime() <= Date.parse(day)).slice(-size));
      }
      try {
        reports.push(summarize(await compareProviderPanels(day, panel)));
      } catch {
        return stop('MODEL_INPUT');
      }
    }
    return { ok: true as const, receipt: receipt(), reports };
  };
}
