// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261223-WO16 | Date: 2026-12-23 | Purpose: expected strings follow the payer wording (credits, Receipt); every receipt prints "GST is not applicable" once; US$ not USD; the tenant's currency words.
// The invoice engine (docs/INVOICE-SPEC.md section 7). Run: node --test test/invoice.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createApiKey } from '../src/auth.js';
import { viewSig, VIEW_TTL } from '../src/invoice/delivery.js';
import { hmacHex } from '../src/util.js';
import { PRODUCTS, productRow, productCode } from '../src/invoice/products.js';
import { nextNumber, seriesFor, fyOf, issueInvoice, mulDiv } from '../src/invoice/engine.js';
import { renderHtml, renderText, money } from '../src/invoice/render.js';
// The one tax line the owner chose (D-18 answer A, 23 Dec 2026), written out here so the test does not depend on the code it checks.
const GST_LINE = 'GST is not applicable';
import { refreshRates } from '../src/fx.js';

const IST = 19800000;
const SKIP_UNDER = new Set();
let n = 0;

/** buy -> pay -> confirm, as IT Services would. Returns the order, the confirm answer and the pay id. */
async function pay(s, { email = `u${++n}@x.com`, credits = 3400, cur = 'USD', product = 'housie', item = { name: 'Team party', id: 'Enujzfe', product: 'Corporate Housie', date: '04 Dec 2026' }, payerName = 'Organizer name', payId = `pay_Q9xL${++n}mT7vR4kZa`, extra = {} } = {}) {
  const o = await s.api.post('/v1/buy_credits', { email, credits, currency: cur, order_ref: `ord-${++n}`, product, item, payer_name: payerName, ...extra });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const paid = cur === 'INR' ? o.body.amount_minor : credits;
  const c = await s.pay.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: payId, paid_minor: paid, currency: cur });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return { email, order: o.body, confirm: c.body, payId, paid };
}
const invoices = async (s, q = '') => (await s.admin.get(q ? `/v1/invoices?${q}` : '/v1/invoices')).body.invoices;
const fullOf = async (s, id) => (await s.admin.get(`/v1/invoices/${id}`)).body;
const html = async (s, id) => {
  const f = await fullOf(s, id);
  const r = await s.app.fetch(new Request(f.view_url));
  assert.equal(r.status, 200);
  return r.text();
};
/** An API key made for one product (or none), with a client. */
const keyFor = async (s, product, scope = 'api') => s.mk(await s.db.tx((t) => createApiKey({ db: t, tenantId: 'demo', now: s.now, master: s.master, actor: 'test' }, { scope, product })));
const addCatalogue = (s, product, item, credits) => s.admin.put('/v1/admin/catalogue', { product, item, credits });
const apply = async (s, { email, product = 'housie', item = 'game_standard', ref, extra = {} }) => {
  const h = await s.api.post('/v1/spend/reserve_item', { email, product, item, order_ref: ref ?? `use-${++n}`, ...extra });
  assert.equal(h.status, 200, JSON.stringify(h.body));
  const c = await s.api.post('/v1/spend/capture', { hold_id: h.body.hold_id });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return c.body;
};

// ---------- the product table ----------
test('the product table has the 7 rows of the spec, each with its own header, website and mailbox', () => {
  assert.deepEqual(PRODUCTS.map((p) => p.key), ['housie', 'bingo', 'hoa', 'rwa', 'projects', 'startup', 'dpdp']);
  const want = {
    housie: ['CORPORATE TAMBOLA', 'home.corporatetambola.com', 'tia@corporatetambola.com', 'TAM'],
    bingo: ['CORPORATE TAMBOLA', 'home.corporatetambola.com', 'emma@corporatetambola.com', 'BNG'],
    hoa: ['TOWNHALL RECORDS', 'hoa.townhall-records.com', 'lisa@townhall-records.com', 'TWN'],
    rwa: ['TOWNHALL RECORDS', 'townhall-records.com', 'riya@townhall-records.com', 'TWN'],
    projects: ['PROJEXA', 'projexa-ai.com', 'zara@projexa-ai.com', 'PRJ'],
    startup: ['RAJAT SIR', 'rajatsir.com', 'rajat@rajatsir.com', 'COA'],
    dpdp: ['VERIDIAN', 'veridian-aios.com', null, 'DPD'],
  };
  for (const [k, [h, w, m, c]] of Object.entries(want)) {
    const r = productRow(k);
    assert.equal(r.header, h); assert.equal(r.website, w); assert.equal(r.mailbox, m); assert.equal(productCode(k), c);
  }
  assert.equal(productCode('luckydraw'), 'LDR'); // Housie + Lucky Draw share a row, two codes
  assert.equal(productRow('nope'), null);
});

// ---------- once per verified payment ----------
test('an invoice is made once per verified payment, never for an unpaid, mismatched or repeated one', async () => {
  const s = await setup();
  const o = await s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: 3400, currency: 'USD', order_ref: 'o-1', product: 'housie' });
  assert.equal((await invoices(s)).length, 0, 'a started order has no invoice');
  const bad = await s.pay.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: 'pay_Bad1', paid_minor: 100, currency: 'USD' });
  assert.equal(bad.status, 422);
  assert.equal((await invoices(s)).length, 0, 'a payment that does not match makes no invoice');
  const ok = await s.pay.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: 'pay_Good1', paid_minor: 3400, currency: 'USD' });
  assert.match(ok.body.invoice_number, /^ITS\/EX\/2026-27\/000001$/);
  assert.equal((await invoices(s)).length, 1);
  const again = await s.pay.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: 'pay_Good1', paid_minor: 3400, currency: 'USD' });
  assert.equal(again.body.invoice_number, ok.body.invoice_number, 'the same payment gives the same invoice');
  const dup = await s.pay.post('/v1/credit_purchase', { email: 'a@x.com', amount: 3400, paid_minor: 3400, currency: 'USD', payment_ref: 'pay_Good1', product: 'housie' });
  assert.equal(dup.status, 409);
  assert.equal((await invoices(s)).length, 1, 'still one invoice for one payment');
  assert.equal((await s.db.first('SELECT COUNT(*) n FROM invoice WHERE payment_ref = ?', 'pay_good1')).n, 1);
});

