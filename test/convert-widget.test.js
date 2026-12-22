// Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: expected strings follow the payer wording (credits, Receipt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, bal, event, DAY, HOUR } from './helpers.js';
import { renderBalance } from '../packages/widget/index.js';
import { scan } from '../scripts/scan-words.js';
import { verifyBalances } from '../src/ledger.js';
import { overrideRate, utcDayStart } from '../src/fx.js';

const earn = (api, email = 'a@x.com') => event(api, email, 'referral_sale_paid', { payer_email: 'b@y.com', cash_minor: 20000, currency: 'USD' }); // 2000 credits
const conv = (api, credits) => api.post('/v1/convert_request', { email: 'a@x.com', credits });

test('conversion is OFF by default: nothing is recorded', async () => {
  const s = await setup();
  await earn(s.api);
  s.clock.t += 30 * DAY;
  const r = await conv(s.api, 2000);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'conversion_off');
  assert.equal((await s.db.all('SELECT * FROM conversion_request')).length, 0);
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 0);
  assert.equal(b.display.convert_line, null);
});

test('when switched on it needs the TDS rate first', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  assert.equal((await conv(s.api, 2000)).body.error.code, 'conversion_not_configured');
});

test('hold, minimum and amount rules; request only records, never pays', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14 });
  await earn(s.api);
  assert.equal((await bal(s.api, 'a@x.com')).can_convert, 0); // still settling
  s.clock.t += 8 * DAY; // spendable, but conversion hold (14 days) not over
  assert.equal((await bal(s.api, 'a@x.com')).can_convert, 0);
  assert.equal((await conv(s.api, 2000)).body.error.code, 'more_than_convertible');
  s.clock.t += 7 * DAY;
  // a daily rate row is needed for the rupee line (no row = no INR line, see the next test); ₹70 per US$ is the table value
  await overrideRate(s.db, 'INR', 70, s.clock.t, 'test rate');
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 2000);
  // default payout currency is INR: the line gives the rupee amount at the rate of the day, not the US$ face value
  assert.equal(b.display.convert_line, 'You can convert 2,000 Credits = ₹1,400 at the rate of 02 Dec 2026, before deductions'); // the override is at T0 + 15 days (clock T0 = 2026-11-17 09:00 UTC, test/helpers.js:12)
  assert.equal((await conv(s.api, 1000)).body.error.code, 'below_minimum'); // min 1500
  assert.equal((await conv(s.api, 2500)).body.error.code, 'more_than_convertible');
  const ok = await conv(s.api, 1600);
  assert.equal(ok.body.status, 'requested');
  assert.match(ok.body.note, /No payout/);
  const after = await bal(s.api, 'a@x.com');
  assert.equal(after.can_convert, 0); // 400 left is under the 1,500 minimum
  assert.equal((await conv(s.api, 1500)).body.error.code, 'more_than_convertible'); // cannot request the same credits twice
  const terms = JSON.parse((await s.db.all('SELECT terms FROM conversion_request'))[0].terms);
  assert.equal(terms.tds_rate_bps, 1000);
  const tables = (await s.db.all("SELECT name FROM sqlite_master WHERE type='table'")).map((t) => t.name);
  assert.ok(!tables.some((n) => /payout/.test(n)));
  assert.deepEqual(await verifyBalances(s.ctx()), []);
});

test('bought and bonus credits can never be converted', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_min_credits: 10 });
  await s.api.pay.post('/v1/credit_purchase', { email: 'a@x.com', bucket: 'bought', amount: 9000, paid_minor: 9000, currency: 'USD', payment_ref: 'p' });
  await event(s.api, 'a@x.com', 'account_created');
  s.clock.t += 30 * DAY;
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 0);
  assert.equal((await conv(s.api, 100)).body.error.code, 'more_than_convertible');
});

// ---------- widget / theme ----------
test('widget shows one number and an optional convert line, and escapes everything', async () => {
  const s = await setup();
  const b = await bal(s.api, 'a@x.com');
  const html = renderBalance(b.display);
  assert.match(html, /Credits/);
  assert.match(html, /<svg /); // the built-in coin icon
  assert.match(html, /<\/span> 0</);
  assert.ok(!html.includes('mnp-line'));
  const evil = renderBalance({ label: '<script>x</script>', amount: '1', convert_line: '"><img src=x>', theme: { name: 'office', accent: 'red' } });
  assert.ok(!evil.includes('<script>') && !evil.includes('<img'));
  assert.match(evil, /--mnp-accent:#0b6b57/); // bad colour falls back
});

test('theme off gives identical balances; the skin only changes the look', async () => {
  const s = await setup();
  await s.api.pay.post('/v1/credit_purchase', { email: 'a@x.com', bucket: 'bought', amount: 1240, paid_minor: 1240, currency: 'USD', payment_ref: 'p' });
  const on = await bal(s.api, 'a@x.com');
  await s.admin.put('/v1/admin/settings', { theme_enabled: false });
  const off = await bal(s.api, 'a@x.com');
  assert.equal(on.balance, off.balance);
  assert.equal(on.display.amount, off.display.amount);
  assert.ok(on.display.theme && off.display.theme === null);
  assert.ok(renderBalance(on.display).includes('data-theme="classic"'));
  assert.ok(!renderBalance(off.display).includes('data-theme'));
});

test('product name is one setting', async () => {
  const s = await setup();
  assert.equal((await s.admin.get('/v1/admin/settings')).body.settings.product_name, 'Corporate Credits');
  await s.admin.put('/v1/admin/settings', { product_name: 'Acme Points' });
  assert.equal((await s.admin.get('/v1/admin/settings')).body.settings.product_name, 'Acme Points');
});

test('no forbidden words (other brands, wrong wording) in any shipped file', () => {
  assert.deepEqual(scan('.'), []);
});

test('no secrets or keys committed: no long hex/base64 strings in source', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const bad = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (['node_modules', '.git', '.data', '.claude', '.wrangler'].includes(n)) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(js|json|toml|md|sql)$/.test(n) && /[0-9a-f]{40,}|AKIA[0-9A-Z]{12,}|rzp_(live|test)_[A-Za-z0-9]{8,}/.test(readFileSync(p, 'utf8'))) bad.push(p);
    }
  };
  walk('.');
  assert.deepEqual(bad, []);
});

