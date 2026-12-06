// Owner ruling 5 Dec 2026: credits given back for a cancelled game are Moneypenny games credits,
// valid for 365 days and ending at the end of the 365th day (India time), counted from the
// cancellation date, and only when the order was completely paid. No return if payment was not done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, bal, buy, note } from './helpers.js';
import { verifyBalances } from '../src/ledger.js';

// An instant given as an India-time wall clock (IST = UTC+5:30).
const ist = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 330 * 60000;
// 23:59:59.999 India time on that date.
const istEnd = (y, mo, d) => ist(y, mo, d, 23, 59) + 59999;

async function paidOrder(s, credits = 1000) {
  await buy(s.api, 'a@x.com', credits, `p-${credits}-${Math.random()}`);
  const r = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: `o-${Math.random()}`, amount_minor: credits, currency: 'USD' });
  assert.equal(r.body.cash_due_minor, 0);
  assert.equal((await s.api.post('/v1/spend/capture', { hold_id: r.body.hold_id })).body.status, 'captured');
  return r.body.hold_id;
}
const reinstated = (s) => s.db.all("SELECT expires_at, remaining FROM lot WHERE source = 'reinstate' ORDER BY created_at, id");

for (const [label, at, end] of [
  ['10:00 IST', ist(2026, 11, 20, 10, 0), istEnd(2027, 11, 20)],
  ['23:30 IST', ist(2026, 11, 20, 23, 30), istEnd(2027, 11, 20)],
  ['00:10 IST (still the day before in UTC)', ist(2026, 11, 21, 0, 10), istEnd(2027, 11, 21)],
]) {
  test(`RX1 credits returned at ${label} are valid to 23:59:59.999 IST on day 365`, async () => {
    const s = await setup();
    const hold = await paidOrder(s);
    s.clock.t = at;
    const back = await s.api.post('/v1/refund', { type: 'order', hold_id: hold });
    assert.equal(back.status, 200);
    assert.equal(back.body.returned_credits, 1000);
    const lots = await reinstated(s);
    assert.equal(lots.length, 1);
    assert.equal(lots[0].expires_at, end);
    assert.equal((await bal(s.api, 'a@x.com')).next_expiry, end);
    // the answer tells the console the per-game valid-until date
    assert.equal(back.body.expires_at, end);
    assert.equal(back.body.returned_lots.length, 1);
    assert.equal(back.body.returned_lots[0].credits, 1000);
    assert.equal(back.body.returned_lots[0].expires_at, end);
    assert.equal(back.body.returned_lots[0].lot_id, (await s.db.first("SELECT id FROM lot WHERE source = 'reinstate'")).id);
    assert.deepEqual(await verifyBalances(s.ctx()), []);
  });
}

test('RX2 a returned lot whose own end is later keeps it; a lot with no end keeps no end', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { bought_expiry_days: 3650 });
  const long = await paidOrder(s);
  const original = (await s.db.first("SELECT expires_at FROM lot WHERE source = 'purchase'")).expires_at;
  s.clock.t = ist(2026, 11, 20, 10, 0);
  await s.api.post('/v1/refund', { type: 'order', hold_id: long });
  assert.equal((await reinstated(s))[0].expires_at, original);
  assert.ok(original > istEnd(2027, 11, 20));

  const s2 = await setup();
  await s2.admin.put('/v1/admin/settings', { bought_expiry_days: 0 });
  const forever = await paidOrder(s2);
  s2.clock.t = ist(2026, 11, 20, 10, 0);
  await s2.api.post('/v1/refund', { type: 'order', hold_id: forever });
  assert.equal((await reinstated(s2))[0].expires_at, null);
});