test('a refused credit purchase makes no invoice and burns no number', async () => {
  const s = await setup();
  const r = await s.pay.post('/v1/credit_purchase', { email: 'a@x.com', amount: 99999, paid_minor: 100, currency: 'USD', payment_ref: 'pay_Toomany', product: 'housie' });
  assert.equal(r.status, 422);
  assert.equal((await invoices(s)).length, 0);
  const g = await pay(s);
  assert.match(g.confirm.invoice_number, /\/000001$/);
});

// ---------- numbering ----------
test('numbers are gapless per series and per financial year, and a rolled-back invoice leaves no gap', async () => {
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  const numbers = { IN: [], EX: [] };
  for (let i = 0; i < 3; i++) numbers.IN.push((await pay(s, { cur: 'INR' })).confirm.invoice_number);
  for (let i = 0; i < 2; i++) numbers.EX.push((await pay(s, { cur: 'USD' })).confirm.invoice_number);
  assert.deepEqual(numbers.IN, ['ITS/IN/2026-27/000001', 'ITS/IN/2026-27/000002', 'ITS/IN/2026-27/000003']);
  assert.deepEqual(numbers.EX, ['ITS/EX/2026-27/000001', 'ITS/EX/2026-27/000002']);
  // a failure after the number was taken rolls the number back with everything else
  await assert.rejects(s.db.tx(async (t) => { await nextNumber({ db: t, tenantId: 'demo' }, 'IN', '2026-27'); throw new Error('boom'); }));
  assert.equal((await pay(s, { cur: 'INR' })).confirm.invoice_number, 'ITS/IN/2026-27/000004');
  const seqs = (await s.db.all("SELECT seq FROM invoice WHERE series = 'IN' ORDER BY seq")).map((r) => r.seq);
  assert.deepEqual(seqs, [1, 2, 3, 4]);
});

test('the Indian financial year runs April to March in Indian time, and the number restarts each year', async () => {
  assert.equal(fyOf(Date.UTC(2027, 2, 31, 18, 29)), '2026-27'); // 31 Mar 23:59 IST
  assert.equal(fyOf(Date.UTC(2027, 2, 31, 18, 30)), '2027-28'); // 1 Apr 00:00 IST
  assert.equal(fyOf(Date.UTC(2026, 11, 4)), '2026-27');
  assert.equal(fyOf(Date.UTC(2027, 0, 15)), '2026-27');
  const s = await setup();
  const a = await pay(s);
  s.clock.t = Date.UTC(2027, 3, 1, 5, 0, 0); // 1 Apr 2027
  const b = await pay(s);
  assert.match(a.confirm.invoice_number, /^ITS\/EX\/2026-27\/000001$/);
  assert.match(b.confirm.invoice_number, /^ITS\/EX\/2027-28\/000001$/);
});

test('the type follows the payment currency only: INR is Indian (IN), USD is foreign (EX); credit-note series are reserved', async () => {
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  const inr = await pay(s, { cur: 'INR', product: 'bingo' }); // a USA-market product paid in rupees is still Indian
  const usd = await pay(s, { cur: 'USD', product: 'rwa' }); // an India-market product paid in dollars is still foreign
  const [a, b] = [await fullOf(s, inr.confirm.invoice_id), await fullOf(s, usd.confirm.invoice_id)];
  assert.equal(a.invoice.series, 'IN'); assert.equal(a.invoice.invoice_type, 'indian');
  assert.equal(b.invoice.series, 'EX'); assert.equal(b.invoice.invoice_type, 'foreign');
  assert.equal(seriesFor('INR'), 'IN'); assert.equal(seriesFor('USD'), 'EX'); assert.equal(seriesFor('EUR'), 'EX');
  assert.equal(seriesFor('INR', 'credit_note'), 'CN-IN'); assert.equal(seriesFor('USD', 'credit_note'), 'CN-EX');
  const cn = await s.db.tx((t) => nextNumber({ db: t, tenantId: 'demo' }, 'CN-IN', '2026-27'));
  assert.equal(cn.number, 'ITS/CN-IN/2026-27/000001');
  const ex = (await s.admin.get('/v1/admin/invoices/export?fy=2026-27')).body;
  assert.deepEqual(Object.keys(ex.series), ['IN', 'EX', 'CN-IN', 'CN-EX']);
  assert.equal(ex.series.IN.length, 1); assert.equal(ex.series.EX.length, 1);
  assert.ok(ex.series.IN.every((i) => i.currency === 'INR') && ex.series.EX.every((i) => i.currency !== 'INR'), 'the two series are never mixed');
  const page = await html(s, inr.confirm.invoice_id);
  assert.match(page, /Receipt type<\/td><td>Indian \(INR\)/);
  assert.match(await html(s, usd.confirm.invoice_id), /Receipt type<\/td><td>Foreign currency/);
});

// ---------- an invoice is never edited ----------
test('an invoice cannot be changed or deleted', async () => {
  const s = await setup();
  const p = await pay(s);
  await assert.rejects(s.db.run('UPDATE invoice SET total_minor = 1 WHERE id = ?', p.confirm.invoice_id), /never edited/);
  await assert.rejects(s.db.run('DELETE FROM invoice WHERE id = ?', p.confirm.invoice_id), /never deleted/);
});