test('no rupee convert line without a daily rate row: the stand-in rate is never quoted as current', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14 });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 2000); // the credits are still convertible; only the rupee line is left out
  assert.equal(b.display.convert_line, null);
});

test('the rupee line is hidden once the daily rate is only a fallback (past its UTC day); the US$ line stays', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14 });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  await overrideRate(s.db, 'INR', 70, s.clock.t, 'test rate'); // fresh until the end of this UTC day
  assert.match((await bal(s.api, 'a@x.com')).display.convert_line, /₹1,400 at the rate of 17 Dec 2026/);
  // The clock starts at T0 = 2026-11-17 09:00 UTC (test/helpers.js:12), so +30 days is 17 Dec 09:00 UTC and the row is valid to 18 Dec 00:00 UTC.
  // +16 hours then crosses UTC midnight (the row is no longer fresh) while the row is only 16 hours old, inside fx_max_age_hours (24): a fallback.
  s.clock.t += 16 * HOUR;
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 2000); // still convertible, as before
  assert.equal(b.display.convert_line, null);
});

test('the US$ convert line stays while the rate is only a fallback', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14, conversion_currency: 'USD' });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  await overrideRate(s.db, 'INR', 70, s.clock.t, 'test rate');
  s.clock.t += 16 * HOUR;
  assert.equal((await bal(s.api, 'a@x.com')).display.convert_line, 'You can convert 2,000 Credits = US$20.00, before deductions');
});

test('the rupee line is hidden when the daily rate row came from the stub source', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14 });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  // a stub row is fresh (written today) but holds sample numbers: no rupee line (gate.js:115 also refuses stub INR orders)
  await s.db.run("INSERT INTO fx_rate (currency, rate_x10000, source, fetched_at, valid_from, valid_to, margin_bps, status, note) VALUES ('INR', 700000, 'stub', ?, ?, ?, 0, 'active', 'test stub')", s.clock.t, s.clock.t, utcDayStart(s.clock.t) + DAY);
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 2000);
  assert.equal(b.display.convert_line, null);
  // a request is refused too, so the stub rate is never recorded as a conversion (convert.js: conversion_no_rate_source)
  assert.equal((await conv(s.api, 2000)).body.error.code, 'conversion_no_rate_source');
});

test('a US$ conversion is allowed on a stub-rate row, while an INR one is still refused', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14, conversion_currency: 'USD' });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  await s.db.run("INSERT INTO fx_rate (currency, rate_x10000, source, fetched_at, valid_from, valid_to, margin_bps, status, note) VALUES ('INR', 700000, 'stub', ?, ?, ?, 0, 'active', 'test stub')", s.clock.t, s.clock.t, utcDayStart(s.clock.t) + DAY);
  // US$ never reads the rate, so the wallet line and the request agree
  assert.equal((await bal(s.api, 'a@x.com')).display.convert_line, 'You can convert 2,000 Credits = US$20.00, before deductions');
  const ok = await conv(s.api, 2000);
  assert.notEqual(ok.body.error?.code, 'conversion_no_rate_source');
  assert.equal(ok.body.currency, 'USD');
  // switching to INR on the same stub row is refused as before
  await s.admin.put('/v1/admin/settings', { conversion_currency: 'INR' });
  assert.equal((await conv(s.api, 1000)).body.error.code, 'conversion_no_rate_source');
});

test('the US$ convert line equals the recorded gross when credits_per_usd is 3 (floored, as the request records it)', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { credits_per_usd: 3, conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14, conversion_currency: 'USD' });
  // cash of 666,667 cents (US$6,666.67) is 20,000 credits at 3 per US$1 (src/wallet.js:258-259 floors it); the 10% commission on that is 2,000 credits
  await event(s.api, 'a@x.com', 'referral_sale_paid', { payer_email: 'b@y.com', cash_minor: 666667, currency: 'USD' });
  s.clock.t += 30 * DAY;
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.can_convert, 2000);
  // 2000 / 3 = 666.666... US$; calculate() floors to 66666 cents = US$666.66, and the line must show the same figure
  assert.equal(b.display.convert_line, 'You can convert 2,000 Credits = US$666.66, before deductions');
  const ok = await conv(s.api, 2000);
  assert.equal(ok.body.gross_minor, 66666);
});

test('the convert line gives the US$ amount when the payout is in USD, before deductions', async () => {
  const s = await setup();
  await s.admin.put('/v1/admin/settings', { conversion_enabled: true, tds_rate_bps: 1000, conversion_hold_days: 14, conversion_currency: 'USD' });
  await earn(s.api);
  s.clock.t += 30 * DAY;
  const b = await bal(s.api, 'a@x.com');
  assert.equal(b.display.convert_line, 'You can convert 2,000 Credits = US$20.00, before deductions');
});
