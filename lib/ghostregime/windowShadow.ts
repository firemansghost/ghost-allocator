import type { MarketDataPoint } from './types';
import { isIsoCalendarDate } from './usEquityCalendar';
import { inspectCalculationWindows } from './windowIntegrity';
import { expectedVixWindow } from './vixCalendar';

const event = 'ghostregime_window_shadow_v1';
const maxRows = 10000;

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
    if (process.env.GHOSTREGIME_WINDOW_SHADOW !== 'true' || !isIsoCalendarDate(target)) return;
    const common = { event, target, writesCompleted };
    let receipt;
    try {
      if (rows.length > maxRows) {
        receipt = { ...common, status: 'skipped_size' };
      } else {
        // Calendar gaps affect this receipt only. Unsupported windows remain advisory.
        const report = inspectCalculationWindows(rows, target, expectedVixWindow(target));
        receipt = { ...common, status: report.status, errors: summarize(report.errors),
          warnings: summarize(report.warnings) };
      }
    } catch {
      receipt = { ...common, status: 'inspection_error' };
    }
    console.info(JSON.stringify(receipt));
  } catch {
    // Even a failed log sink must leave the scheduled outcome untouched.
  }
}
