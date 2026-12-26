import { TR_21 } from './config';
import type { MarketDataPoint } from './types';
import { isIsoCalendarDate } from './usEquityCalendar';
import { inspectCalculationWindows } from './windowIntegrity';
import { expectedVixWindow } from './vixCalendar';

const event = 'ghostregime_window_shadow_v1';
const maxRows = 10000;

// Keep the existing search token. Version the receipt separately.
const calendarRevision = 'spot-vix-2023-2027-r1';

function vixEvidence(target: string, report: ReturnType<typeof inspectCalculationWindows>,
  dates?: readonly string[]) {
  if (!dates) {
    const first = report.errors[0]?.reason;
    if (first === 'invalid_target') return { state: 'skipped', reason: 'invalid_target' };
    if (first === 'calendar_exhausted' ||
        report.warnings.some(w => w.reason === 'vix_calendar_unverified')) {
      return { state: 'inconclusive', reason: 'calendar_unavailable' };
    }
    return first ? { state: 'skipped', reason: 'baseline_rejected' }
      : { state: 'inconclusive', reason: 'no_comparison' };
  }
  if (dates.length !== TR_21 || dates[TR_21 - 1] !== target ||
      dates.some((d, i) => typeof d !== 'string' || !isIsoCalendarDate(d) || (i > 0 && dates[i - 1] >= d))) {
    return { state: 'inconclusive', reason: 'invalid_dates' };
  }
  const mismatch = report.errors.some(e => e.symbol === 'VIX' && e.reason === 'vix_window');
  return { state: 'completed', result: mismatch ? 'mismatch' : 'match', dates };
}

// Only detector-generated labels and counts. No input values or exception text.
function summarize(findings: { symbol: string; reason: string }[]) {
  const counts: Record<string, number> = {};
  for (const { symbol, reason } of findings) {
    const key = symbol + ':' + reason;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Best effort. No storage, fetch, publication control or response fields. */
export function recordWindowShadow(rows: MarketDataPoint[], target: string, writesCompleted: boolean): void {
  try {
    if (process.env.GHOSTREGIME_WINDOW_SHADOW !== 'true' || typeof target !== 'string' ||
        !isIsoCalendarDate(target) || typeof writesCompleted !== 'boolean') return;
    const common = { event, schemaVersion: 2, calendarRevision, target, writesCompleted };
    let receipt;
    try {
      if (rows.length > maxRows) {
        receipt = { ...common, status: 'skipped_size', vix: { state: 'skipped', reason: 'row_limit' } };
      } else {
        // Calendar gaps affect this receipt only. Unsupported windows remain advisory.
        let observed: readonly string[] | undefined;
        const report = inspectCalculationWindows(rows, target, expectedVixWindow(target),
          dates => { observed = dates; });
        receipt = { ...common, status: report.status, errors: summarize(report.errors),
          warnings: summarize(report.warnings), vix: vixEvidence(target, report, observed) };
      }
    } catch {
      receipt = { ...common, status: 'inspection_error',
        vix: { state: 'inconclusive', reason: 'inspection_error' } };
    }
    console.info(JSON.stringify(receipt));
  } catch {
    // Even a failed log sink must leave the scheduled outcome untouched.
  }
}
