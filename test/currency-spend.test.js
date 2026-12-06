// Fix round 1 for 0.5.0 (audit moneypenny-050-B steps 3 and 8): credits pay only an order in their own currency.
// A lot with no currency (legacy, bonus) counts as INR. Never the other currency, never converted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, bal, buy } from './helpers.js';

/** A spendable lot of `credits` in `currency` (null = legacy) on the account of `email`. */
async function addLot(s, email, credits, currency, id) {
  const acc = await s.db.first('SELECT id FROM account WHERE email_norm = ?', email);
  await s.db.run(
    "INSERT INTO lot (id, tenant_id, account_id, bucket, original, remaining, created_at, expires_at, eligible_at, source, source_ref, origin, currency) VALUES (?,?,?,'bought',?,?,?,NULL,0,'purchase',?,NULL,?)",
    id, 'demo', acc.id, credits, credits, s.clock.t, id, currency,
  );
}
const reserve = (s, ref, minor, currency) => s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: ref, amount_minor: minor, currency });

test('CS1: a USD-only balance cannot pay an INR order', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1000, 'pay-usd-cs1');
  const r = await reserve(s, 'o-inr', 10000, 'INR');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.credit_applied, 0);
  assert.equal(r.body.hold_id, null);
  assert.equal(r.body.cash_due_minor, 10000);
  assert.equal((await bal(s.api, 'a@x.com')).by_currency.USD, 1000);
});

test('CS2: an INR-only balance cannot pay a USD order', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1, 'pay-usd-cs2'); // makes the account
  await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'drain', amount_minor: 1, currency: 'USD' }); // spends the 1 USD credit
  await addLot(s, 'a@x.com', 5000, 'INR', 'lot-inr-cs2');
  const r = await reserve(s, 'o-usd', 1000, 'USD');
  assert.equal(r.body.credit_applied, 0);
  assert.equal(r.body.cash_due_minor, 1000);
  assert.equal((await s.db.first("SELECT remaining FROM lot WHERE id = 'lot-inr-cs2'")).remaining, 5000);
});

test('CS3: a mixed balance pays only from the matching lots', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1000, 'pay-usd-cs3');
  await addLot(s, 'a@x.com', 2000, 'INR', 'lot-inr-cs3');
  await s.db.run("UPDATE lot SET created_at = created_at - 60000, expires_at = ? WHERE id = 'lot-inr-cs3'", s.clock.t + 3600000); // older and ending sooner: without the filter it would be taken first
  const r = await reserve(s, 'o-usd-3', 1000, 'USD');
  assert.equal(r.body.credit_applied, 1000);
  const parts = await s.db.all('SELECT l.currency FROM hold_part hp JOIN lot l ON l.id = hp.lot_id WHERE hp.hold_id = ?', r.body.hold_id);
  assert.ok(parts.length > 0 && parts.every((p) => p.currency === 'USD'), JSON.stringify(parts));
  assert.equal((await s.db.first("SELECT remaining FROM lot WHERE id = 'lot-inr-cs3'")).remaining, 2000);
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.by_currency.INR, 2000);
  assert.equal(b.by_currency.USD ?? 0, 0);
});

test('CS4: a legacy lot (no currency) counts as INR: it pays INR, never USD', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1, 'pay-usd-cs4');
  await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'drain4', amount_minor: 1, currency: 'USD' });
  await addLot(s, 'a@x.com', 3000, null, 'lot-old-cs4');
  assert.equal((await bal(s.api, 'a@x.com')).by_currency.INR, 3000);
  const u = await reserve(s, 'o-usd-4', 1000, 'USD');
  assert.equal(u.body.credit_applied, 0);
  const i = await reserve(s, 'o-inr-4', 10000, 'INR');
  assert.ok(i.body.credit_applied > 0, JSON.stringify(i.body));
  const parts = await s.db.all('SELECT lot_id FROM hold_part WHERE hold_id = ?', i.body.hold_id);
  assert.deepEqual(parts.map((p) => p.lot_id), ['lot-old-cs4']);
});

test('CS5: a price-list spend that names a currency uses only that currency (short = insufficient_credits)', async () => {
  const s = await setup();
  const cat = await s.db.first('SELECT product, item, credits FROM catalogue_item WHERE active = 1 ORDER BY credits LIMIT 1');
  await buy(s.api, 'a@x.com', cat.credits, 'pay-usd-cs5');
  const body = { email: 'a@x.com', product: cat.product, item: cat.item };
  const inr = await s.api.post('/v1/spend/reserve_item', { ...body, order_ref: 'ri-inr', currency: 'INR' });
  assert.equal(inr.status, 402, JSON.stringify(inr.body));
  assert.equal(inr.body.error.code, 'insufficient_credits');
  const usd = await s.api.post('/v1/spend/reserve_item', { ...body, order_ref: 'ri-usd', currency: 'USD' });
  assert.equal(usd.status, 200, JSON.stringify(usd.body));
});

