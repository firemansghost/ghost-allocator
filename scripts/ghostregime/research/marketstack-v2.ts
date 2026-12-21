/** Offline EOD qualification. No credentials, network, storage or runtime imports of this file. */
import { isMarketstackEtfFallbackSymbol } from '../../../lib/ghostregime/marketstackEod';
import { evaluateMarketstackFallbackAllowed } from '../../../lib/ghostregime/marketstackGuard';
import { isValidRequiredPrice } from '../../../lib/ghostregime/targetSession';
import { addCalendarDaysIso, isUsEquityTradingSession } from '../../../lib/ghostregime/usEquityCalendar';

type Window = Readonly<{ symbol: string; exchange: string; first: string; target: string }>;

function expectedDays({ symbol, exchange, first, target }: Window) {
  if (!isMarketstackEtfFallbackSymbol(symbol) || typeof exchange !== 'string' ||
      !/^[A-Z0-9]{4}$/.test(exchange)) throw new Error('INVALID_IDENTITY');
  if (!isUsEquityTradingSession(first) || !isUsEquityTradingSession(target) || first > target) {
    throw new Error('INVALID_WINDOW');
  }
  const days: string[] = [];
  for (let day = first; day <= target; day = addCalendarDaysIso(day, 1)) {
    if (isUsEquityTradingSession(day)) days.push(day);
  }
  if (days.length > 1000) throw new Error('PAGE_LIMIT');
  return days;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_OBJECT');
  return value as Record<string, unknown>;
}

/** Strict candidate schema. EOD date labels are not publication or execution times. */
export function parseV2Eod(window: Window, body: unknown) {
  const days = expectedDays(window);
  const response = record(body);
  if ('error' in response || !Array.isArray(response.data)) throw new Error('INVALID_RESPONSE');
  const page = record(response.pagination);
  if (page.offset !== 0 || page.limit !== days.length || page.total !== days.length ||
      page.count !== days.length || response.data.length !== days.length) {
    throw new Error('INCOMPLETE_PAGE');
  }
  const byDay = new Map<string, number>();
  for (const item of response.data) {
    const row = record(item);
    if (row.symbol !== window.symbol || row.exchange !== window.exchange || row.price_currency !== 'usd' &&
        row.price_currency !== 'USD') throw new Error('WRONG_SERIES');
    if (typeof row.date !== 'string' ||
        !/^\d{4}-\d\d-\d\dT00:00:00(?:\.000)?(?:Z|\+00:?00)$/.test(row.date)) {
      throw new Error('INVALID_DATE_LABEL');
    }
    const day = row.date.slice(0, 10);
    if (byDay.has(day)) throw new Error('DUPLICATE_SESSION');
    if (typeof row.close !== 'number' || !isValidRequiredPrice(row.close)) throw new Error('INVALID_CLOSE');
    byDay.set(day, row.close);
  }
  return days.map(session => {
    const close = byDay.get(session);
    if (close === undefined) throw new Error('SESSION_MISMATCH');
    return { session, symbol: window.symbol, exchange: window.exchange, close };
  });
}

type Usage = Readonly<{
  cycle: string;
  target: string;
  accountUsed: number;
  regimeUsed: number;
  reservedSymbols: readonly string[];
  reconciled: boolean;
}>;

/** One local simulation for one billing cycle and target. Never authorizes actual spending. */
export function simulateV2Budget(usage: Usage, expectedCycle: string) {
  if (!usage || usage.reconciled !== true || typeof expectedCycle !== 'string' || !expectedCycle.trim() ||
      usage.cycle !== expectedCycle || !isUsEquityTradingSession(usage.target) ||
      !Array.isArray(usage.reservedSymbols) || usage.reservedSymbols.some(s => !isMarketstackEtfFallbackSymbol(s)) ||
      new Set(usage.reservedSymbols).size !== usage.reservedSymbols.length ||
      ![usage.accountUsed, usage.regimeUsed].every(n => Number.isSafeInteger(n) && n >= 0) ||
      usage.regimeUsed > usage.accountUsed || usage.regimeUsed < usage.reservedSymbols.length) {
    throw new Error('UNRECONCILED_USAGE');
  }
  const reserved = new Set(usage.reservedSymbols);
  const target = usage.target;
  let { accountUsed, regimeUsed } = usage;
  return {
    reserve(window: Window, simulatedEnv: NodeJS.ProcessEnv) {
      if (!simulatedEnv || !evaluateMarketstackFallbackAllowed(simulatedEnv).allowed) {
        throw new Error('GUARD_BLOCKED');
      }
      if (window.target !== target) throw new Error('TARGET_MISMATCH');
      const limit = expectedDays(window).length;
      if (reserved.has(window.symbol)) throw new Error('RETRY_BLOCKED');
      if (reserved.size >= 8 || regimeUsed >= 200 || accountUsed >= 8000) throw new Error('QUOTA_BLOCKED');
      reserved.add(window.symbol);
      accountUsed++;
      regimeUsed++;
      return { simulationOnly: true, path: '/v2/eod',
        params: { symbols: window.symbol, date_from: window.first, date_to: target, limit, offset: 0, sort: 'ASC' },
        accountUsed, regimeUsed, targetUsed: reserved.size };
    },
  };
}

/** All-or-none plan on a disposable copy. No durable or account-wide lock. */
export function simulateV2Batch(
  usage: Usage, cycle: string, windows: readonly Window[], simulatedEnv: NodeJS.ProcessEnv
) {
  const budget = simulateV2Budget(usage, cycle);
  if (!windows.length || windows.length > 8 || usage.reservedSymbols.length) throw new Error('BATCH_BLOCKED');
  return Array.from(windows, window => budget.reserve(window, simulatedEnv));
}

/** A positive sample is an upper bound on first availability. Never infer
 * availability from an EOD date or from an unobserved scheduled poll.
 */
export function assessV2Observation(window: Window, body: unknown, receivedUtc: string, cutoffUtc: string) {
  const instant = (s: string) => {
    const t = Date.parse(s);
    if (!Number.isFinite(t) || new Date(t).toISOString() !== s ||
        t < Date.parse(window.target) + 86400000) throw new Error('INVALID_OBSERVATION_TIME');
    return t;
  };
  const received = instant(receivedUtc);
  const cutoff = instant(cutoffUtc);
  const rows = parseV2Eod(window, body);
  return { symbol: window.symbol, target: window.target, count: rows.length, receivedUtc, cutoffUtc,
    evidence: received <= cutoff ? 'observed_by_cutoff' : 'unknown_at_cutoff' };
}