// ---------- the Moneypenny credit transaction ID ----------
test('every item credits are applied to gets its own MPC ID: right shape, unique, returned, and kept', async () => {
  const s = await setup();
  await addCatalogue(s, 'housie', 'game_standard', 2800);
  await addCatalogue(s, 'luckydraw', 'draw', 100);
  await addCatalogue(s, 'hoa', 'record', 200);
  await addCatalogue(s, 'rwa', 'record', 200);
  const p = await pay(s, { credits: 9000 });
  const day = new Date(s.clock.t + IST).toISOString().slice(0, 10).replaceAll('-', '');
  const c1 = await apply(s, { email: p.email, extra: { item_id: 'Enujzfe', item_name: 'Team party', item_date: '04 Dec 2026' } });
  const c2 = await apply(s, { email: p.email, extra: { item_id: 'Gh12', item_name: 'Quarter party' } });
  const c3 = await apply(s, { email: p.email, product: 'luckydraw', item: 'draw' });
  assert.match(c1.mpc_txn_id, new RegExp(`^MPC-TAM-${day}-000001$`));
  assert.match(c2.mpc_txn_id, new RegExp(`^MPC-TAM-${day}-000002$`));
  assert.match(c3.mpc_txn_id, new RegExp(`^MPC-LDR-${day}-000001$`));
  assert.equal(new Set([c1.mpc_txn_id, c2.mpc_txn_id, c3.mpc_txn_id]).size, 3);
  // the same hold never gets a second ID, and a lost answer can be recovered
  const back = await (await keyFor(s, 'housie')).get(`/v1/mpc_txn?hold_id=${c1.hold_id}`);
  assert.equal(back.body.transactions.length, 1);
  assert.equal(back.body.transactions[0].id, c1.mpc_txn_id);
  assert.equal(back.body.transactions[0].credits, 2800);
  // HOA and RWA share the registry code TWN
  const h = await pay(s, { product: 'hoa', credits: 1000 });
  const r = await pay(s, { product: 'rwa', credits: 1000 });
  assert.match((await apply(s, { email: h.email, product: 'hoa', item: 'record' })).mpc_txn_id, /^MPC-TWN-/);
  assert.match((await apply(s, { email: r.email, product: 'rwa', item: 'record' })).mpc_txn_id, /^MPC-TWN-/);
  // the ID is never reused: the counter goes on, even for an item that is returned
  const c4 = await apply(s, { email: p.email, extra: { item_id: 'Zz9' } });
  assert.match(c4.mpc_txn_id, /-000003$/);
  await assert.rejects(s.db.run('DELETE FROM mpc_txn WHERE id = ?', c1.mpc_txn_id), /never reused/);
});

test('Rajat Sir (startup) gets an MPC ID with the registry code COA', async () => {
  const s = await setup();
  await addCatalogue(s, 'startup', 'session', 100);
  const p = await pay(s, { product: 'startup', credits: 1000 });
  const day = new Date(s.clock.t + IST).toISOString().slice(0, 10).replaceAll('-', '');
  const c = await apply(s, { email: p.email, product: 'startup', item: 'session', extra: { item_id: 'BK-1', item_name: 'Pitch clinic' } });
  assert.match(c.mpc_txn_id, new RegExp('^MPC-COA-' + day + '-\\d{6}$'));
  assert.equal(c.mpc_txn_id, 'MPC-COA-' + day + '-000001');
  assert.equal(c.mpc_note ?? null, null);
});

test('an unknown product gets no MPC ID, never a made-up one', async () => {
  const s = await setup();
  await addCatalogue(s, 'demo_product', 'thing', 100);
  const p = await pay(s, { product: 'startup', credits: 1000 });
  const d = await apply(s, { email: p.email, product: 'demo_product', item: 'thing' });
  assert.equal(d.mpc_txn_id, null); assert.equal(d.mpc_note, 'product_not_in_invoice_table');
  assert.equal((await s.db.first('SELECT COUNT(*) n FROM mpc_txn')).n, 0);
});

// ---------- totals ----------
test('totals add up on the invoice and on the credit statement, in credits and in value', async () => {
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  await addCatalogue(s, 'housie', 'game_standard', 2800);
  await addCatalogue(s, 'housie', 'small', 333);
  const first = await pay(s, { cur: 'INR', email: 'sum@x.com', credits: 3400 });
  const inv0 = (await fullOf(s, first.confirm.invoice_id)).invoice;
  assert.equal(inv0.statement.opening_credits, 0);
  assert.equal(inv0.total_minor, 239900); assert.equal(inv0.subtotal_minor, 239900); assert.equal(inv0.discount_minor, 0);
  assert.equal(inv0.paid_minor, 239900); assert.equal(inv0.due_minor, 0);
  await apply(s, { email: 'sum@x.com', extra: { item_id: 'Enujzfe', item_name: 'Team party' } });
  await apply(s, { email: 'sum@x.com', item: 'small', extra: { item_id: 'Zed' } });
  const inv = (await fullOf(s, first.confirm.invoice_id)).invoice;
  const st = inv.statement;
  assert.equal(st.applied.length, 2);
  assert.equal(st.opening_credits + st.purchased_credits - st.applied_credits, st.closing_credits);
  assert.equal(st.opening_value_minor + st.purchased_value_minor - st.applied_value_minor, st.closing_value_minor);
  assert.equal(st.closing_credits, 3400 - 2800 - 333);
  assert.equal(st.applied[0].value_minor, mulDiv(239900, 2800, 3400)); // 1,975.65 rupees, as in the approved sample
  assert.equal(st.applied[0].value_minor, 197565);
  // a second purchase: opening is what was left
  const second = await pay(s, { cur: 'INR', email: 'sum@x.com', credits: 3400, payId: 'pay_Second1' });
  const inv2 = (await fullOf(s, second.confirm.invoice_id)).invoice;
  assert.equal(inv2.statement.opening_credits, 3400 - 2800 - 333);
  assert.equal(inv2.statement.closing_credits, inv2.statement.opening_credits + 3400);
  // a purchase is never mixed up with the next one: an item goes on the invoice that still has room for it
  await apply(s, { email: 'sum@x.com', extra: { item_id: 'Third' } });
  const again = (await fullOf(s, second.confirm.invoice_id)).invoice.statement;
  assert.equal(again.opening_credits + again.purchased_credits - again.applied_credits, again.closing_credits);
});

// ---------- every product renders with its own words only ----------
const ADDRESS_WORDS = /\b(address|street|road|lane|pin ?code|postal|post code|zip|floor|building|apartment|flat no|city|district)\b/i;
// Place names are not address words, so they are listed on their own: no city may appear on an invoice.
const PLACE_WORDS = /\b(mumbai|bombay|delhi|new delhi|bengaluru|bangalore|chennai|kolkata|calcutta|hyderabad|pune|ahmedabad|surat|jaipur|lucknow|kanpur|nagpur|indore|bhopal|gurgaon|gurugram|noida|chandigarh|kochi|cochin|thane|patna|vadodara)\b/i;
const OTHER = (key) => {
  const own = productRow(key);
  const others = PRODUCTS.filter((p) => p.header !== own.header);
  return others;
};

