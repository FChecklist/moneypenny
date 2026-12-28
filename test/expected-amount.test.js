// Project MONEYPENNY | 28 Dec 2026 | PR 7 follow-ups (REG-S1010, REG-S1166): price guard on buy_credits, and rate facts on a repeated order_ref.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, DAY, T0 } from './helpers.js';
import { refreshRates, utcDayStart } from '../src/fx.js';

const src = (INR, name) => ({ name, async fetch() { return { rates: { INR } }; } });
const order = (s, extra) => s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: 1000, currency: 'USD', ...extra });

test('EA1 a different expected amount makes no order; the right one does', async () => {
  const s = await setup();
  const first = await order(s, { order_ref: 'ea0' });
  assert.equal(first.status, 200);
  const amount = first.body.amount_minor;
  const no = await order(s, { order_ref: 'ea1', expected_amount_minor: amount + 1 });
  assert.equal(no.status, 409);
  assert.equal(no.body.error.code, 'price_changed');
  assert.equal(await s.db.first("SELECT 1 x FROM purchase_order WHERE order_ref = 'ea1'"), null);
  assert.equal((await order(s, { order_ref: 'ea1', expected_amount_minor: amount })).status, 200);
  assert.equal((await order(s, { order_ref: 'ea1', expected_amount_minor: amount + 1 })).status, 409);
});

test('EA2 a repeated order_ref keeps the rate facts of the day the order was made', async () => {
  const s = await setup();
  await refreshRates(s.db, src(70, 'er-api'), utcDayStart(T0));
  const a = await order(s, { order_ref: 'ea2' });
  s.clock.t += DAY;
  await refreshRates(s.db, src(80, 'fawaz'), utcDayStart(T0) + DAY);
  const b = await order(s, { order_ref: 'ea2' });
  assert.equal(b.body.amount_minor, a.body.amount_minor);
  assert.equal(b.body.rate_source, a.body.rate_source);
  assert.equal(b.body.rate_as_of, a.body.rate_as_of);
});
