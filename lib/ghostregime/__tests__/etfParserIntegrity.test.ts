import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { DefaultMarketDataProvider } from '../marketData';
import { MARKETSTACK_ETF_FALLBACK_SYMBOLS } from '../marketstackEod';
import { resolveTargetSessionObservation } from '../targetSession';
import { parseYahooChartBody } from '../yahooChart';

import { addCalendarDaysIso, isUsEquityTradingSession } from '../usEquityCalendar';

const start = new Date('2024-02-01Z');
const end = new Date('2024-03-02Z');
const day = '2024-02-29';
const ts = Date.parse(day + 'T15:00Z') / 1000;
const header = 'Date,Open,High,Low,Close,Volume';
const row = day + ',1,2,1,20,100';
const chart = (timestamp: unknown, close: unknown) => ({
  chart: { result: [{ meta: { symbol: 'SPY' }, timestamp, indicators: { quote: [{ close }] } }] },
});

function fixture(t: TestContext, csv: string | null, json?: unknown) {
  // An otherwise open simulated paid gate must not be reached on corrupt inputs.
  const previous = process.env;
  process.env = { ...previous, NODE_ENV: 'production', VERCEL_ENV: 'production', NEXT_PHASE: '',
    ALLOW_MARKETSTACK_FALLBACK: 'true', DISABLE_MARKETSTACK_FALLBACK: 'false',
    MARKETSTACK_ACCESS_KEY: 'fixture', STOOQ_API_KEY: '' };
  t.after(() => { process.env = previous; });
  const hosts: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL) => {
    const host = new URL(String(url)).hostname;
    hosts.push(host);
    if (host === 'stooq.com') return csv === null ? new Response('', { status: 403 }) : new Response(csv);
    if (host === 'query1.finance.yahoo.com' && json) return Response.json(json);
    return new Response('', { status: 503 });
  });
  return { provider: new DefaultMarketDataProvider(), hosts };
}

for (const bad of ['22junk', 'NA', '', 'Infinity', '-1', '0', '0x10', '2e2', '9'.repeat(400)]) {
  it(`rejects Stooq invalid close ${bad.slice(0, 10)} even beside a valid target`, async t => {
    const { provider, hosts } = fixture(t, [header, row, day + ',1,2,1,' + bad + ',1'].join('\n'));
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end), []);
    assert.deepEqual(hosts, ['stooq.com']);
    const probe = provider.getDiagnostics().stooq_probe?.SPY;
    assert.equal(probe?.outcome, 'invalid_etf_observation');
    assert.equal(probe?.body_preview, '');
  });
}

it('rejects Stooq date rollover for all eight ETFs', async t => {
  const symbols = [...MARKETSTACK_ETF_FALLBACK_SYMBOLS];
  const { provider, hosts } = fixture(t, [header, row, '2024-02-30,1,2,1,20,1'].join('\n'));
  assert.deepEqual(await provider.getHistoricalPrices(symbols, start, end), []);
  assert.deepEqual(hosts, symbols.map(() => 'stooq.com'));
});

for (const [i, bad] of ['2024-2-9,1,2,1,20,1', day + ',1,2', row + ',4'].entries()) {
  it(`rejects malformed Stooq row ${i + 1} without fallback`, async t => {
    const { provider, hosts } = fixture(t, [header, bad, row].join('\n'));
    assert.deepEqual(await provider.getHistoricalPrices(['GLD'], start, end), []);
    assert.deepEqual(hosts, ['stooq.com']);
  });
}

for (const [i, body] of [
  chart([ts, ts], [20, null]), chart([ts, ts], [null, 20]), chart([ts, ts], [20]),
  chart([ts], [20, 21]), chart([ts, null], [20, 21]), chart([String(ts)], [20]),
  chart([ts], ['20']), chart([ts], [0]), chart([ts], [-1]), chart([ts], []),
  chart([ts + 0.5], [20]), chart([1e15], [20]), chart([ts], [null]),
].entries()) {
  it(`rejects malformed Yahoo ETF observations ${i + 1} without paid escalation`, async t => {
    const { provider, hosts } = fixture(t, null, body);
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end), []);
    assert.deepEqual(hosts, ['stooq.com', 'query1.finance.yahoo.com']);
    const d = provider.getDiagnostics();
    assert.equal(d.yahoo_probe?.SPY.outcome, 'invalid_etf_observation');
    assert.equal(d.yahoo_probe?.SPY.body_preview, undefined);
    assert.equal(d.marketstack_probe, undefined);
  });
}

