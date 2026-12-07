// 0.5.4: the code default of refund_money_enabled is 0 (live has been 0 since 7 Dec 2026).
// A tenant that never set it refuses money refunds (403 refunds_off); cancelling a paid order back
// into credits (type 'order') is a different path and still works.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, buy } from './helpers.js';
import { SCHEMA, DEFAULTS } from '../src/settings.js';

test('RF1 the shipped default of refund_money_enabled is 0', () => {
  assert.equal(SCHEMA.refund_money_enabled.def, 0);
  assert.equal(DEFAULTS.refund_money_enabled, 0);
});

test('RF2 a new tenant reads refund_money_enabled as off (settings endpoint)', async () => {
  const s = await setup({ refundsOn: false });
  const r = await s.admin.get('/v1/admin/settings');
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.refund_money_enabled, 0);
});

test('RF3 by default a money refund of a purchase is 403 refunds_off and nothing moves; cancel-to-credit still works', async () => {
  const s = await setup({ refundsOn: false });
  await buy(s.api, 'a@x.com', 1000, 'rf3-pay');
  const before = (await s.api.get('/v1/balance?email=a%40x.com')).body.balance;
  const off = await s.pay.post('/v1/refund', { type: 'purchase', payment_ref: 'rf3-pay' });
  assert.equal(off.status, 403);
  assert.equal(off.body.error.code, 'refunds_off');
  assert.equal((await s.api.get('/v1/balance?email=a%40x.com')).body.balance, before); // nothing was taken back
  // cancel an order back into credits: unaffected by the setting
  const r = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'rf3-o', amount_minor: 400, currency: 'USD' });
  assert.equal((await s.api.post('/v1/spend/capture', { hold_id: r.body.hold_id })).body.status, 'captured');
  const back = await s.api.post('/v1/refund', { type: 'order', hold_id: r.body.hold_id });
  assert.equal(back.status, 200);
  assert.equal(back.body.returned_credits, 400);
  assert.equal((await s.api.get('/v1/balance?email=a%40x.com')).body.balance, before);
});

test('RF4 the owner can still switch money refunds on, and then the same call works', async () => {
  const s = await setup({ refundsOn: false });
  await buy(s.api, 'a@x.com', 1000, 'rf4-pay');
  assert.equal((await s.pay.post('/v1/refund', { type: 'purchase', payment_ref: 'rf4-pay' })).status, 403);
  assert.equal((await s.admin.put('/v1/admin/settings', { refund_money_enabled: true })).status, 200);
  assert.equal((await s.pay.post('/v1/refund', { type: 'purchase', payment_ref: 'rf4-pay' })).status, 200);
});