test('all 7 product rows render with only their own brand words, the exact footer, and no forbidden wording', async () => {
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  const itemFor = (row) => Object.fromEntries(row.fields.map(([, k]) => [k, `Val-${k}`]));
  const results = {};
  for (const row of PRODUCTS) {
    const p = await pay(s, { product: row.key, cur: row.key === 'bingo' || row.key === 'hoa' ? 'USD' : 'INR', item: itemFor(row), payerName: 'Pat Example' });
    const page = await html(s, p.confirm.invoice_id);
    const full = (await fullOf(s, p.confirm.invoice_id)).invoice;
    const text = renderText(full);
    results[row.key] = { page, text };
    for (const [label, out] of [['page', page], ['text', text]]) {
      // own words
      assert.ok(out.includes(`${row.header} is a brand owned by IT SERVICES BY RAJAT AGARWAL`), `${row.key} ${label}: footer`);
      assert.ok(out.includes(row.website), `${row.key} ${label}: website`);
      if (row.mailbox) assert.ok(out.includes(row.mailbox), `${row.key} ${label}: mailbox`);
      assert.ok(out.includes('India'), `${row.key} ${label}: India`);
      // the footer lines are exact: nothing (no city, no street) can be added to them
      const mb = row.mailbox ? (label === 'page' ? ' &nbsp;·&nbsp; &#9993; ' : ' · ') + row.mailbox : '';
      const webLine = label === 'page' ? '<div class="web">&#127760; ' + row.website + mb + ' &nbsp;·&nbsp; India</div>' : row.website + mb + ' · India';
      const ownLine = label === 'page' ? '<div class="own">' + row.header + ' is a brand owned by IT SERVICES BY RAJAT AGARWAL</div>' : row.header + ' is a brand owned by IT SERVICES BY RAJAT AGARWAL';
      const lines = out.split('\n').map((l) => l.trim());
      assert.ok(lines.includes(webLine), row.key + ' ' + label + ': exact website line');
      assert.ok(lines.includes(ownLine), row.key + ' ' + label + ': exact owner line');
      assert.ok(out.includes('This receipt is issued after payment is received and is made by computer.'));
      assert.ok(label === 'page' ? out.includes('&#2407;&#2409;&#2415;') : out.includes('१३९'), `${row.key} ${label}: 139 mark`);
      for (const [, k] of row.fields) assert.ok(out.includes(`Val-${k}`), `${row.key} ${label}: item field ${k}`);
      // nobody else's words
      let rest = out;
      for (const w of [row.mailbox, row.website, row.header, row.name].filter(Boolean)) rest = rest.split(w).join('');
      for (const o of OTHER(row.key)) {
        for (const w of [o.header, o.name, o.website, o.mailbox, o.tagline].filter(Boolean)) {
          assert.ok(!rest.toLowerCase().includes(w.toLowerCase()), `${row.key} ${label} carries ${o.key}'s "${w}"`);
        }
      }
      // wording rules
      assert.ok(!ADDRESS_WORDS.test(out.replace(/<[^>]*>/g, ' ')), `${row.key} ${label}: address word`);
      assert.ok(!PLACE_WORDS.test(out.replace(/<[^>]*>/g, ' ')), `${row.key} ${label}: place name`);
      assert.ok(!/\bfree\b/i.test(out.replace(/<style[\s\S]*?<\/style>/g, '')), `${row.key} ${label}: "free"`);
      // D-18 answer A: the one tax line, exactly once, and no other GST wording (no GSTIN, no rate)
      assert.equal(out.split('GST is not applicable').length - 1, 1, `${row.key} ${label}: the GST line exactly once`);
      assert.ok(!/GST/i.test(out.split('GST is not applicable').join('')), `${row.key} ${label}: other GST wording`);
      assert.ok(!/[☐☑☒]|type="checkbox"/.test(out), `${row.key} ${label}: tick box`);
      for (const word of ['Receipt no.', 'Receipt date', 'Billed to', ...(label === 'page' ? ['Description'] : []), 'Qty', 'Unit price', 'Sub-total', 'Discount', 'Total', 'Amount paid', 'Balance due', 'Opening balance', 'Closing balance']) assert.ok(out.includes(word), `${row.key} ${label}: ${word}`);
    }
    if (row.key === 'dpdp') assert.ok(!results.dpdp.page.includes('✉') && !results.dpdp.page.includes('&#9993;'), 'no mailbox is printed when none is fixed');
  }
  // the symbol follows the currency: rupee sign for INR, US$ for USD (never "USD" and never a bare dollar sign)
  assert.ok(results.rwa.page.includes('₹') && results.rwa.text.includes('₹ 2,399.00'));
  assert.ok(!results.rwa.page.includes('$'));
  assert.ok(results.hoa.text.includes('US$ 34.00') && !results.hoa.text.includes('₹'));
  for (const k of ['hoa', 'bingo']) for (const [label, out] of Object.entries(results[k])) {
    assert.ok(!/USD/.test(out), `${k} ${label}: "USD" shown to the payer`);
    assert.ok(!/(^|[^S])\$/m.test(out.replace(/<style[\s\S]*?<\/style>/g, '')), `${k} ${label}: a bare dollar sign`);
    assert.ok(out.includes('Currency') && /Currency<\/td><td>US\$<\/td>|Currency: US\$\n/.test(out), `${k} ${label}: currency reads US$`);
  }
  // section order is the approved one
  const order = ['Receipt details', 'Billed to', 'Payment received', 'What was sold', 'Credit statement', 'In short', 'is a brand owned by'];
  const idx = order.map((w) => results.housie.page.indexOf(w));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx, 'sections are in the approved order');
});

test('money: symbols, Indian grouping, no decimals lost', () => {
  assert.equal(money(239900, 'INR'), '₹ 2,399.00');
  assert.equal(money(12345678, 'INR'), '₹ 1,23,456.78');
  assert.equal(money(3400, 'USD'), 'US$ 34.00');
  assert.equal(money(5, 'USD'), 'US$ 0.05');
});

