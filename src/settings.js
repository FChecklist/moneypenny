// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261223-WO16 | Date: 2026-12-23 | Purpose: tenant defaults and money text helpers (US$ from whole cents, rupees, credits); receipts use currency_name and unit_label (AUD-MNP-01).
// Every rule is a per-tenant setting stored in the database. DEFAULTS below is only
// the starting template copied to a new tenant; the engine reads the database.
import { ApiError } from './util.js';
import { audit } from './audit.js';
import { currentRate } from './fx.js';

export const SCHEMA = {
  product_name: { type: 'str', def: 'Corporate Credits', doc: 'Product name. No payer output in this repo reads it; default only.' },
  currency_name: { type: 'str', def: 'Credits', doc: 'Name of the currency shown to people (a tenant can rename it): balance, widget, quote, and receipts issued from 0.5.9 on (frozen on each receipt when it is issued).' },
  unit_label: { type: 'str', def: 'credits', doc: 'Word used after a number (lower case), also on receipts issued from 0.5.9 on.' },
  unit_symbol: { type: 'str', def: 'coin', doc: "Symbol. 'coin' shows the built-in coin icon; any other text is shown as is. Never a bare dollar sign." },
  terms_url: { type: 'url', def: null, doc: 'Link to the terms (an artificial in-product currency for these websites only). Shown next to the balance.' },
  credits_per_usd: { type: 'int', def: 100, min: 1, max: 100000, doc: 'Credits per US$1 (100 = one credit is one cent).' },
  inr_paise_per_usd: { type: 'int', def: 7000, min: 100, max: 1000000, doc: 'Paise per US$1 (7000 = ₹70). Used only until the daily rate table has a rate; after that the table (plus fx_margin_bps) is used.' },
  base_currency: { type: 'cur', def: 'INR', doc: 'Currency a person pays in by default (INR or USD; nothing else can be paid in).' },
  display_currency: { type: 'curnull', def: null, doc: 'Optional third currency shown next to prices for information only (for example EUR). Never charged.' },
  fx_margin_bps: { type: 'int', def: 500, min: 0, max: 2000, doc: 'Margin added to the daily INR rate for this tenant, in basis points (500 = 5%).' },
  fx_max_age_hours: { type: 'int', def: 24, min: 1, max: 720, doc: 'How old the last good exchange rate may be before new INR orders are paused.' },
  inr_packs: { type: 'packs', def: {}, doc: 'Fixed INR list price per credit pack, as {"credits": paise}, for example {"3400": 239900}. A pack is charged exactly this: no margin and no daily-rate change. Other sizes still use the daily rate.' },
  inr_test_pack: { type: 'testpack', def: null, doc: 'The owner\'s ₹1 live test only: null (the default, no test pack) or one pack {"credits": 100}, for example {"100": 100}, priced exactly ₹1 (100 paise). It sits next to inr_packs while it is set, a real pack of the same size wins, and inr_packs itself still refuses a price this low. Set it back to null when the test is done.' },
  inr_round_to_rupee: { type: 'bool', def: 1, doc: 'Round INR prices for credit orders up to a whole rupee.' },
  buy_min_credits: { type: 'int', def: 100, min: 1, max: 100000000, doc: 'Smallest credit order (100 = US$1).' },
  buy_max_credits: { type: 'int', def: 500000, min: 1, max: 1000000000, doc: 'Largest single credit order (500000 = US$5,000).' },
  rate_lock_minutes: { type: 'int', def: 120, min: 5, max: 10080, doc: 'Minutes a credit order keeps the exchange rate it was made at. A payment that arrives later is still credited, re-priced at the then-current rate.' },
  read_cache_max_age_seconds: { type: 'int', def: 300, min: 0, max: 86400, doc: 'If the database fails, a balance seen this recently may still be shown (marked degraded). 0 = never.' },
  bought_expiry_days: { type: 'int', def: 365, min: 0, max: 3650, doc: 'Days a bought lot stays valid. 0 = no end.' },
  bonus_expiry_days: { type: 'int', def: 365, min: 0, max: 3650, doc: 'Days a bonus lot stays valid. 0 = no end.' },
  commission_expiry_days: { type: 'int', def: 0, min: 0, max: 3650, doc: 'Days a commission lot stays valid. 0 = no end (it is money owed).' },
  reinstate_min_days: { type: 'int', def: 30, min: 0, max: 3650, doc: 'Superseded on 5 Dec 2026 by returned_expiry_days and no longer read. Kept only so a tenant that stored it is not refused.' },
  returned_expiry_days: { type: 'int', def: 365, min: 1, max: 3650, doc: 'Credits given back for a cancelled, fully paid order stay valid to the end of this day (India time) counted from the day they are given back (365 = to 23:59:59 IST on day 365). A lot that would have lasted longer keeps its own end. Owner ruling 5 Dec 2026.' },
  bonus_max_order_pct: { type: 'int', def: 50, min: 0, max: 100, doc: 'Bonus may pay at most this percent of one order.' },
  bonus_lifetime_cap: { type: 'int', def: 800, min: 0, max: 10000000, doc: 'Most bonus credits one person can ever earn (800 = US$8).' },
  bonus_needs_paid: { type: 'bool', def: 1, doc: 'Bonus is spendable only once the person has real paid value on record (net of refunds and chargebacks).' },
  bonus_unlock_min_credits: { type: 'int', def: 100, min: 1, max: 100000000, doc: 'Real paid value (in credits) needed before bonus can be spent (100 = US$1).' },
  commission_hold_days: { type: 'int', def: 7, min: 0, max: 365, doc: 'Days before commission credits can be spent.' },
  paylink_hours: { type: 'int', def: 72, min: 1, max: 720, doc: 'Hours a pay link (a payee paying for one game) stays valid.' },
  hold_minutes: { type: 'int', def: 15, min: 1, max: 120, doc: 'Minutes a reserve (hold) lasts.' },
  capture_grace_minutes: { type: 'int', def: 5, min: 0, max: 120, doc: 'Extra minutes a late payment may still capture a hold.' },
  min_cash_due_inr: { type: 'int', def: 100, min: 0, max: 100000000, doc: 'Smallest cash left to pay in paise (payment gateway minimum). 0 = none.' },
  min_cash_due_usd: { type: 'int', def: 0, min: 0, max: 100000000, doc: 'Smallest cash left to pay in cents. 0 = none.' },
  commission_max_per_event: { type: 'int', def: 50000, min: 1, max: 1000000000, doc: 'Largest commission one sale can pay (50000 = US$500).' },
  commission_daily_cap: { type: 'int', def: 500000, min: 1, max: 1000000000, doc: 'Most commission credits paid across the whole tenant per 24 hours.' },
  manual_bonus_max: { type: 'int', def: 500, min: 0, max: 10000000, doc: 'Largest single hand-given bonus (credits).' },
  conversion_enabled: { type: 'bool', def: 0, doc: 'Commission-to-cash requests. OFF until owner switches it on.' },
  conversion_hold_days: { type: 'int', def: 7, min: 0, max: 365, doc: 'Days a commission lot must age before it counts as convertible.' },
  conversion_min_credits: { type: 'int', def: 1500, min: 1, max: 100000000, doc: 'Smallest conversion request (1500 = US$15).' },
  conversion_approval_required: { type: 'bool', def: 1, doc: 'A person must approve each conversion request before it can be sent to a payment rail.' },
  conversion_currency: { type: 'cur', def: 'INR', doc: 'Currency a conversion is calculated in (INR or USD).' },
  gst_rate_bps: { type: 'intnull', def: null, min: 0, max: 10000, doc: 'GST rate on conversions in basis points. Recorded on entries; unset = none.' },
  tds_rate_bps: { type: 'intnull', def: null, min: 0, max: 10000, doc: 'TDS rate in basis points. Must be set (by the CA) before conversion can be used.' },
  refund_money_enabled: { type: 'bool', def: 0, doc: 'Allow refunds of the money paid for unspent bought credits.' },
  product_binding_enforced: { type: 'bool', def: 0, doc: 'PAY-FIX-1: when on, a key bound to one product is refused (403) for another product, but only when the request names that product (body or query) or a game_pay order_ref. Requests that name only an order_id, hold, token or payment id are not checked. Invoice reads (GET /v1/invoices, GET /v1/invoices/{id}) check the key product whatever this setting says (src/invoice/routes.js:15-24, :46). Off by default; the owner lists bindings first (GET /v1/admin/key_bindings).' },
  blocked_email_domains: { type: 'domains', def: ['mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'yopmail.com', 'trashmail.com'], doc: 'Throw-away e-mail domains that earn nothing.' },
  account_events_per_day: { type: 'int', def: 20, min: 1, max: 100000, doc: 'Earning events counted per person per 24 hours.' },
  new_accounts_per_hour: { type: 'int', def: 100, min: 1, max: 1000000, doc: 'New people created by earning events per hour.' },
  tenant_daily_bonus_cap: { type: 'int', def: 50000, min: 0, max: 1000000000, doc: 'Most bonus credits given across the whole tenant per 24 hours.' },
  kill_switch: { type: 'bool', def: 0, doc: 'Tenant off-switch. When 1 every call except admin keys is refused (503 paused).' },
  ai_enabled: { type: 'bool', def: 1, doc: 'When 0 every AI key is refused (403 ai_off).' },
  ai_rate_per_minute: { type: 'int', def: 60, min: 1, max: 100000, doc: 'Signed calls an AI key may make per minute.' },
  ai_pending_max: { type: 'int', def: 20, min: 1, max: 1000, doc: 'Most requests one AI key may have waiting for a person.' },
  ai_approval_ttl_hours: { type: 'int', def: 24, min: 1, max: 720, doc: 'Hours a request from an AI key waits for a person before it runs out.' },
  api_rate_per_minute: { type: 'int', def: 600, min: 1, max: 1000000, doc: 'Signed calls allowed per key per minute.' },
  invoice_mail_delay_minutes: { type: 'int', def: 3, min: 0, max: 1440, doc: 'Minutes after a payment before the invoice e-mail is sent, so an item bought in the same step is already on its credit statement. 0 = at once.' },
  wording_convert_line: { type: 'str', def: 'You can convert {amount}', doc: 'Line under the balance. {amount} is filled in with credits and their US$ value.' },
  wording_settling_line: { type: 'str', def: 'Settling soon: {amount}', doc: 'Line for credits still settling. {amount} is filled in.' },
  theme_enabled: { type: 'bool', def: 1, doc: 'Show the theme skin. Balances are identical with it off.' },
  theme_name: { type: 'str', def: 'classic', doc: 'Theme pack name.' },
  theme_accent: { type: 'color', def: '#0b6b57', doc: 'Accent colour for the balance widget.' },
};

export const DEFAULTS = Object.fromEntries(Object.entries(SCHEMA).map(([k, v]) => [k, v.def]));

function parse(key, raw) {
  const s = SCHEMA[key];
  const v = JSON.parse(raw);
  return v === undefined ? s.def : v;
}

export async function getSettings(ctx) {
  if (ctx._settings) return ctx._settings;
  const rows = await ctx.db.all('SELECT key, value FROM tenant_setting WHERE tenant_id = ?', ctx.tenantId);
  const out = { ...DEFAULTS };
  for (const r of rows) if (r.key in SCHEMA) out[r.key] = parse(r.key, r.value);
  // Daily rate table beats the hand-typed INR figure once it has a rate. 'stale' keeps the last rate but pauses new INR orders.
  const fx = await currentRate(ctx, 'INR', out.fx_max_age_hours);
  out.fx_state = fx.state;
  out.fx_as_of = fx.as_of ?? null;
  out.fx_source = fx.row ? fx.row.source : null;
  if (fx.state !== 'none') {
    const paise = Math.round((fx.row.rate_x10000 / 100) * (10000 + out.fx_margin_bps) / 10000);
    out.inr_paise_raw = Math.round(fx.row.rate_x10000 / 100); // the rate before our margin: payouts to people use this
    if (paise >= 100) out.inr_paise_per_usd = paise;
    else out.fx_state = 'stale'; // an impossible rate is never used: INR orders stop instead
  }
  if (fx.state === 'none' && ctx.requireRate) out.fx_state = 'stale'; // a deployed service never prices INR on the hand-typed default
  ctx._settings = out;
  return out;
}

/** Normalised for checking: compatibility forms folded, accents and invisible characters removed, look-alike letters and digits mapped, lower case. */
const CONFUSE = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0445': 'x', '\u0443': 'y', '\u0456': 'i', '\u03bf': 'o', '\u03b1': 'a', '\u0455': 's', '\u043a': 'k', '\u043c': 'm', '\u0442': 't', '\u0432': 'b', '\u043d': 'h', '\u0192': 'f', '\ua730': 'f', '\u1d00': 'a', '\u1d0b': 'k', '\u1d07': 'e' };
const fold = (t) => [...String(t).normalize('NFKD').replace(/[\p{M}\p{Cf}\p{Cc}]/gu, '').toLowerCase()].map((c) => CONFUSE[c] ?? c).join('');
const squash = (t) => fold(t).replace(/[^a-z]+/g, '');
const tokens = (t) => fold(t).split(/[^a-z]+/).filter((w) => w.length > 1);
const WORDS = [['fa', 'ke'], ['pre', 'tend'], ['worth', 'less'], ['ju', 'nk'], ['tra', 'sh'], ['use', 'less'], ['play', 'money'], ['toy', 'money'], ['mono', 'poly'], ['pho', 'ny'], ['sc', 'am'], ['bo', 'gus'], ['dum', 'my'], ['sh', 'am'], ['imita', 'tion']].map((x) => x.join(''));
const BAD_WORDS = new RegExp(WORDS.join('|'));
const CURRENCY_WORDS = ['dollar', 'dollars', 'euro', 'euros', 'rupee', 'rupees', 'pound', 'pounds', 'yen', 'yuan', 'dirham', 'dinar', 'franc', 'peso', 'rand', 'bucks', 'buck', 'pesos', 'rupiah', 'bitcoin', 'ether', 'ethereum', 'tether', 'usdt', 'usdc', 'btc', 'eth', 'rs', 'us', 's', 'c', 'e'];
const CURRENCY_CODES = (() => {
  try { return Intl.supportedValuesOf('currency').map((x) => x.toLowerCase()); } catch { return ['usd', 'inr', 'eur', 'gbp', 'aed', 'jpy', 'cad', 'aud', 'chf', 'sgd', 'cny']; }
})();
const CURRENCY_LIKE = { test: (t) => CURRENCY_WORDS.includes(t) || CURRENCY_CODES.includes(t) };

export function validate(key, value) {
  const s = Object.hasOwn(SCHEMA, key) ? SCHEMA[key] : null;
  if (!s) throw new ApiError(400, 'unknown_setting', `Unknown setting: ${key}`);
  const bad = (m) => new ApiError(400, 'bad_setting', `${key}: ${m}`);
  switch (s.type) {
    case 'int':
      if (!Number.isInteger(value) || value < s.min || value > s.max) throw bad(`whole number ${s.min} to ${s.max}`);
      return value;
    case 'intnull':
      if (value === null) return null;
      if (!Number.isInteger(value) || value < s.min || value > s.max) throw bad(`null or whole number ${s.min} to ${s.max}`);
      return value;
    case 'bool':
      if (value === true || value === 1) return 1;
      if (value === false || value === 0) return 0;
      throw bad('must be 0 or 1');
    case 'str':
      if (typeof value !== 'string' || !value.length || value.length > 120) throw bad('text up to 120 characters');
      if (/[<>]/.test(value)) throw bad('no angle brackets');
      if (BAD_WORDS.test(squash(value))) throw bad('this wording is not allowed');
      if (key.startsWith('wording_') && /\p{Sc}/u.test(value.normalize('NFKC'))) throw bad('no currency sign in this line');
      if (['currency_name', 'unit_label', 'unit_symbol'].includes(key) && (/\p{Sc}/u.test(value.normalize('NFKC')) || CURRENCY_LIKE.test(squash(value)) || tokens(value).some((w) => CURRENCY_LIKE.test(w)))) throw bad('a currency sign or code cannot be the name or label (the real-money amount always shows next to it)');
      if (key === 'unit_symbol' && (/\p{Sc}/u.test(value.normalize('NFKC')) || /^[\s\p{Sc}\p{Cf}]*$/u.test(value) || !/^[A-Za-z0-9]{2,6}$/.test(value))) throw bad('the symbol is 1 to 6 letters or digits (or "coin"), never a currency sign');
      return value;
    case 'url':
      if (value === null) return null;
      if (typeof value !== 'string' || value.length > 200 || !/^https:\/\/[A-Za-z0-9.-]+(\/[A-Za-z0-9._~\/%?=&#-]*)?$/.test(value)) throw bad('null or an https link');
      return value;
    case 'cur':
      if (value !== 'INR' && value !== 'USD') throw bad("must be 'INR' or 'USD'");
      return value;
    case 'curnull':
      if (value === null) return null;
      if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) throw bad('null or a 3-letter code like EUR');
      return value;
    case 'color':
      if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) throw bad('colour like #0b6b57');
      return value;
    case 'packs': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('an object like {"3400": 239900}');
      const ks = Object.keys(value);
      if (ks.length > 50 || !ks.every((k) => /^[1-9][0-9]{0,9}$/.test(k) && Number.isSafeInteger(value[k]) && value[k] >= 100 && value[k] <= 100000000000)) throw bad('up to 50 packs: whole credits and a price in paise (at least 100)');
      // a typing slip cannot make credits almost worthless: each credit must cost between 40 and 160 paise (₹0.40 to ₹1.60; 100 credits = US$1)
      if (!ks.every((k) => value[k] >= Number(k) * 40 && value[k] <= Number(k) * 160)) throw bad('each credit must cost between 40 and 160 paise');
      return value;
    }
    case 'testpack': {
      if (value === null) return null;
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('null, or one pack like {"100": 100} (credits: 100 paise)');
      const ks = Object.keys(value);
      if (ks.length !== 1 || !/^[1-9][0-9]{0,3}$/.test(ks[0])) throw bad('exactly one pack of 1 to 9999 credits');
      if (value[ks[0]] !== 100) throw bad('the test pack costs exactly 100 paise (₹1)');
      return value;
    }
    case 'domains':
      if (!Array.isArray(value) || value.length > 500 || !value.every((d) => typeof d === 'string' && /^[a-z0-9.-]{3,100}$/.test(d))) throw bad('list of lower-case domains');
      return value;
  }
}

export async function setSettings(ctx, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new ApiError(400, 'bad_request', 'Send an object of settings.');
  const clean = {};
  for (const [k, v] of Object.entries(patch)) clean[k] = validate(k, v);
  const before = await getSettings(ctx);
  if ('credits_per_usd' in clean && clean.credits_per_usd !== before.credits_per_usd) {
    const any = await ctx.db.first('SELECT 1 x FROM entry WHERE tenant_id = ? LIMIT 1', ctx.tenantId);
    if (any) throw new ApiError(409, 'rate_locked', 'Credits per US$1 cannot change once credits exist.');
  }
  if ('inr_paise_per_usd' in clean && before.fx_state === 'none') {
    const o = before.inr_paise_per_usd;
    if (Math.abs(clean.inr_paise_per_usd - o) * 10 > o) throw new ApiError(422, 'rate_change_too_big', 'The INR rate can move by at most 10% in one change.');
  }
  for (const [k, v] of Object.entries(clean)) {
    await ctx.db.run(
      'INSERT INTO tenant_setting (tenant_id, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      ctx.tenantId, k, JSON.stringify(v), ctx.now(),
    );
    await audit(ctx, 'setting.change', { key: k, from: before[k], to: v });
  }
  ctx._settings = null;
  return getSettings(ctx);
}

export async function seedDefaults(ctx) {
  for (const [k, v] of Object.entries(DEFAULTS)) {
    await ctx.db.run('INSERT INTO tenant_setting (tenant_id, key, value, updated_at) VALUES (?,?,?,?)', ctx.tenantId, k, JSON.stringify(v), ctx.now());
  }
}

// ----- money conversion (credits <-> currency minor units) -----
export function minorPerUsd(s, cur) {
  if (cur === 'USD') return 100;
  if (cur === 'INR') return s.inr_paise_per_usd;
  throw new ApiError(400, 'bad_currency', 'Currency must be INR or USD.');
}
/** Whole credits worth at most this much money (rounds down, never over-applies). */
export function creditsFromMinor(s, cur, minor) {
  return Math.floor((minor * s.credits_per_usd) / minorPerUsd(s, cur));
}
/** Money value of credits, rounded in the person's favour. */
export function minorFromCredits(s, cur, credits) {
  return Math.ceil((credits * minorPerUsd(s, cur)) / s.credits_per_usd);
}
/** The packs in force: the owner's one-off ₹1 test pack (setting inr_test_pack, null by default) under the real list; a real pack of the same size wins. */
export const livePacks = (s) => ({ ...(s.inr_test_pack ?? {}), ...(s.inr_packs ?? {}) });
/** Fixed INR list price (paise) of a listed pack, or null when the size is not a pack. */
/** Owner table 6 Dec 2026 (housie common.js TB.PACKS): the US$ list price in cents per pack. Fixed, never derived from an exchange rate. */
export const USD_PACKS = Object.freeze({ 3400: 3400, 5100: 5100, 6700: 6700, 8400: 8400, 10100: 10100, 16900: 16900, 25300: 25300, 42100: 42100 });
export function packPrice(s, credits) {
  const packs = livePacks(s);
  const p = Object.hasOwn(packs, String(credits)) ? packs[String(credits)] : null;
  return Number.isSafeInteger(p) && p > 0 ? p : null;
}
export function fmtUsd(s, credits) {
  return (credits / s.credits_per_usd).toFixed(2);
}
/** US$ text from whole cents, with no extra rounding. Used by the convert line so it shows exactly the gross a request records (floored in calculate()). */
export function fmtUsdMinor(cents) {
  return (Math.round(cents) / 100).toFixed(2);
}
export const fmtCredits = (n) => Number(n).toLocaleString('en-US');
/** Rupees for a person to read: the rupee sign and Indian grouping (2,39,900), paise only when there are some. Own grouping, no locale data needed. */
export function fmtInr(minor) {
  const n = Math.abs(Math.round(minor));
  const rupees = String(Math.trunc(n / 100));
  const grouped = rupees.length <= 3 ? rupees : rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + rupees.slice(-3);
  const paise = n % 100;
  return `${minor < 0 ? '-' : ''}₹${grouped}${paise ? `.${String(paise).padStart(2, '0')}` : ''}`;
}
/** "2,000 credits (US$20.00)" - credits first, US$ second. */
export const creditsText = (s, n) => `${fmtCredits(n)} ${s.currency_name} = US$${fmtUsd(s, n)}`;
/** Never a bare symbol: the name and the real-money companion always go together. */
export const displayText = (s, n, localText = null) => `${creditsText(s, n)}${localText ? ` (${localText})` : ''}`;
export const COIN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" role="img" aria-label="coin"><circle cx="12" cy="12" r="10" fill="#f2b632" stroke="#a8741a" stroke-width="2"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="#a8741a" stroke-width="1.5"/><path d="M9.5 15V9l2.5 3 2.5-3v6" fill="none" stroke="#a8741a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