test('RX3 the 365 is the returned_expiry_days setting', async () => {
  const s = await setup();
  assert.equal((await s.admin.put('/v1/admin/settings', { returned_expiry_days: 10 })).status, 200);
  assert.equal((await s.admin.put('/v1/admin/settings', { returned_expiry_days: 0 })).status, 400);
  const hold = await paidOrder(s);
  s.clock.t = ist(2026, 11, 20, 10, 0);
  await s.api.post('/v1/refund', { type: 'order', hold_id: hold });
  // 10 days would end before the bought lot's own end (17 Nov 2027): the longer one is kept
  assert.equal((await reinstated(s))[0].expires_at, (await s.db.first("SELECT expires_at FROM lot WHERE source = 'purchase'")).expires_at);
});

test('RX4 no return when payment was not done: a hold not captured, or a cash part only partly paid', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1000, 'p1');
  // only reserved, never captured
  const r1 = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'o1', amount_minor: 500, currency: 'USD' });
  const no1 = await s.api.post('/v1/refund', { type: 'order', hold_id: r1.body.hold_id });
  assert.equal(no1.status, 409);
  assert.equal(no1.body.error.code, 'hold_not_captured');
  await s.api.post('/v1/spend/release', { hold_id: r1.body.hold_id });
  // credits plus a cash part, the cash only partly paid: capture is refused, so nothing can be returned
  const r2 = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'o2', amount_minor: 3400, currency: 'USD' });
  assert.ok(r2.body.cash_due_minor > 0);
  await note(s.api, 'rz-part', r2.body.cash_due_minor - 1);
  const cap = await s.api.post('/v1/spend/capture', { hold_id: r2.body.hold_id, payment_ref: 'rz-part', cash_paid_minor: r2.body.cash_due_minor - 1 });
  assert.equal(cap.status, 422);
  const no2 = await s.api.post('/v1/refund', { type: 'order', hold_id: r2.body.hold_id });
  assert.equal(no2.status, 409);
  assert.equal(no2.body.error.code, 'hold_not_captured');
  assert.equal((await reinstated(s)).length, 0);
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM entry WHERE kind = 'reinstate'")).n, 0);
  assert.deepEqual(await verifyBalances(s.ctx()), []);
});

test('RX5 a second return gets nothing_to_return; a replay with the same key gives the first answer and changes nothing', async () => {
  const s = await setup();
  const hold = await paidOrder(s);
  s.clock.t = ist(2026, 11, 20, 10, 0);
  const first = await s.api.post('/v1/refund', { type: 'order', hold_id: hold }, { idem: 'cancel-1' });
  assert.equal(first.body.returned_credits, 1000);
  const before = await reinstated(s);
  const replay = await s.api.post('/v1/refund', { type: 'order', hold_id: hold }, { idem: 'cancel-1' });
  assert.equal(replay.status, first.status);
  assert.deepEqual(replay.body, first.body);
  const second = await s.api.post('/v1/refund', { type: 'order', hold_id: hold });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'nothing_to_return');
  assert.deepEqual(await reinstated(s), before);
  assert.equal(before[0].expires_at, istEnd(2027, 11, 20));
  assert.equal((await bal(s.api, 'a@x.com')).balance, 1000);
  assert.deepEqual(await verifyBalances(s.ctx()), []);
});

test('RX6 a lot is usable through its last millisecond 23:59:59.999 IST and gone 1 ms later (inclusive end)', async () => {
  const s = await setup();
  const hold = await paidOrder(s);
  s.clock.t = ist(2026, 11, 20, 10, 0);
  await s.api.post('/v1/refund', { type: 'order', hold_id: hold });
  const end = istEnd(2027, 11, 20);
  s.clock.t = end;
  assert.equal((await bal(s.api, 'a@x.com')).balance, 1000);
  const r = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'last-ms', amount_minor: 400, currency: 'USD' });
  assert.equal(r.body.credit_applied, 400);
  assert.equal((await s.api.post('/v1/spend/release', { hold_id: r.body.hold_id })).body.status, 'released');
  s.clock.t = end + 1;
  assert.equal((await bal(s.api, 'a@x.com')).balance, 0);
  const late = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'too-late', amount_minor: 400, currency: 'USD' });
  assert.equal(late.body.credit_applied, 0);
  assert.deepEqual(await verifyBalances(s.ctx()), []);
});
