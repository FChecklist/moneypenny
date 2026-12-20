// Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: the scanned payer outputs (receipt page, e-mail, balance, quote, health, conversion errors) must not show the product word, a GSTIN, a GST word, the word tax, or "tax invoice".
// Run: node --test test/payer-wording.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, event, DAY } from './helpers.js';
import { renderHtml, renderText, emailSubject } from '../src/invoice/render.js';
import { renderBalance } from '../packages/widget/index.js';

// The words a payer must never see in the scanned outputs, matched without regard to case.
// "gst" also catches GSTIN; "\btax\b" is the bare word; "tax invoice" is the phrase.
const FORBIDDEN = /money ?penny|gst|\btax\b|tax ?invoice/i;

test('the scanned receipt, e-mail, balance, quote and health outputs contain no forbidden word, except the public link host', async () => {
  const s = await setup();
  // one paid order through the same calls the invoice tests use: buy, then the IT Services payment confirm
  const o = await s.api.post('/v1/buy_credits', { email: 'pw@x.com', credits: 3400, currency: 'USD', order_ref: 'pw-1', product: 'housie', item: { name: 'Team party', id: 'Enu1', product: 'Corporate Housie', date: '04 Dec 2026' }, payer_name: 'Pat Example' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  const c = await s.pay.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: 'pay_PW1', paid_minor: 3400, currency: 'USD' });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const full = (await s.admin.get(`/v1/invoices/${c.body.invoice_id}`)).body;
  const view = full.invoice;

  const page = await (await s.app.fetch(new Request(full.view_url))).text();
  const bal = (await s.read.get('/v1/balance?email=pw@x.com')).body;
  const quote = (await s.read.get('/v1/quote?credits=150')).body;
  const health = await (await s.app.fetch(new Request('http://t.local/health'))).text();

  // every scanned render, each as the one string a payer would see
  const outputs = {
    'receipt page (view link)': page,
    'e-mail body (html)': renderHtml(view, { mode: 'email', link: full.view_url }),
    'e-mail body (text)': renderText(view, { link: full.view_url }),
    'e-mail subject': emailSubject(view),
    'balance (json)': JSON.stringify(bal),
    'balance widget (html)': renderBalance(bal.display),
    'quote (json)': JSON.stringify(quote),
    'status (health json)': health,
  };
  // The receipt e-mail prints the signed view link, which carries the public host (src/api.js:144 default; live wiring,
  // renaming it is an owner decision). That one host is taken out before the scan. Nothing else is taken out.
  const linkHost = new URL(full.view_url).host;
  for (const [name, out] of Object.entries(outputs)) {
    assert.ok(!FORBIDDEN.test(out.split(linkHost).join('<link-host>')), `${name}: forbidden word found`);
  }

  // the scan must look at real output, not at empty strings: the new wording is present where it should be
  assert.match(page, /<title>Receipt /);
  assert.match(page, />RECEIPT</);
  assert.match(outputs['e-mail subject'], /^Receipt /);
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

  // no TDS rate set yet: refused with a 409 answer
  const notSet = await conv(2000);
  assert.equal(notSet.body.error.code, 'conversion_not_configured');
  assert.match(notSet.body.error.message, /TDS rate/);
  assert.ok(!FORBIDDEN.test(JSON.stringify(notSet.body)), 'conversion_not_configured: forbidden word found');

  // a 100% TDS rate leaves nothing: refused with a 422 answer (net is gross minus TDS, GST is always 0: src/convert.js:21)
  await s.admin.put('/v1/admin/settings', { tds_rate_bps: 10000 });
  const nothingLeft = await conv(2000);
  assert.equal(nothingLeft.body.error.code, 'below_minimum');
  assert.match(nothingLeft.body.error.message, /TDS deduction/);
  assert.ok(!FORBIDDEN.test(JSON.stringify(nothingLeft.body)), 'below_minimum: forbidden word found');
});

test('invoice route error answers contain no forbidden word', async () => {
  const s = await setup();
  const missing = await s.admin.get('/v1/invoices/inv_00000000000000000000000000000000');
  assert.equal(missing.status, 404);
  assert.ok(!FORBIDDEN.test(JSON.stringify(missing.body)), 'no_invoice: forbidden word found');
});