it('accepts five-column Stooq, blanks, CRLF, descending leap-day closes and computes returns', async t => {
  const { provider, hosts } = fixture(t,
    '\uFEFFDate,Open,High,Low,Close\r\n2024-03-01,1,2,1,22.00\r\n\r\n2024-02-29,1,2,1,20');
  const rows = await provider.getHistoricalPrices(['GLD'], start, end);
  assert.deepEqual(rows.map(p => p.returns), [0, 0.1]);
  assert.deepEqual(hosts, ['stooq.com']);
});

it('retains valid duplicates for target validation on both feeds', async t => {
  const { provider } = fixture(t, [header, row, row].join('\n'));
  for (const rows of [await provider.getHistoricalPrices(['SPY'], start, end),
    parseYahooChartBody('SPY', chart([ts, ts + 60], [20, 21]), start, end).data]) {
    assert.equal(rows.length, 2);
    assert.deepEqual(resolveTargetSessionObservation(rows, 'SPY', day), { ok: false, reason: 'duplicate' });
  }
});

it('bounds Yahoo closes by valid timestamps and preserves BTC null handling', () => {
  const body = chart([ts - 40 * 86400, ts], [null, 22]);
  assert.deepEqual(parseYahooChartBody('SPY', body, start, end).data.map(p => p.close), [22]);
  assert.equal(parseYahooChartBody('BTC-USD', chart([ts, ts], [20, null]), start, end).data.length, 1);
});

const later = '2024-03-01,1,2,1,NA,100';
const next = ts + 86400;
for (const source of ['Stooq', 'Yahoo']) {
  const stooq = source === 'Stooq';
  it(`${source} excludes only proven later sessions before validating closes`, async t => {
    const { provider, hosts } = fixture(t, stooq ? [header, later, row].join('\n') : null,
      chart([next, ts], [null, 20]));
    const rows = await provider.getHistoricalPrices(['SPY'], start, end, day);
    assert.deepEqual(rows.map(r => [r.close, r.returns]), [[20, 0]]);
    assert.equal(hosts.length, stooq ? 1 : 2);
    assert.equal(provider.getDiagnostics().marketstack_probe, undefined);
    // A caller without a scheduled target must still reject the malformed close.
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end), []);
    assert.equal(hosts.length, stooq ? 2 : 4);
  });

  it(`${source} never spends fallback quota for a later-only series`, async t => {
    const { provider, hosts } = fixture(t, stooq ? header + '\n' + later.replace('NA', '10') : null,
      chart([next], [10]));
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end, day), []);
    assert.equal(hosts.length, stooq ? 1 : 2);
    assert.equal(provider.getDiagnostics().marketstack_probe, undefined);
    assert.match(provider.getDiagnostics().errors.SPY, /after.*target/i);
  });

  it(`${source} rejects bad prices on the target even with valid peers and a later row`, async t => {
    const { provider, hosts } = fixture(t, stooq ? [header, row, row.replace(',20,', ',NA,'), later].join('\n') : null,
      chart([ts, ts + 60, next], [20, null, 21]));
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end, day), []);
    assert.equal(hosts.length, stooq ? 1 : 2);
  });

  it(`${source} cannot ignore an untrustworthy date as future`, async t => {
    const { provider, hosts } = fixture(t, stooq ? [header, row, '2024-03-32,1,2,1,21,1'].join('\n') : null,
      chart([ts, next * 1000], [20, 21]));
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end, day), []);
    assert.equal(hosts.length, stooq ? 1 : 2);
  });
}

it('does not treat a later-only Yahoo response beyond the request end as a paid outage', async t => {
  const { provider, hosts } = fixture(t, null, chart([next + 86400], [null]));
  assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end, day), []);
  assert.equal(hosts.length, 2);
  assert.equal(provider.getDiagnostics().marketstack_probe, undefined);
});

const target = '2026-12-23';
const sessions = Array.from({ length: 600 }, (_, i) => addCalendarDaysIso(target, i - 599))
  .filter(isUsEquityTradingSession);
const from = new Date('2025-05-03Z');
const through = new Date(target + 'T23:59:59Z');
function history(symbol: string, offsets: number[], days = sessions) {
  const result = chart(days.map(d => Date.parse(d + 'T15:00Z') / 1000),
    days.map((_, i) => offsets.includes(days.length - 1 - i) ? null : 100 + i)).chart.result[0];
  return { chart: { result: [{ ...result, meta: { symbol } }] } };
}

for (const symbol of MARKETSTACK_ETF_FALLBACK_SYMBOLS) {
  const depth = symbol === 'SPY' || symbol === 'GLD' ? 252 : 63;
  it(symbol + ' permits one null only strictly before its complete active window', () => {
    const parse = (offset: number) => parseYahooChartBody(symbol, history(symbol, [offset]), from, through, target);
    for (const offset of [0, 1, depth - 1]) assert.equal(parse(offset).outcome, 'invalid_etf_observation');
    const ok = parse(depth);
    const full = parseYahooChartBody(symbol, history(symbol, []), from, through, target);
    assert.equal(ok.outcome, 'chart_ok');
    assert.equal(ok.data.length, 412);
    assert.deepEqual(ok.data.slice(-depth).map(r => r.close), full.data.slice(-depth).map(r => r.close));
    if (depth === 252) assert.deepEqual(ok.data.slice(-63), full.data.slice(-63));
  });
}

