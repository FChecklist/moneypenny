// 0.5.5 (audit D4): game_pay/start refuses an unsupported currency like game_pay/quote does, before anything is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, buy } from './helpers.js';

const ORG = 'org@example.com';
const BAD = ['EUR', 'inr', 'usd', '', 5];
const BODY = { order_ref: 'G-1', product: 'tambola', item: 'game_standard', email: ORG };
const TABLES = ['account', 'game_pay', 'purchase_order', 'hold', 'ledger_entry', 'outbox', 'audit_log', 'idempotency'];

async function world() {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'game_standard', credits: 3400 });
  return s;
}
async function counts(s) {
  const names = (await s.db.all("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
  const out = {};
  for (const t of TABLES.filter((t) => names.includes(t))) out[t] = (await s.db.first(`SELECT COUNT(*) n FROM ${t}`)).n;
  assert.ok('account' in out && 'game_pay' in out && 'outbox' in out && 'purchase_order' in out);
  return out;
}
async function funded(s) {
  await buy(s.api, ORG, 3400, 'pay_1');
  await s.db.run("UPDATE lot SET currency = 'INR' WHERE source_ref = 'pay_1'");
}

test('SC1: a bad currency gets the same 400 as quote and writes nothing (new person, new game)', async () => {
  const s = await world();
  const before = await counts(s);
  const quote = await s.api.get(`/v1/game_pay/quote?order_ref=G-1&product=tambola&item=game_standard&email=${ORG}&currency=EUR`);
  assert.equal(quote.status, 400);
  for (const currency of BAD) {
    const r = await s.api.post('/v1/game_pay/start', { ...BODY, currency });
    assert.equal(r.status, 400, `currency ${JSON.stringify(currency)}`);
    assert.deepEqual(r.body, quote.body);
  }
  assert.deepEqual(await counts(s), before);
});

test('SC2: a bad currency leaves an open game and its order untouched', async () => {
  const s = await world();
  assert.equal((await s.api.post('/v1/game_pay/start', BODY)).status, 200);
  const row = () => s.db.first("SELECT * FROM game_pay WHERE game_ref = 'G-1'");
  const [before, g] = [await counts(s), await row()];
  assert.equal((await s.api.post('/v1/game_pay/start', { ...BODY, currency: 'EUR' })).body.error.code, 'bad_currency');
  assert.deepEqual(await counts(s), before);
  assert.deepEqual(await row(), g);
});

test('SC3: INR, USD, null and no currency are accepted as before', async () => {
  for (const [extra, status, orderCur] of [[{}, 'paid', null], [{ currency: null }, 'paid', null], [{ currency: 'INR' }, 'paid', null], [{ currency: 'USD' }, 'awaiting_payment', 'USD']]) {
    const s = await world();
    await funded(s); // an INR credit: it pays an INR game, never a US$ one
    const r = await s.api.post('/v1/game_pay/start', { ...BODY, ...extra });
    assert.equal(r.status, 200, JSON.stringify(extra));
    assert.equal(r.body.status, status, JSON.stringify(extra));
    assert.equal(r.body.order?.currency ?? null, orderCur);
  }
});

test('SC4: asking again about a paid game answers it as before, whatever the currency says', async () => {
  const s = await world();
  await funded(s);
  const first = await s.api.post('/v1/game_pay/start', BODY, { idem: 'k-start-1' });
  assert.equal(first.body.paid, true);
  const replay = await s.api.post('/v1/game_pay/start', BODY, { idem: 'k-start-1' });
  assert.equal(replay.headers.get('idempotent-replay'), 'true');
  assert.deepEqual(replay.body, first.body);
  for (const currency of [undefined, 'INR', 'USD', 'EUR']) {
    const again = await s.api.post('/v1/game_pay/start', { ...BODY, currency });
    assert.equal(again.status, 200, String(currency));
    assert.deepEqual(again.body, first.body);
  }
  // someone else's request about that paid game with a bad currency still writes nothing
  const before = await counts(s);
  assert.equal((await s.api.post('/v1/game_pay/start', { ...BODY, email: 'other@example.com', currency: 'EUR' })).status, 400);
  assert.deepEqual(await counts(s), before);
});
