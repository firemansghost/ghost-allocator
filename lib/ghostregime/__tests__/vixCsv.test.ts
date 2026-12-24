import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { DefaultMarketDataProvider } from '../marketData';
import { resolveTargetSessionObservation } from '../targetSession';

const target = '2026-12-23';

async function read(t: TestContext, csv: string, start = '2024-01-01', end = '2026-12-24T20:00Z') {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(csv));
  const provider = new DefaultMarketDataProvider();
  const rows = await provider.getHistoricalPrices(['VIX'], new Date(start), new Date(end));
  assert.equal(request.mock.callCount(), 1);
  return { rows, error: provider.getDiagnostics().errors.VIX };
}

it('assigns UTC civil dates before sorting and calculating VIX returns', async t => {
  const { rows, error } = await read(t,
    '\uFEFFDATE,OPEN,HIGH,LOW,CLOSE\r\n12/24/2026,1,2,1,32\r\n12/23/2026,1,2,1,22.00\r\n12/22/2026,1,2,1,20');
  assert.equal(error, undefined);
  assert.deepEqual(rows.map(r => r.date.toISOString()), [
    '2026-12-22T00:00:00.000Z', '2026-12-23T00:00:00.000Z', '2026-12-24T00:00:00.000Z',
  ]);
  assert.equal(rows[1].returns, 0.1);
  assert.equal(rows[1].close, 22);
});

it('cannot satisfy a missing session with the following early close', async t => {
  const { rows } = await read(t, 'Date,Close\n12/22/2026,20\n12/24/2026,32');
  assert.equal(resolveTargetSessionObservation(rows, 'VIX', target).ok, false);
});

it('accepts leap days, single digits and reordered headers at both bounds', async t => {
  const { rows } = await read(t, ' Close , Date \n 21 , 2/29/2024 \n\n22,3/1/2024\n23,3/2/2024',
    '2024-02-29', '2024-03-01');
  assert.deepEqual(rows.map(r => r.close), [21, 22]);
});

it('ignores prices outside the requested interval when dates are valid', async t => {
  const { rows, error } = await read(t, 'Date,Close\n1/2/1990,NA\n12/23/2026,22\n12/25/2026,NA');
  assert.equal(error, undefined);
  assert.deepEqual(rows.map(r => r.close), [22]);
});

it('keeps valid duplicate dates visible to the target validator', async t => {
  const { rows } = await read(t, 'Date,Close\n12/23/2026,22\n12/23/2026,22');
  assert.equal(rows.length, 2);
  assert.equal(resolveTargetSessionObservation(rows, 'VIX', target).ok, false);
});

for (const [code, cases] of [
  ['date', ['11/31/2026', '2/29/2025', '12/23x/2026', '12/23/26', '00/01/2026', '12/23/2026/1', '']],
  ['close', ['22junk', '', 'NaN', 'Infinity', '0', '-1', '0x10', '1e3', '9'.repeat(400)]],
] as const) {
  for (const [i, value] of cases.entries()) {
    it(`rejects malformed ${code} case ${i + 1} alongside a valid target`, async t => {
      const bad = code === 'date' ? `${value},25` : `12/23/2026,${value}`;
      const { rows, error } = await read(t, 'Date,Close\n12/23/2026,22\n' + bad);
      assert.deepEqual(rows, []);
      assert.equal(error, `CBOE VIX invalid ${code}`);
    });
  }
}

for (const csv of ['Date,Close,Close\n12/23/2026,22,24', 'Date,PrevClose\n12/23/2026,23',
  'Date,Close\n12/23/2026,22\n12/23/2026', 'Date,Close\n12/23/2026,2,100']) {
  it('rejects ambiguous CSV structure with a bounded diagnostic', async t => {
    const { rows, error } = await read(t, csv);
    assert.deepEqual(rows, []);
    assert.equal(error, 'CBOE VIX invalid structure');
  });
}

for (const [line, expected] of [
  ['12/24/2026,NA', [22]],
  ['12/24/2026,32', [22]],
  ['12/23/2026,NA', []],
  ['12/22/2026,NA', []],
  ['12/32/2026,NA', []],
  ['12/24/2026,32,NA', []],
] as const) {
  it(`checks VIX date identity before applying the scheduled cutoff to ${line}`, async t => {
    const request = t.mock.method(globalThis, 'fetch', async () =>
      new Response('Date,Close\n' + line + '\n12/23/2026,22'));
    const rows = await new DefaultMarketDataProvider().getHistoricalPrices(
      ['VIX'], new Date('2026-12-01'), new Date('2026-12-24T20:00Z'), target
    );
    assert.deepEqual(rows.map(r => r.close), expected);
    assert.equal(request.mock.callCount(), 1);
  });
}