it('handles a single old null without hiding the date, paying, or filling the gap', async t => {
  const { provider, hosts } = fixture(t, null, history('SPY', [300]));
  const rows = await provider.getHistoricalPrices(['SPY'], from, through, target);
  assert.equal(rows.length, 412);
  assert.equal(rows[112].returns, undefined);
  assert.equal(rows.some(r => r.date.toISOString().startsWith(sessions[112])), false);
  assert.equal(provider.getDiagnostics().yahoo_probe?.SPY.omitted_null_day, sessions[112]);
  assert.deepEqual(hosts, ['stooq.com', 'query1.finance.yahoo.com']);
});

it('rejects an active December 22 null without falling through to a paid source', async t => {
  const { provider, hosts } = fixture(t, null, history('SPY', [1]));
  assert.equal(sessions.at(-2), '2026-12-22');
  assert.deepEqual(await provider.getHistoricalPrices(['SPY'], from, through, target), []);
  assert.deepEqual(hosts, ['stooq.com', 'query1.finance.yahoo.com']);
});

it('requires unique dates, verified identity, sufficient history and a complete window for an exception', () => {
  for (const body of [
    history('SPY', [300, 301]), history('SPY', [300], sessions.slice(-400)),
    history('SPY', [300], [sessions[112], ...sessions]), history('GLD', [300]),
    history('SPY', [300], sessions.filter(d => d !== '2026-12-22')),
    history('SPY', [300], sessions.slice(0, -1)),
    history('SPY', [300], ['2025-05-04', ...sessions]),
  ]) assert.equal(parseYahooChartBody('SPY', body, from, through, target).outcome, 'invalid_etf_observation');
  assert.equal(parseYahooChartBody('SPY', history('SPY', [300]), from, through).outcome, 'invalid_etf_observation');
});

for (const symbol of MARKETSTACK_ETF_FALLBACK_SYMBOLS) {
  it(symbol + ' requires its own exact Yahoo identity on a full, non-null history', () => {
    const days = sessions.slice(-400);
    const correct = history(symbol, [], days);
    const other = history(symbol === 'SPY' ? 'GLD' : 'SPY', [], days);
    for (const cutoff of [target, undefined]) {
      const rows = parseYahooChartBody(symbol, correct, from, through, cutoff).data;
      assert.equal(rows.length, 400);
      assert.ok(rows.every(row => row.symbol === symbol));
      assert.deepEqual(parseYahooChartBody(symbol, other, from, through, cutoff),
        { outcome: 'invalid_etf_observation', data: [] });
    }
  });
}

const valid = chart([ts], [20]).chart.result[0];
for (const [name, result] of Object.entries({
  absent: [{ ...valid, meta: undefined }],
  empty: [{ ...valid, meta: {} }],
  wrong: [{ ...valid, meta: { symbol: 'GLD' } }],
  case: [{ ...valid, meta: { symbol: 'spy' } }],
  padded: [{ ...valid, meta: { symbol: 'SPY ' } }],
  array: [{ ...valid, meta: { symbol: ['SPY'] } }],
  ambiguous: [valid, { ...valid, meta: { symbol: 'GLD' } }],
  nullFirst: [null, valid],
  malformed: { 0: valid },
  conflictingQuote: [{ ...valid, indicators: { quote: [{ close: [20] }, { close: [21] }] } }],
})) {
  it('rejects Yahoo identity defect without paid escalation or body preview: ' + name, async t => {
    const { provider, hosts } = fixture(t, null, { chart: { result } });
    assert.deepEqual(await provider.getHistoricalPrices(['SPY'], start, end, day), []);
    assert.deepEqual(hosts, ['stooq.com', 'query1.finance.yahoo.com']);
    const diag = provider.getDiagnostics();
    assert.equal(diag.yahoo_probe?.SPY.outcome, 'invalid_etf_observation');
    assert.equal(diag.yahoo_probe?.SPY.body_preview, undefined);
    assert.equal(diag.marketstack_probe, undefined);
  });
}

it('rejects a matching Yahoo ETF result accompanied by a chart error', () => {
  const body = { chart: { result: [valid], error: { code: 'fixture' } } };
  assert.equal(parseYahooChartBody('SPY', body, start, end).outcome, 'invalid_etf_observation');
});