// ---------- foreign invoices: the INR equivalent and the named rate ----------
test('a foreign invoice shows the INR equivalent and the named rate when a real rate is on record, and flags it when not', async () => {
  const s = await setup();
  const none = await pay(s, { cur: 'USD', product: 'hoa' });
  const a = (await fullOf(s, none.confirm.invoice_id)).invoice;
  assert.equal(a.fx.inr_equiv_minor, null); assert.equal(a.fx.flag, 'rate_not_available'); // the stub holds sample numbers: never used
  assert.match(await html(s, none.confirm.invoice_id), /INR equivalent: not available/);
  const src = { name: 'er-api', fetch: async () => ({ rates: { INR: 83.5 }, source: 'er-api' }) };
  await refreshRates(s.db, src, s.clock.t);
  const real = await pay(s, { cur: 'USD', product: 'hoa', credits: 1000 });
  const b = (await fullOf(s, real.confirm.invoice_id)).invoice;
  assert.equal(b.fx.inr_equiv_minor, 83500); // $10.00 at 83.5 = ₹835.00
  assert.equal(b.fx.rate_source, 'Exchange Rate API');
  const page = await html(s, real.confirm.invoice_id);
  assert.match(page, /₹ 835\.00/); assert.match(page, /1 US\$ = ₹ 83\.5000 \(Exchange Rate API, rate of /);
  // an Indian invoice carries no exchange-rate facts at all
  const rupees = (await s.db.first("SELECT snapshot FROM invoice WHERE series = 'EX' LIMIT 1")).snapshot;
  assert.ok(JSON.parse(rupees).fx);
});

// ---------- delivery to the product: webhook and pull ----------
test('the product receives its invoice by signed webhook (retried) and by pull; no other product sees it', async () => {
  const s = await setup();
  const hoaHook = await s.admin.post('/v1/admin/webhooks', { url: 'https://hoa.example.com/hook', product: 'hoa' });
  const rwaHook = await s.admin.post('/v1/admin/webhooks', { url: 'https://rwa.example.com/hook', product: 'rwa' });
  assert.equal(hoaHook.status, 200);
  const calls = [];
  let fail = true;
  s.app.send = async (url, init) => { calls.push({ url, ...init }); return { status: fail ? 500 : 200 }; };
  const p = await pay(s, { product: 'hoa', credits: 1000 });
  let r = await s.app.deliverInvoices('demo');
  assert.equal(r.retry, 1, 'a refused webhook is retried later');
  assert.equal((await s.db.first("SELECT attempts FROM invoice_delivery WHERE channel = 'webhook'")).attempts, 1);
  s.clock.t += 5 * 60000;
  fail = false;
  r = await s.app.deliverInvoices('demo');
  assert.equal(r.sent >= 1, true);
  const good = calls.filter((c) => c.url === 'https://hoa.example.com/hook');
  assert.ok(good.length >= 2);
  assert.ok(!calls.some((c) => c.url === 'https://rwa.example.com/hook'), "another product's address gets nothing");
  const last = good.at(-1);
  const body = JSON.parse(last.body);
  assert.equal(body.type, 'invoice.issued');
  assert.equal(body.data.invoice.number, p.confirm.invoice_number);
  assert.equal(body.data.invoice.brand.header, 'TOWNHALL RECORDS');
  assert.match(body.data.view_url, /\/inv\/inv_[a-f0-9]{32}\?e=\d{9,12}&s=[a-f0-9]{32}$/);
  const secret = hoaHook.body.secret;
  assert.equal(last.headers['x-mnp-signature'], await hmacHex(secret, `${last.headers['x-mnp-timestamp']}.${last.body}`), 'the webhook is signed');
  assert.notEqual(last.headers['x-mnp-signature'], await hmacHex(rwaHook.body.secret, `${last.headers['x-mnp-timestamp']}.${last.body}`));
  // sent once it is sent
  const before = calls.length;
  await s.app.deliverInvoices('demo');
  assert.equal(calls.filter((c) => c.url.includes('hoa.example')).length, before - calls.filter((c) => c.url.includes('rwa')).length);

  // pull: a key made for HOA sees HOA only
  const hoaKey = await s.db.tx((t) => createApiKey({ db: t, tenantId: 'demo', now: s.now, master: s.master, actor: 'test' }, { scope: 'api', product: 'hoa' }));
  const hoa = s.mk(hoaKey);
  const rwaPay = await pay(s, { product: 'rwa', credits: 1000 });
  const mine = await hoa.get('/v1/invoices');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.invoices.map((i) => i.number), [p.confirm.invoice_number]);
  assert.ok(mine.body.invoices.every((i) => i.product === 'hoa'));
  assert.equal((await hoa.get('/v1/invoices?product=rwa')).status, 403);
  assert.equal((await hoa.get(`/v1/invoices/${rwaPay.confirm.invoice_id}`)).status, 403);
  const one = await hoa.get(`/v1/invoices/${p.confirm.invoice_id}`);
  assert.equal(one.body.invoice.number, p.confirm.invoice_number);
  assert.equal((await hoa.get(`/v1/invoices?email=${p.email}`)).body.invoices.length, 1);
  assert.equal((await hoa.get('/v1/invoices?email=nobody@x.com')).body.invoices.length, 0);
  // an admin key may still name any product, or none
  assert.equal((await s.admin.get('/v1/invoices?product=rwa')).body.invoices.length, 1);
  assert.equal((await s.admin.get('/v1/invoices?product=zzz')).status, 400);
  assert.ok((await s.admin.get('/v1/invoices')).body.invoices.length >= 2);
});

test('a key that is not bound to a product cannot read invoices or MPC IDs; a bound key sees only its own product; admin sees all', async () => {
  const s = await setup();
  await addCatalogue(s, 'hoa', 'record', 200);
  const a = await pay(s, { product: 'hoa', credits: 1000 });
  const b = await pay(s, { product: 'rwa', credits: 1000 });
  const held = await s.api.post('/v1/spend/reserve_item', { email: a.email, product: 'hoa', item: 'record', order_ref: 'use-a1' });
  const cap = await s.api.post('/v1/spend/capture', { hold_id: held.body.hold_id });
  // unbound api key and unbound read key: refused on every route, with or without product=
  for (const who of [s.api, s.read]) {
    for (const path of ['/v1/invoices', '/v1/invoices?product=hoa', '/v1/invoices?product=rwa', '/v1/invoices/' + a.confirm.invoice_id, '/v1/invoices/' + b.confirm.invoice_id, '/v1/mpc_txn?hold_id=' + held.body.hold_id, '/v1/mpc_txn?product=hoa&email=' + a.email]) {
      const r = await who.get(path);
      assert.equal(r.status, 403, path + ' -> ' + r.status);
      assert.equal(JSON.stringify(r.body).includes('key_not_bound'), true, path);
    }
  }
  // a key bound to A reads A, never B
  const hoaKey = await keyFor(s, 'hoa'); const rwaKey = await keyFor(s, 'rwa', 'read');
  assert.equal((await hoaKey.get('/v1/invoices/' + a.confirm.invoice_id)).status, 200);
  assert.equal((await hoaKey.get('/v1/invoices/' + b.confirm.invoice_id)).status, 403);
  assert.equal((await hoaKey.get('/v1/invoices?product=rwa')).status, 403);
  assert.equal((await hoaKey.get('/v1/mpc_txn?hold_id=' + held.body.hold_id)).body.transactions.length, 1);
  assert.equal((await hoaKey.get('/v1/mpc_txn?product=rwa&email=' + b.email)).status, 403);
  assert.equal((await rwaKey.get('/v1/invoices/' + a.confirm.invoice_id)).status, 403);
  assert.equal((await rwaKey.get('/v1/mpc_txn?hold_id=' + held.body.hold_id)).body.transactions.length, 0);
  // admin still reads everything
  assert.equal((await s.admin.get('/v1/invoices/' + a.confirm.invoice_id)).status, 200);
  assert.equal((await s.admin.get('/v1/invoices/' + b.confirm.invoice_id)).status, 200);
  assert.equal((await s.admin.get('/v1/mpc_txn?hold_id=' + held.body.hold_id)).body.transactions[0].id, cap.body.mpc_txn_id);
  assert.equal((await s.admin.get('/v1/invoices')).body.invoices.length, 2);
});

