// Owner decisions 6 Dec 2026: INR (India) and US$ (rest of world). One price list: housie common.js TB.PACKS.
// US$ prices come from that table, never from the exchange rate; credits keep the currency they were paid in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, bal, buy } from './helpers.js';
import { USD_PACKS } from '../src/settings.js';

// [credits, INR paise, US$ cents] = TB.PACKS (sizes 100..10000 games -> credits = US$ cents)
const TABLE = [[3400, 239900, 3400], [5100, 349900, 5100], [6700, 469900, 6700], [8400, 589900, 8400], [10100, 709900, 10100], [16900, 1179900, 16900], [25300, 1769900, 25300], [42100, 2949900, 42100]];
const INR_PACKS = Object.fromEntries(TABLE.map(([c, inr]) => [c, inr]));

test('C1: every size quotes the exact table figure in both currencies', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { inr_packs: INR_PACKS });
  for (const [c, inr, usd] of TABLE) {
    const q = await s.read.get(`/v1/quote?credits=${c}`);
    assert.equal(q.body.inr_minor, inr, `INR ${c}`);
    assert.equal(q.body.usd_minor, usd, `USD ${c}`);
    assert.equal(USD_PACKS[c], usd);
  }
});

test('C2: a US$ order is priced from the table even when the exchange rate is stale', async () => {
  const s = await setup();
  await s.db.run("UPDATE tenant_setting SET value = '\"stale\"' WHERE key = 'fx_state'").catch(() => {});
  for (const [c, , usd] of TABLE) {
    const o = await s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: c, currency: 'USD', order_ref: `u${c}` });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    assert.equal(o.body.amount_minor, usd);
    assert.equal(o.body.currency, 'USD');
    assert.equal(o.body.fixed_price, true);
  }
});

test('C3: an unsupported currency is refused', async () => {
  const s = await setup();
  const o = await s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: 3400, currency: 'EUR', order_ref: 'e1' });
  assert.equal(o.status, 400);
  assert.equal(o.body.error.code, 'bad_currency');
});

test('C4: the balance shows the paid currency; returned credits come back in that same currency', async () => {
  const s = await setup();
  await buy(s.api, 'a@x.com', 1000, 'pay-usd-1');
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.by_currency.USD, 1000);
  const r = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'o1', amount_minor: 1000, currency: 'USD' });
  await s.api.post('/v1/spend/capture', { hold_id: r.body.hold_id });
  const back = await s.api.post('/v1/refund', { type: 'order', hold_id: r.body.hold_id });
  assert.equal(back.status, 200);
  assert.equal(back.body.returned_lots[0].currency, 'USD');
  const lot = await s.db.first("SELECT currency FROM lot WHERE source = 'reinstate'");
  assert.equal(lot.currency, 'USD');
  const e = await s.db.first("SELECT currency FROM entry WHERE kind = 'reinstate'");
  assert.equal(e.currency, 'USD');
  assert.equal((await bal(s.api, 'a@x.com')).by_currency.USD, 1000);
});

test('C5: a pay link keeps the host\'s currency; the payee sees the table figure in it; anything else is refused', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { inr_packs: INR_PACKS });
  const cat = (await s.db.first('SELECT product, item, credits FROM catalogue_item WHERE active = 1 ORDER BY credits LIMIT 1'));
  assert.ok(cat, 'a catalogue item');
  const mk = (ref, currency) => s.api.post('/v1/game_pay/link', { order_ref: ref, product: cat.product, item: cat.item, email: 'org@x.com', ...(currency ? { currency } : {}) });
  const l = await mk('G-USD-1', 'USD');
  assert.equal(l.status, 200, JSON.stringify(l.body));
  const info = await s.api.get(`/v1/game_pay/link?token=${l.body.token}`);
  assert.equal(info.body.currency, 'USD');
  assert.equal(info.body.amount_minor, USD_PACKS[Object.keys(USD_PACKS).map(Number).find((c) => c >= cat.credits)]);
  const l2 = await mk('G-DEF-1');
  assert.equal((await s.api.get(`/v1/game_pay/link?token=${l2.body.token}`)).body.currency, 'INR');
  assert.equal((await mk('G-EUR-1', 'EUR')).status, 400);
});

test('C6: starting a pay link opens the order in the link currency; another currency is refused; a legacy link stays INR', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { inr_packs: INR_PACKS });
  const cat = (await s.db.first('SELECT product, item, credits FROM catalogue_item WHERE active = 1 ORDER BY credits LIMIT 1'));
  const mk = (ref, currency) => s.api.post('/v1/game_pay/link', { order_ref: ref, product: cat.product, item: cat.item, email: 'org@x.com', ...(currency ? { currency } : {}) });
  const start = (token, currency) => s.api.post('/v1/game_pay/link/start', { token, payer_email: 'payee@x.com', ...(currency ? { currency } : {}) });
  // a US$ link started with no currency opens a US$ order, for the amount the payee was shown
  const u = (await mk('G-USD-S1', 'USD')).body.token;
  const shown = (await s.api.get(`/v1/game_pay/link?token=${u}`)).body;
  const go = await start(u);
  assert.equal(go.status, 200, JSON.stringify(go.body));
  assert.equal(go.body.order.currency, 'USD');
  assert.equal(go.body.order.amount_minor, shown.amount_minor);
  // a US$ link started with INR is refused, both on start and on view
  const u2 = (await mk('G-USD-S2', 'USD')).body.token;
  const bad = await start(u2, 'INR');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error?.code, 'bad_currency', JSON.stringify(bad.body));
  assert.equal((await s.api.get(`/v1/game_pay/link?token=${u2}&currency=INR`)).status, 400);
  // a legacy link (no stored currency) still opens INR
  const leg = (await mk('G-LEG-S1')).body.token;
  await s.db.run('UPDATE game_pay_link SET currency = NULL');
  const lg = await start(leg);
  assert.equal(lg.status, 200, JSON.stringify(lg.body));
  assert.equal(lg.body.order.currency, 'INR');
});
