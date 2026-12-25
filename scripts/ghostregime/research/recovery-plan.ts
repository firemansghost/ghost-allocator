/** Offline triage of already classified evidence. Never a provider or publication gate. */
import { TARGET_SESSION_MANDATORY_SYMBOLS } from '../../../lib/ghostregime/targetSession';
import { isMarketstackEtfFallbackSymbol } from '../../../lib/ghostregime/marketstackEod';
import { isUsEquityTradingSession } from '../../../lib/ghostregime/usEquityCalendar';
import { studyCalendar } from '../../../lib/ghostregime/studyCalendar';
import { simulateV2Batch } from './marketstack-v2';

type Evidence = Readonly<{
  symbol: string;
  target: string;
  vintage: string;
  state: 'complete' | 'missing_target' | 'interior_gap' | 'invalid' | 'unknown';
  // Required only for a missing ETF after both free routes have been checked.
  freeExhausted?: boolean;
  verifiedExchange?: string;
}>;

export type RecoveryInput = Readonly<{
  target: string;
  vintage: string;
  evidence: readonly Evidence[];
  cycle: string;
  usage: Parameters<typeof simulateV2Batch>[0];
  rightsVerified: boolean;
  isolatedBudget: boolean;
  simulatedEnv: Parameters<typeof simulateV2Batch>[3];
}>;

type Reason = 'invalid_evidence' | 'non_etf_blocker' | 'review_input' | 'interior_gap' |
  'complete' | 'free_unresolved' | 'unverified_controls' | 'budget_blocked' | 'study_candidate';

function result(reason: Reason, symbols: string[] = []) {
  return { simulationOnly: true as const, reason, symbols, attempts: symbols.length };
}

/** One target and one evidence vintage. A candidate lists whole histories for study only. */
export function planRecovery(input: RecoveryInput) {
  const { target, vintage, evidence } = input;
  const mandatory = TARGET_SESSION_MANDATORY_SYMBOLS;
  if (!isUsEquityTradingSession(target) || typeof vintage !== 'string' || !vintage.trim() ||
      !Array.isArray(evidence) || evidence.length !== mandatory.length) return result('invalid_evidence');
  const bySymbol = new Map<string, Evidence>();
  for (const entry of evidence) {
    if (!entry || entry.target !== target || entry.vintage !== vintage ||
        !mandatory.includes(entry.symbol) || bySymbol.has(entry.symbol)) return result('invalid_evidence');
    bySymbol.set(entry.symbol, entry);
  }

  const ordered = mandatory.map(s => bySymbol.get(s)!);
  if (ordered.some(e => !isMarketstackEtfFallbackSymbol(e.symbol) && e.state !== 'complete')) {
    return result('non_etf_blocker');
  }
  if (ordered.some(e => !['complete', 'missing_target', 'interior_gap'].includes(e.state))) {
    return result('review_input');
  }
  if (ordered.some(e => e.state === 'interior_gap')) return result('interior_gap');
  const missing = ordered.filter(e => e.state === 'missing_target');
  if (!missing.length) return result('complete');
  if (missing.some(e => e.freeExhausted !== true)) return result('free_unresolved');
  if (input.rightsVerified !== true || input.isolatedBudget !== true ||
      missing.some(e => typeof e.verifiedExchange !== 'string' || !/^[A-Z0-9]{4}$/.test(e.verifiedExchange))) {
    return result('unverified_controls');
  }

  // Use a disposable all-or-none simulation. Discard request descriptors and never reserve real quota.
  try {
    const first = studyCalendar(target, false)[0];
    const windows = missing.map(e => ({ symbol: e.symbol, exchange: e.verifiedExchange!, first, target }));
    simulateV2Batch(input.usage, input.cycle, windows, input.simulatedEnv);
  } catch {
    return result('budget_blocked');
  }
  return result('study_candidate', missing.map(e => e.symbol));
}