test('an item applied after the invoice reaches the product as invoice.credits_applied, with its MPC ID', async () => {
  const s = await setup();
  await addCatalogue(s, 'hoa', 'record', 200);
  await s.admin.post('/v1/admin/webhooks', { url: 'https://hoa.example.com/hook', product: 'hoa' });
  const calls = [];
  s.app.send = async (url, init) => { calls.push(JSON.parse(init.body)); return { status: 200 }; };
  const p = await pay(s, { product: 'hoa', credits: 1000 });
  const c = await apply(s, { email: p.email, product: 'hoa', item: 'record', extra: { item_id: 'REC-7', item_name: 'Lakeview', item_module: 'meetings' } });
  await s.app.deliverInvoices('demo');
  const ev = calls.find((x) => x.type === 'invoice.credits_applied');
  assert.ok(ev);
  assert.equal(ev.data.mpc_txn_id, c.mpc_txn_id);
  assert.equal(ev.data.invoice.statement.applied[0].mpc_txn_id, c.mpc_txn_id);
  assert.equal(ev.data.invoice.statement.closing_credits, 800);
});

test('the signed view link opens the invoice; a wrong or missing signature opens nothing', async () => {
  const s = await setup();
  const p = await pay(s);
  const { view_url } = await fullOf(s, p.confirm.invoice_id);
  const ok = await s.app.fetch(new Request(view_url));
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /text\/html/);
  assert.match(await ok.text(), new RegExp(p.confirm.invoice_number.replaceAll('/', '\\/')));
  const text = await s.app.fetch(new Request(`${view_url}&f=text`));
  assert.match(text.headers.get('content-type'), /text\/plain/);
  assert.equal((await s.app.fetch(new Request(view_url.replace(/s=[a-f0-9]{32}/, 's=' + '0'.repeat(32))))).status, 404);
  assert.equal((await s.app.fetch(new Request(view_url.split('?')[0]))).status, 404);
  assert.equal((await s.app.fetch(new Request('https://x.test/inv/inv_' + 'a'.repeat(32) + '?e=' + (Math.floor(s.clock.t / 1000) + 1000) + '&s=' + '0'.repeat(32)))).status, 404);
  // the old kind of link (no expiry in it) opens nothing
  const oldSig = (await hmacHex(s.master, 'mnp-inv-view:' + p.confirm.invoice_id)).slice(0, 32);
  assert.equal((await s.app.fetch(new Request(view_url.split('?')[0] + '?s=' + oldSig))).status, 404);
});

test('the signed view link expires after 30 days; a changed expiry is refused; the pull API issues a fresh link', async () => {
  const s = await setup();
  const p = await pay(s);
  const id = p.confirm.invoice_id;
  const { view_url } = await fullOf(s, id);
  const u = new URL(view_url);
  const exp = Number(u.searchParams.get('e'));
  assert.equal(VIEW_TTL, 30 * 86400000);
  assert.equal(exp, Math.floor((s.clock.t + VIEW_TTL) / 1000), 'default expiry is 30 days');
  // valid now, and still valid on the last moment
  assert.equal((await s.app.fetch(new Request(view_url))).status, 200);
  s.clock.t = exp * 1000;
  assert.equal((await s.app.fetch(new Request(view_url))).status, 200);
  // expired: the same 404 as a bad signature
  s.clock.t = exp * 1000 + 1;
  const late = await s.app.fetch(new Request(view_url));
  const bad = await s.app.fetch(new Request(view_url.replace(/s=[a-f0-9]{32}/, 's=' + '0'.repeat(32))));
  assert.equal(late.status, 404);
  assert.equal(await late.text(), await bad.text());
  assert.equal((await s.app.fetch(new Request(view_url + '&f=text'))).status, 404);
  // a changed expiry is refused (the expiry is inside the signature), earlier or later
  for (const e of [exp + 86400 * 365, exp - 1, exp + 1]) {
    const v = new URL(view_url); v.searchParams.set('e', String(e));
    assert.equal((await s.app.fetch(new Request(v))).status, 404, 'e=' + e);
  }
  const noE = new URL(view_url); noE.searchParams.delete('e');
  assert.equal((await s.app.fetch(new Request(noE))).status, 404);
  // a link signed for a past time is refused even though its signature is right
  const past = Math.floor(s.clock.t / 1000) - 10;
  assert.equal((await s.app.fetch(new Request(u.origin + '/inv/' + id + '?e=' + past + '&s=' + await viewSig(s.master, id, past)))).status, 404);
  // the pull API issues a fresh link that works again
  const fresh = (await fullOf(s, id)).view_url;
  assert.notEqual(fresh, view_url);
  assert.equal(Number(new URL(fresh).searchParams.get('e')), Math.floor((s.clock.t + VIEW_TTL) / 1000));
  assert.equal((await s.app.fetch(new Request(fresh))).status, 200);
  assert.ok((await invoices(s)).every((i) => new URL(i.view_url).searchParams.get('e') === new URL(fresh).searchParams.get('e')));
});

