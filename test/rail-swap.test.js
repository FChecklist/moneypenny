// Project: MONEYPENNY | 31 Dec 2026 | REG-S0353 / REG-S0528 | Test only: no behaviour change.
// WHERE THE GATEWAY IS SWAPPED: the app is handed a "rail" (the adapter that talks to the payment side). Every product asks
// Moneypenny for credits the same way; only the rail decides which gateway opens the order. The names are in src/payee.js.
// This test hands the app a different, made-up rail and shows the order goes through it, with no product-side change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

test('a different rail takes the order: the product call stays the same', async () => {
  const seen = [];
  const otherRail = {
    name: 'other_gateway',
    async createOrder(o) {
      seen.push(o);
      return { rail_order_id: `OTHER-${o.order_id}`, pay_url: `https://pay.invalid/other/${o.order_id}` };
    },
    async health() { return { ok: true }; },
    async instruct() { throw new Error('rail_cannot_instruct'); },
  };
  const s = await setup({ rail: otherRail });
  const r = await s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: 1000, currency: 'USD', order_ref: 'swap-1' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].currency, 'USD');
  assert.equal(r.body.rail_order_id, `OTHER-${r.body.order_id}`);
  assert.equal(r.body.pay_url, `https://pay.invalid/other/${r.body.order_id}`);
});