test('CS6: a returned INR order comes back as INR credits (365-day end kept)', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1, 'pay-usd-cs6');
  await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'drain6', amount_minor: 1, currency: 'USD' });
  await addLot(s, 'a@x.com', 3000, 'INR', 'lot-inr-cs6');
  await s.db.run("UPDATE lot SET expires_at = ? WHERE id = 'lot-inr-cs6'", s.clock.t + 86400000);
  const r = await reserve(s, 'o-inr-6', 10000, 'INR');
  assert.ok(r.body.credit_applied > 0, JSON.stringify(r.body));
  assert.equal(r.body.cash_due_minor, 0, JSON.stringify(r.body));
  assert.equal((await s.api.post('/v1/spend/capture', { hold_id: r.body.hold_id })).status, 200);
  const back = await s.api.post('/v1/refund', { type: 'order', hold_id: r.body.hold_id });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.ok(back.body.returned_lots.every((l) => l.currency === 'INR'));
  assert.ok(back.body.returned_lots[0].expires_at >= s.clock.t + 364 * 86400000);
  assert.equal((await bal(s.api, 'a@x.com')).by_currency.USD ?? 0, 0);
});

test('CS7: a bonus lot (no currency, never paid) is not tied to a currency: it helps pay USD and INR orders; shown under none', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { bonus_needs_paid: false });
  await buy(s.api, 'a@x.com', 1, 'pay-usd-cs7');
  await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'drain7', amount_minor: 1, currency: 'USD' });
  const acc = await s.db.first("SELECT id FROM account WHERE email_norm = 'a@x.com'");
  await s.db.run("INSERT INTO lot (id, tenant_id, account_id, bucket, original, remaining, created_at, expires_at, eligible_at, source, source_ref, origin, currency) VALUES ('lot-bonus-cs7','demo',?,'bonus',400,400,?,NULL,0,'manual','g7',NULL,NULL)", acc.id, s.clock.t);
  assert.equal((await bal(s.api, 'a@x.com')).by_currency.none, 400);
  const u = await reserve(s, 'o-usd-7', 400, 'USD');
  assert.ok(u.body.credit_applied > 0, JSON.stringify(u.body));
  await s.api.post('/v1/spend/release', { hold_id: u.body.hold_id });
  const i = await reserve(s, 'o-inr-7', 30000, 'INR');
  assert.ok(i.body.credit_applied > 0, JSON.stringify(i.body));
});

// Fix 0.5.1 (UAT money fix F1): the game-pay paths pass the game's currency, so credits pay only a game in their own currency.
// (Numbered CS9/CS10 and CS11/CS12 because CS7 and CS8 already exist in this file.)
import { setup as setupWorld } from './helpers.js';
const GAME = { order_ref: 'GCS', email: 'a@x.com', product: 'tambola', item: 'game_standard' };
async function gameWorld() {
  const s = await setupWorld();
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'game_standard', credits: 3400 });
  return s;
}
const lotRemaining = async (s, id) => (await s.db.first('SELECT remaining FROM lot WHERE source_ref = ?', id)).remaining;

test('CS9: US$43 credit + INR game start -> stays unpaid, the USD lot is untouched; quote says short', async () => {
  const s = await gameWorld();
  await buy(s.api, 'a@x.com', 4300, 'pay-usd-cs9');
  const q = (await s.read.get('/v1/game_pay/quote?order_ref=GCS&email=a@x.com&product=tambola&item=game_standard&currency=INR')).body;
  assert.equal(q.can_pay_now, false);
  assert.equal(q.short_by, 3400);
  const r = await s.api.post('/v1/game_pay/start', { ...GAME, currency: 'INR' });
  assert.notEqual(r.body.status, 'paid', JSON.stringify(r.body));
  assert.equal(await lotRemaining(s, 'pay-usd-cs9'), 4300);
  assert.equal((await s.db.first('SELECT COUNT(*) n FROM hold')).n, 0);
});

test('CS10: INR credit + INR game -> paid, the INR lot is spent', async () => {
  const s = await gameWorld();
  await buy(s.api, 'a@x.com', 4300, 'pay-inr-cs10');
  await s.db.run("UPDATE lot SET currency = 'INR' WHERE source_ref = 'pay-inr-cs10'");
  const r = await s.api.post('/v1/game_pay/start', { ...GAME, currency: 'INR' });
  assert.equal(r.body.status, 'paid', JSON.stringify(r.body));
  assert.equal(await lotRemaining(s, 'pay-inr-cs10'), 900);
});

test('CS11 (mirror): INR credit + US$ game start -> stays unpaid, the INR lot is untouched', async () => {
  const s = await gameWorld();
  await buy(s.api, 'a@x.com', 4300, 'pay-inr-cs11');
  await s.db.run("UPDATE lot SET currency = 'INR' WHERE source_ref = 'pay-inr-cs11'");
  const r = await s.api.post('/v1/game_pay/start', { ...GAME, currency: 'USD' });
  assert.notEqual(r.body.status, 'paid', JSON.stringify(r.body));
  assert.equal(await lotRemaining(s, 'pay-inr-cs11'), 4300);
});

test('CS12 (mirror): US$ credit + US$ game -> paid', async () => {
  const s = await gameWorld();
  await buy(s.api, 'a@x.com', 4300, 'pay-usd-cs12');
  const r = await s.api.post('/v1/game_pay/start', { ...GAME, currency: 'USD' });
  assert.equal(r.body.status, 'paid', JSON.stringify(r.body));
  assert.equal(await lotRemaining(s, 'pay-usd-cs12'), 900);
});
