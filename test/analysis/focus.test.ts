// Terminal focus panel: only the requested series, 7/30-day changes, extras (SHFE volume + warrants), no snapshot/SIM data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from '../../src/hub.ts';
import { changeOf, FOCUS_DEFS, focusPayload } from '../../src/focus.ts';

const NOW = Date.parse('2026-12-14T20:00:00Z');
const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(NOW - (n - 1 - i) * 864e5).toISOString().slice(0, 10));

test('changeOf: base = last point on/before the window start', () => {
  const pts: Array<[string, number, string]> = [['2026-11-10', 100, 'T'], ['2026-12-07', 110, 'T'], ['2026-12-14', 121, 'T']];
  assert.deepEqual(changeOf(pts, '2026-12-07'), { pct: 10, delta: 11 });
  assert.deepEqual(changeOf(pts, '2026-11-14'), { pct: 21, delta: 21 });
});

test('focus payload: requested rows only, extras, grey notes, snapshots ignored', async () => {
  const ids = ['US_FFR', 'UST10', 'SHFE_AO', 'SHFE_AO_VOL', 'AO_WARRANT', 'LME_3M', 'LME_CASH', 'LME_STOCK', 'LME_CANCEL', 'SMM_AO', 'SMM_AO_SD', 'CN_SPOT', 'MYS_AO_IDX', 'MYS_AL_IDX', 'AO_DEAL_GX', 'ALIBABA_AO', 'ALIBABA_AL'];
  const hub = new Hub({ instruments: ids.map((id) => ({ id, unit: 'x', freq: 'd' })) });
  const d = days(40);
  await hub.publishHistory('SHFE_AO', 'SHFE', d.map((x, i) => [x, 2600 + i]));
  await hub.publishHistory('SHFE_AO_VOL', 'SHFE', d.map((x, i) => [x, 1000 + 10 * i]));
  await hub.publishHistory('AO_WARRANT', 'SHFE', d.map((x) => [x, 192030]));
  await hub.publish({ id: 'SMM_AO', v: 2637.65, ts: '2026-12-03', src: 'SNAPSHOT', force: true });
  await hub.publish({ id: 'SMM_AO_SD', v: 2635, ts: '2026-12-07', src: 'SINA_SMM', force: true });
  await hub.publish({ id: 'MYS_AO_IDX', v: 2639, ts: '2026-12-11', src: 'MYSTEEL_CN', force: true });
  const f = focusPayload(hub, null, NOW);
  assert.deepEqual(f.rows.map((r) => r.key), FOCUS_DEFS.map((x) => x.key));
  const ao = f.rows.find((r) => r.key === 'shfe_ao')!;
  assert.equal(ao.latest, 2639);
  assert.equal(ao.change7, Number((((2639 - 2632) / 2632) * 100).toFixed(2)));
  const offer = f.rows.find((r) => r.key === 'shfe_ao_offer')!;
  assert.equal(offer.extras.length, 2);
  assert.equal(offer.extras[0]!.latest, 1390);
  const smm = f.rows.find((r) => r.key === 'smm_ao')!;
  assert.equal(smm.latest, 2635, 'snapshot-only SMM_AO must be skipped in favour of a real SMM province price');
  assert.ok(smm.sub.includes('شاندونگ'));
  const ali = f.rows.find((r) => r.key === 'alibaba_ao')!;
  assert.equal(ali.status, 'off');
  assert.ok(/ALIBABA_AO/.test(ali.note));
  assert.equal(f.rows.find((r) => r.key === 'us_rate')!.status, 'off');
});
