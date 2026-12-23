// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261223-WO16 | Date: 2026-12-23 | Purpose: scanned payer outputs (receipts in USD and INR, e-mails, balance, quote, health, conversion errors) must not show the product word, GSTIN, GST, the word tax, or "tax invoice"; the one allowed tax line is "GST is not applicable" on receipts (D-18 A).
// Run: node --test test/payer-wording.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, event, DAY } from './helpers.js';
import { renderHtml, renderText, emailSubject } from '../src/invoice/render.js';
// The one tax line the owner chose (D-18 answer A, 23 Dec 2026): allowed on receipts, exactly these words.
const GST_LINE = 'GST is not applicable';
import { renderBalance } from '../packages/widget/index.js';

// The words a payer must never see in the scanned outputs, matched without regard to case.
// "gst" also catches GSTIN; "\btax\b" is the bare word; "tax invoice" is the phrase.
// NOT covered by this regex: TDS, MPC, "invoice" (see the 0.5.8 entry in CHANGELOG.md, "Still shown").
const FORBIDDEN = /money ?penny|gst|\btax\b|tax ?invoice/i;

// One paid order through the same calls the invoice tests use: buy, then the IT Services payment confirm.
async function paidReceipt(s, cur, ref) {
  const o = await s.api.post('/v1/buy_credits', { email: 'pw@x.com', credits: 3400, currency: cur, order_ref: ref, product: 'housie', item: { name: 'Team party', id: 'Enu1', product: 'Corporate Housie', date: '04 Dec 2026' }, payer_name: 'Pat Example' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const paid = cur === 'INR' ? o.body.amount_minor : 3400; // INR is charged the listed rupee price; USD is charged in cents
  const c = await s.pay.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: `pay_${ref}`, paid_minor: paid, currency: cur });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return (await s.admin.get(`/v1/invoices/${c.body.invoice_id}`)).body;
}

test('the scanned receipt (USD and INR), e-mail, balance, quote and health outputs contain no forbidden word, except the public link host', async () => {
  const s = await setup({ allowStubRate: true });
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
  const usd = await paidReceipt(s, 'USD', 'pw-usd');
  const inr = await paidReceipt(s, 'INR', 'pw-inr');
  assert.equal(usd.invoice.payment.currency, 'USD');
  assert.equal(inr.invoice.payment.currency, 'INR');

  const bal = (await s.read.get('/v1/balance?email=pw@x.com')).body;
  const quote = (await s.read.get('/v1/quote?credits=150')).body;
  const health = await (await s.app.fetch(new Request('http://t.local/health'))).text();

  // every scanned render, each as the one string a payer would see
  const outputs = {};
  for (const [label, full] of [['USD', usd], ['INR', inr]]) {
    const view = full.invoice;
    outputs[`${label} receipt page (view link)`] = await (await s.app.fetch(new Request(full.view_url))).text();
    outputs[`${label} e-mail body (html)`] = renderHtml(view, { mode: 'email', link: full.view_url });
    outputs[`${label} e-mail body (text)`] = renderText(view, { link: full.view_url });
    outputs[`${label} e-mail subject`] = emailSubject(view);
  }
  outputs['balance (json)'] = JSON.stringify(bal);
  outputs['balance widget (html)'] = renderBalance(bal.display);
  outputs['quote (json)'] = JSON.stringify(quote);
  outputs['status (health json)'] = health;

  // The receipt e-mail prints the signed view link, which carries the public host (src/api.js:144 default; live wiring,
  // renaming it is an owner decision). That one host is taken out before the scan. The receipts also carry the one tax line the owner
  // chose (D-18 answer A, 23 Dec 2026): exactly "GST is not applicable". That exact sentence is taken out too; nothing else is taken out,
  // so a GSTIN, a GST rate or any other GST wording is still caught.
  const linkHost = new URL(usd.view_url).host;
  for (const [name, out] of Object.entries(outputs)) {
    assert.ok(!FORBIDDEN.test(out.split(linkHost).join('<link-host>').split(GST_LINE).join('<owner-line>')), `${name}: forbidden word found`);
  }
  for (const name of Object.keys(outputs).filter((k) => / receipt page | e-mail body /.test(k))) assert.ok(outputs[name].includes(GST_LINE), `${name}: the GST line`);

  // the scan must look at real output, not at empty strings: the new wording is present where it should be
  assert.match(outputs['USD receipt page (view link)'], /<title>Receipt /);
  assert.match(outputs['INR receipt page (view link)'], /<title>Receipt /);
  assert.match(outputs['USD receipt page (view link)'], />RECEIPT</);
  assert.match(outputs['USD e-mail subject'], /^Receipt /);
  assert.match(outputs['balance widget (html)'], /Credits/);
  assert.equal(bal.display.label, 'Credits');
  assert.match(quote.display_text, /Credits = US\$/);
  assert.ok(health.length > 0);
});

test('conversion error answers contain no forbidden word (the two messages that used to say "tax")', async () => {
  const s = await setup();
  const conv = (credits) => s.api.post('/v1/convert_request', { email: 'a@x.com', credits });
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, conversion_hold_days: 14 });
  await event(s.api, 'a@x.com', 'referral_sale_paid', { payer_email: 'b@y.com', cash_minor: 20000, currency: 'USD' }); // 2000 credits
  s.clock.t += 30 * DAY;

  // no TDS rate set yet: refused with a 409 answer (src/convert.js:28)
  const notSet = await conv(2000);
  assert.equal(notSet.body.error.code, 'conversion_not_configured');
  assert.match(notSet.body.error.message, /not available yet/);
  assert.ok(!FORBIDDEN.test(JSON.stringify(notSet.body)), 'conversion_not_configured: forbidden word found');

  // a 100% TDS rate leaves nothing: refused with a 422 answer (src/convert.js:48). Net is gross minus TDS; GST is always 0 (src/convert.js:22)
  await s.admin.put('/v1/admin/settings', { tds_rate_bps: 10000 });
  const nothingLeft = await conv(2000);
  assert.equal(nothingLeft.body.error.code, 'below_minimum');
  assert.match(nothingLeft.body.error.message, /Nothing would be left to pay out/);
  assert.ok(!FORBIDDEN.test(JSON.stringify(nothingLeft.body)), 'below_minimum: forbidden word found');
});

test('the invoice route 404 answer for an unknown id, asked with the admin key (not payer output), contains no forbidden word', async () => {
  const s = await setup();
  const missing = await s.admin.get('/v1/invoices/inv_00000000000000000000000000000000');
  assert.equal(missing.status, 404);
  assert.ok(!FORBIDDEN.test(JSON.stringify(missing.body)), 'no_invoice: forbidden word found');
});