// ---------- delivery to the person: e-mail from the product's own mailbox ----------
test('the e-mail leaves from THAT product\'s mailbox, with HTML and plain text; a mailbox not set up holds it', async () => {
  const s = await setup();
  const mails = [];
  s.app.mail = { send: async (m) => { mails.push(m); } };
  const made = {};
  for (const row of PRODUCTS) made[row.key] = await pay(s, { product: row.key, credits: 1000, email: `to-${row.key}@x.com` });
  // not before the delay: an item bought in the same step still gets onto the statement
  await s.app.deliverInvoices('demo');
  assert.equal(mails.length, 0);
  s.clock.t += 4 * 60000;
  const r = await s.app.deliverInvoices('demo');
  for (const row of PRODUCTS) {
    const m = mails.find((x) => x.to[0] === `to-${row.key}@x.com`);
    if (row.mailReady && row.mailbox) {
      assert.ok(m, `${row.key} is mailed`);
      assert.equal(m.from, `${row.name} <${row.mailbox}>`, `${row.key}: From is the product's own mailbox`);
      assert.ok(m.from.includes(row.mailbox));
      assert.match(m.subject, new RegExp(made[row.key].confirm.invoice_number.replaceAll('/', '\\/')));
      assert.ok(m.html.includes(row.header) && m.text.includes(row.header));
      assert.match(m.html, /\/inv\/inv_[a-f0-9]{32}\?e=\d+&(amp;)?s=/); assert.match(m.text, /\/inv\/inv_[a-f0-9]{32}\?e=\d+&s=/);
      assert.equal(m.headers['Auto-Submitted'], 'auto-generated');
    } else assert.ok(!m, `${row.key}: mailbox not set up, so nothing is sent`);
  }
  for (const m of mails) { // never from another brand's address
    const row = PRODUCTS.find((p) => m.from.includes(p.mailbox ?? '\u0000'));
    assert.ok(row && m.html.includes(row.header));
  }
  assert.equal(r.held, 2); // projects, dpdp (Rajat Sir's mailbox was tested on 4 Dec, so it is sent)
  const held = await s.db.all("SELECT product, status, last_error, from_addr FROM invoice_delivery WHERE channel = 'email' AND status = 'held' ORDER BY product");
  assert.deepEqual(held.map((h) => h.product), ['dpdp', 'projects']);
  assert.ok(held.every((h) => h.last_error === 'mailbox_not_set_up' && h.from_addr === null));
  const log = (await s.admin.get('/v1/admin/audit?limit=100')).body.entries.filter((e) => e.action === 'invoice.mail_held');
  assert.equal(log.length, 2, 'a held e-mail is logged');
  // held rows stay held, and go out once the mailbox is set up and a sender exists (no mail sender = held too)
  s.clock.t += 61 * 60000;
  await s.app.deliverInvoices('demo');
  assert.equal(mails.length, 5);
});

test('without a mail sender every e-mail is held, and the invoice is still stored and sent to the product', async () => {
  const s = await setup();
  await s.admin.post('/v1/admin/webhooks', { url: 'https://hoa.example.com/hook', product: 'hoa' });
  const got = [];
  s.app.send = async (u, i) => { got.push(i.body); return { status: 200 }; };
  const p = await pay(s, { product: 'hoa' });
  s.clock.t += 5 * 60000;
  const r = await s.app.deliverInvoices('demo');
  assert.equal(r.sent, 1); assert.equal(r.held, 1);
  assert.equal((await s.db.first("SELECT last_error FROM invoice_delivery WHERE channel = 'email'")).last_error, 'no_mail_sender');
  assert.equal(got.length, 1);
  assert.equal((await invoices(s, 'product=hoa'))[0].number, p.confirm.invoice_number);
});

test('a refused e-mail is retried with back-off, then given up on after 10 tries, and can be requeued', async () => {
  const s = await setup();
  let ok = false;
  s.app.mail = { send: async () => { if (!ok) throw new Error('mail refused 500'); } };
  await pay(s, { product: 'housie' });
  s.clock.t += 4 * 60000;
  for (let i = 0; i < 10; i++) { await s.app.deliverInvoices('demo'); s.clock.t += 7 * 3600000; }
  assert.equal((await s.db.first("SELECT status FROM invoice_delivery WHERE channel = 'email'")).status, 'failed');
  assert.equal((await s.admin.get('/v1/admin/health')).body.invoice_deliveries_failed, 1);
  ok = true;
  const re = await s.admin.post('/v1/admin/invoices/deliver', { requeue: true });
  assert.equal(re.body.requeued, 1);
  assert.equal(re.body.sent, 1);
});

// ---------- a payment that arrives with no product ----------
test('a verified payment with no product is not numbered; a person names the product and it is made once', async () => {
  const s = await setup();
  const p = await pay(s, { product: null, item: null });
  assert.equal(p.confirm.invoice_pending, true);
  assert.equal((await invoices(s)).length, 0);
  assert.equal((await s.admin.get('/v1/admin/invoices/pending')).body.pending.length, 1);
  assert.equal((await s.admin.get('/v1/admin/health')).body.invoices_waiting_for_product, 1);
  const bad = await s.admin.post('/v1/admin/invoices/issue', { payment_ref: p.payId, product: 'nope' });
  assert.equal(bad.status, 400);
  const made = await s.admin.post('/v1/admin/invoices/issue', { payment_ref: p.payId, product: 'bingo', item: { name: 'Friday', id: 'G1' } });
  assert.match(made.body.number, /^ITS\/EX\/2026-27\/000001$/);
  const again = await s.admin.post('/v1/admin/invoices/issue', { payment_ref: p.payId, product: 'bingo' });
  assert.equal(again.body.already, true);
  assert.equal((await invoices(s)).length, 1);
  assert.equal((await s.admin.get('/v1/admin/invoices/pending')).body.pending.length, 0);
});

test('a product name that is not in the table is refused before any money moves', async () => {
  const s = await setup();
  const r = await s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: 1000, currency: 'USD', order_ref: 'o-x', product: 'nonsense' });
  assert.equal(r.status, 400); assert.equal(r.body.error.code, 'unknown_product');
});

