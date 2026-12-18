// PAY-FIX-1 (C4, server side), Moneypenny 0.5.6, 18 Dec 2026.
// The console tells the payer "nothing has been taken" after a timeout, and it asks again with a fresh idempotency key.
// This test proves the second start does not create a second credit order for the same game: MoneyPenny reuses the
// pending purchase order (gamepay.js openOrder). Fails on any code where a retry opens a new order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, MIN } from './helpers.js';
import { refreshRates, utcDayStart } from '../src/fx.js';
import { T0 } from './helpers.js';

const DAY0 = utcDayStart(T0);
const ORG = 'org@example.com';

/** Stand-in for IT Services: creates a payframe for each Moneypenny order (idempotent by order id). */
function fakeIts() {
  const byMp = new Map();
  const calls = { createOrder: 0 };
  return {
    name: 'fake_its', down: false, calls,
    async createOrder(o) {
      calls.createOrder++;
      if (byMp.has(o.order_id)) return byMp.get(o.order_id);
      const out = { rail_order_id: `order_${byMp.size + 1}`, pay_url: null, payframe: { key: 'rzp_test_key', order_id: `order_${byMp.size + 1}`, amount: o.amount_minor, currency: o.currency } };
      byMp.set(o.order_id, out);
      return out;
    },
  };
}

test('C4-1 a retried game start (the console asks again after a timeout) reuses the pending order: one credit order, not two', async () => {
  const its = fakeIts();
  const s = await setup({ rail: its });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900, 5100: 349900 } });
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'game_standard', credits: 3400 });
  await refreshRates(s.db, { name: 't', async fetch() { return { rates: { INR: 88 } }; } }, DAY0);
  s.clock.t = DAY0 + 3 * MIN;
  const start = () => s.api.post('/v1/game_pay/start', { order_ref: 'G-RETRY-1', email: ORG, product: 'tambola', item: 'game_standard', currency: 'INR' });
  const first = await start(); // the answer the console may never read (timeout)
  const second = await start(); // the console's retry: a new idempotency key
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const orders = await s.db.first("SELECT COUNT(*) n FROM purchase_order WHERE game_ref = 'G-RETRY-1'");
  assert.equal(orders.n, 1, 'a retry must not open a second credit order for the same game');
  assert.equal(its.calls.createOrder, 1, 'the payment side is asked once, not again on the retry');
});
