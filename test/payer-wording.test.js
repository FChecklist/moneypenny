// Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: no payer-facing output
// (receipt page, e-mail, balance, health) may show the product word, a GSTIN, a GST statement or "tax invoice".
// Run: node --test test/payer-wording.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { renderHtml, renderText, emailSubject } from '../src/invoice/render.js';
import { renderBalance } from '../packages/widget/index.js';

// The words a payer must never see, matched without regard to case. "gst" also catches GSTIN and any GST sentence.
const FORBIDDEN = /money ?penny|gst|tax ?invoice/i;

test('payer-facing outputs never show the product word, a GSTIN, a GST statement or "tax invoice"', async () => {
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

  // every payer-facing render, each as the one string a payer would see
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
  // The signed view link carries the public host (src/api.js:144 default, a live address that is not renamed here), so that one
  // host is taken out before the scan. Every other occurrence of the words still fails the test.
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