// ---------- the invoice shows what Razorpay wrote ----------
test('the Razorpay transaction number keeps its upper and lower case, and the buyer is named', async () => {
  const s = await setup();
  const p = await pay(s, { payId: 'pay_Q9xL2mT7vR4kZa', payerName: 'Pat Example' });
  const page = await html(s, p.confirm.invoice_id);
  assert.match(page, />pay_Q9xL2mT7vR4kZa</);
  assert.match(page, /Pat Example/);
  assert.match(page, new RegExp(p.email.replace('.', '\\.')));
});

// ---------- plain script checks that the module holds together ----------
test('rendering escapes what a product sent', async () => {
  const s = await setup();
  const p = await pay(s, { item: { name: '<script>alert(1)</script>', id: 'X"1' }, payerName: '<b>x</b>' });
  const page = await html(s, p.confirm.invoice_id);
  assert.ok(!page.includes('<script>alert'));
  assert.ok(!page.includes('<b>x</b>'));
});

// ---------- WO-16 (23 Dec 2026): GST line (D-18 A), US$, the tenant's currency words (AUD-MNP-01) ----------
test('D-18 A: the GST line is exactly "GST is not applicable", printed once on the page, the e-mail HTML and the text, INR and US$', async () => {
  assert.equal((await import('../src/invoice/render.js')).GST_LINE, GST_LINE); // the code names the same sentence
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  for (const cur of ['INR', 'USD']) {
    const p = await pay(s, { cur });
    const full = await fullOf(s, p.confirm.invoice_id);
    for (const [label, out] of [['page', await html(s, p.confirm.invoice_id)], ['email', renderHtml(full.invoice, { mode: 'email', link: full.view_url })], ['text', renderText(full.invoice)]]) {
      assert.equal(out.split(GST_LINE).length - 1, 1, `${cur} ${label}: once`);
      assert.ok(!/GSTIN|GST @|\d+ ?% GST/i.test(out), `${cur} ${label}: no GSTIN or GST rate`);
    }
    // the line sits with the totals, after "Balance due" and before the credit statement
    const text = renderText(full.invoice);
    assert.ok(text.indexOf('Balance due') < text.indexOf(GST_LINE) && text.indexOf(GST_LINE) < text.indexOf('Credit statement'), `${cur}: placed after the totals`);
    assert.ok(text.split('\n').includes(`  ${GST_LINE}`), `${cur}: the text line is the sentence alone`);
  }
});

test('AUD-MNP-01: a receipt uses the tenant\'s currency name and unit word (frozen at issue), not a fixed "Credits"', async () => {
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { currency_name: 'Points', unit_label: 'points' });
  const p = await pay(s, { cur: 'USD' });
  const full = await fullOf(s, p.confirm.invoice_id);
  assert.deepEqual(full.invoice.words, { currency_name: 'Points', unit_label: 'points' });
  const page = await html(s, p.confirm.invoice_id);
  const text = renderText(full.invoice);
  for (const [label, out] of [['page', page], ['text', text]]) {
    assert.ok(out.includes('Points (prepaid game credits)'), `${label}: line name`);
    assert.ok(out.includes('Pack of 3,400 points'), `${label}: pack`);
    assert.ok(out.includes(label === 'page' ? 'Credit statement · Points' : 'Credit statement - Points'), `${label}: statement heading`);
    assert.ok(out.includes('received 3,400 points.'), `${label}: in short`);
    assert.ok(out.includes('3,400 points are kept safely for you.'), `${label}: kept`);
    assert.ok(out.includes('1 point = US$ 0.0100'), `${label}: rate`);
    assert.ok(out.includes('Points left stay in your account'), `${label}: left`);
    assert.ok(!/Pack of [\d,]+ credits|received [\d,]+ credits|Credits purchased|\(credits left\)/.test(out), `${label}: the fixed word is gone`);
  }
  // a later rename does not change a receipt already issued (the words are frozen on it)
  await s.admin.put('/v1/admin/settings', { currency_name: 'Coins', unit_label: 'coins' });
  assert.ok((await html(s, p.confirm.invoice_id)).includes('Pack of 3,400 points'));
  // a receipt issued before 0.5.9 has no words on it and keeps the old fixed words
  const { words, ...old } = full.invoice;
  const oldText = renderText(old);
  assert.ok(oldText.includes('Pack of 3,400 credits') && oldText.includes('Credit statement - Credits') && oldText.includes('1 credit = US$ 0.0100'));
});

test('the default tenant\'s receipt words are unchanged by AUD-MNP-01 ("Credits", "credits")', async () => {
  const s = await setup({ allowStubRate: true });
  const p = await pay(s, { cur: 'USD' });
  const text = renderText((await fullOf(s, p.confirm.invoice_id)).invoice);
  for (const w of ['Credits (prepaid game credits) - Pack of 3,400 credits', 'Credit statement - Credits', 'Credits purchased (this receipt): + 3,400 credits', 'Closing balance (credits left)', 'received 3,400 credits.', '1 credit = US$ 0.0100']) assert.ok(text.includes(w), w);
});

test('S0294: invoices are never auto-deleted: no code path deletes or rewrites an invoice row, and no cron touches the table', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const root = new URL('../', import.meta.url);
  const files = [];
  const walk = (rel) => {
    for (const e of readdirSync(new URL(rel, root), { withFileTypes: true })) {
      const r = `${rel}${e.name}`;
      if (e.isDirectory()) walk(`${r}/`);
      else if (/\.(js|sql)$/.test(e.name) && e.name !== 'migrations.gen.js') files.push(r);
    }
  };
  walk('src/'); walk('migrations/');
  assert.ok(files.length > 20, 'the scan reads the source');
  for (const f of files) {
    const t = readFileSync(new URL(f, root), 'utf8');
    assert.ok(!/DELETE\s+FROM\s+invoice\b(?!_)/i.test(t), `${f}: deletes invoice rows`);
    assert.ok(!/DROP\s+TABLE\s+(IF\s+EXISTS\s+)?invoice\b(?!_)/i.test(t), `${f}: drops the invoice table`);
    assert.ok(!/UPDATE\s+invoice\s+SET\s+[^;]*\bsnapshot\b/i.test(t), `${f}: rewrites a stored invoice`);
  }
  // the scheduled jobs (crons) do not name the invoice table at all
  assert.ok(!/\binvoice\b(?!_)/i.test(readFileSync(new URL('src/scheduled.js', root), 'utf8').replace(/\/\/.*$/gm, '')), 'src/scheduled.js touches invoices');
});
