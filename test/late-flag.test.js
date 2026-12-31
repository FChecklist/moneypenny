// Project: MONEYPENNY | Version: unreleased (after 0.5.20) | Change: audit MNP-06 | Date: 2026-12-31
// Purpose: a timed-out order says that a late payment is still accepted; other orders do not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, DAY } from './helpers.js';
import { stubRail } from '../src/rail.js';
import { expireOrders } from '../src/gate.js';

test('MNP-06: only a timed-out order carries late_payment_accepted, and the late payment is still credited', async () => {
  const s = await setup({ rail: stubRail });
  const body = { email: 'a@x.com', credits: 1000, currency: 'USD', order_ref: 'late-1' };
  const made = (await s.api.post('/v1/buy_credits', body)).body;
  assert.equal(made.status, 'awaiting_payment');
  assert.equal('late_payment_accepted' in made, false);
  s.clock.t += 3 * DAY;
  assert.equal((await expireOrders(s.ctx())).expired, 1);
  const after = (await s.api.post('/v1/buy_credits', body)).body;
  assert.equal(after.status, 'failed');
  assert.equal(after.late_payment_accepted, true);
  const paid = await s.pay.post('/v1/rail/confirm', { order_id: made.order_id, payment_ref: 'pay_late1', paid_minor: made.amount_minor, currency: 'USD' });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.status, 'paid');
});
