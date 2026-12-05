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
