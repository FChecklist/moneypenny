// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261223-WO16 | Date: 2026-12-23 | Purpose: invoice engine (numbering, snapshot, credit transaction IDs); new snapshots freeze the tenant's currency words (AUD-MNP-01).
// The one invoice engine (docs/INVOICE-SPEC.md). Everything here is per payment and per applied item, never per product:
// a product only differs by its row in products.js.
//
//   issueInvoice()   once per verified payment: series, gapless number, frozen snapshot, delivery rows
//   mintMpc()        one Moneypenny credit transaction ID per item that credits are applied to
//   invoiceView()    the invoice plus its live credit statement (the statement lines are the MPC rows linked to it)
import { newId } from '../util.js';
import { getSettings } from '../settings.js';
import { currentRate } from '../fx.js';
import { audit } from '../audit.js';
import { productRow, productCode } from './products.js';
import { PAYEE } from '../payee.js';

const IST = 19800000;
const MIN = 60000;

// ---------- dates (all invoice dates are Indian time) ----------
export const istParts = (ms) => {
  const d = new Date(ms + IST);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds() };
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
export const fmtDate = (ms) => { const t = istParts(ms); return `${p2(t.d)} ${MONTHS[t.m - 1]} ${t.y}`; };
export const fmtTime = (ms) => { const t = istParts(ms); return `${p2(t.hh)}:${p2(t.mm)}:${p2(t.ss)}`; };
export const ymd = (ms) => { const t = istParts(ms); return `${t.y}${p2(t.m)}${p2(t.d)}`; };
/** Indian financial year (April to March) of a moment, as "2026-27". */
export const fyOf = (ms) => {
  const { y, m } = istParts(ms);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${p2((start + 1) % 100)}`;
};

// ---------- series and numbers ----------
/** The series is fixed by the payment currency only: INR is Indian, anything else is foreign. */
export const seriesFor = (currency, kind = 'invoice') => (kind === 'credit_note' ? (currency === 'INR' ? 'CN-IN' : 'CN-EX') : currency === 'INR' ? 'IN' : 'EX');
export const SERIES = ['IN', 'EX', 'CN-IN', 'CN-EX'];

/** The next number of a series in a financial year. Runs inside the same transaction as the invoice, so a failure leaves no gap. */
export async function nextNumber(ctx, series, fy) {
  await ctx.db.run('INSERT INTO invoice_counter (tenant_id, series, fy, last_no) VALUES (?,?,?,0) ON CONFLICT (tenant_id, series, fy) DO NOTHING', ctx.tenantId, series, fy);
  await ctx.db.run('UPDATE invoice_counter SET last_no = last_no + 1 WHERE tenant_id = ? AND series = ? AND fy = ?', ctx.tenantId, series, fy);
  const { last_no: seq } = await ctx.db.first('SELECT last_no FROM invoice_counter WHERE tenant_id = ? AND series = ? AND fy = ?', ctx.tenantId, series, fy);
  return { seq, number: `ITS/${series}/${fy}/${String(seq).padStart(6, '0')}` };
}

// ---------- money ----------
/** round(a * b / c) with whole numbers only (no float drift, no overflow). */
export const mulDiv = (a, b, c) => Number((BigInt(a) * BigInt(b) * 2n + BigInt(c)) / (2n * BigInt(c)));

const clean = (v, max = 120) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max) : null) || null;
/** What a product may tell us about the item and the buyer. Short plain text only; anything else is dropped. */
export function cleanMeta(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const item = m.item && typeof m.item === 'object' && !Array.isArray(m.item) ? m.item : {};
  const out = {
    product: clean(m.product, 60),
    name: clean(m.name ?? m.payer_name),
    ref: clean(m.ref ?? m.customer_ref, 60),
    rzp_payment_id: clean(m.rzp_payment_id, 60),
    item: Object.fromEntries(['name', 'id', 'product', 'date', 'module', 'service'].map((k) => [k, clean(item[k])]).filter(([, v]) => v)),
  };
  if (Number.isInteger(m.paid_at) && m.paid_at > 0) out.paid_at = m.paid_at;
  return out.product || out.name || out.ref || out.rzp_payment_id || Object.keys(out.item).length || out.paid_at ? out : null;
}

// ---------- the exchange-rate facts of a foreign invoice ----------
const SOURCE_NAME = { 'er-api': 'Exchange Rate API', fawaz: 'fawaz currency API', manual: 'rate set by the owner' };
/** INR equivalent of a foreign payment, with the named rate. Never invented: no real rate on record = null and a flag. */
async function fxFacts(ctx, s, currency, amountMinor) {
  const none = (flag) => ({ currency, inr_equiv_minor: null, rate: null, rate_source: null, rate_date: null, flag });
  if (currency !== 'USD') return none('rate_not_available'); // only the US dollar has a rate table
  const r = await currentRate(ctx, 'INR', s.fx_max_age_hours);
  if (!r.row || r.state === 'stale' || r.state === 'none') return none('rate_not_available');
  if (!SOURCE_NAME[r.row.source]) return none('rate_not_available'); // the stub holds sample numbers, not a rate
  return { currency, inr_equiv_minor: mulDiv(amountMinor, r.row.rate_x10000, 10000), rate_x10000: r.row.rate_x10000, rate_source: SOURCE_NAME[r.row.source], rate_date: r.row.valid_from, flag: null };
}

// ---------- the invoice ----------
const brandOf = (row) => ({ header: row.header, name: row.name, tagline: row.tagline, logo: row.logo, website: row.website, mailbox: row.mailbox, item_label: row.itemLabel, fields: row.fields, usage: row.usage, credit_word: row.credit_word, next_use: row.next_use, thanks: row.thanks });

/**
 * Makes the invoice of one verified payment. Safe to call twice: the payment has one invoice, ever.
 * p: { lotId, paymentRef, orderRef, account, currency, paidMinor, credits, openingCredits, meta }
 * Without a known product nothing is numbered: the payment waits in invoice_pending until a person names the product.
 */
export async function issueInvoice(ctx, p) {
  const found = await ctx.db.first("SELECT id, number FROM invoice WHERE tenant_id = ? AND payment_ref = ? AND kind = 'invoice'", ctx.tenantId, p.paymentRef);
  if (found) return { id: found.id, number: found.number, already: true };
  const meta = p.meta || {};
  const row = productRow(meta.product);
  if (!row) {
    await ctx.db.run('INSERT INTO invoice_pending (tenant_id, payment_ref, lot_id, opening_credits, created_at, meta) VALUES (?,?,?,?,?,?) ON CONFLICT (tenant_id, payment_ref) DO NOTHING', ctx.tenantId, p.paymentRef, p.lotId, p.openingCredits, ctx.now(), JSON.stringify({ ...meta, order_ref: p.orderRef ?? null }));
    await audit(ctx, 'invoice.needs_product', { payment_ref: p.paymentRef, product: meta.product ?? null });
    return { id: null, number: null, pending: true };
  }
  const s = await getSettings(ctx);
  const now = ctx.now();
  const paidAt = meta.paid_at && meta.paid_at <= now + 5 * MIN ? meta.paid_at : now;
  const fy = fyOf(now);
  const series = seriesFor(p.currency);
  const { seq, number } = await nextNumber(ctx, series, fy);
  const id = newId('inv');
  const total = p.paidMinor;
  const snap = {
    v: 1,
    number, series, fy, kind: 'invoice',
    invoice_type: series === 'IN' ? 'indian' : 'foreign',
    product: row.key,
    brand: brandOf(row),
    issued_at: now,
    order_ref: p.orderRef ?? null,
    buyer: { name: meta.name ?? null, email: p.account.email_norm, account_ref: meta.ref ?? `MNP-${p.account.id.replace(/^acc_/, '').slice(0, 8)}`, account_id: p.account.id },
    item: meta.item ?? {},
    payee: { ...PAYEE },
    payment: { rzp_payment_id: meta.rzp_payment_id ?? p.paymentRef, paid_at: paidAt, currency: p.currency, amount_minor: total },
    // the tenant's own currency words (settings currency_name and unit_label), frozen now so the receipt never changes later;
    // the receipt prints them instead of a fixed "Credits" (AUD-MNP-01), the same words the balance, widget and quote show
    words: { currency_name: s.currency_name, unit_label: s.unit_label },
    lines: [{ description: s.currency_name, credit_word: row.credit_word, credits: p.credits, qty: 1, unit_minor: total, amount_minor: total }],
    subtotal_minor: total, discount_minor: 0, total_minor: total, paid_minor: total, due_minor: 0,
    statement: { opening_credits: p.openingCredits, purchased_credits: p.credits, rate_x10000: mulDiv(total, 100, p.credits) },
    fx: series === 'IN' ? null : await fxFacts(ctx, s, p.currency, total),
  };
  await ctx.db.run(
    'INSERT INTO invoice (id, tenant_id, number, series, fy, seq, kind, product, account_id, buyer_email, payment_ref, order_ref, currency, total_minor, credits, issued_at, snapshot) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, ctx.tenantId, number, series, fy, seq, 'invoice', row.key, p.account.id, p.account.email_norm, p.paymentRef, p.orderRef ?? null, p.currency, total, p.credits, now, JSON.stringify(snap),
  );
  // delivery: the product by signed webhook now, the person by e-mail from the product's own mailbox a few minutes later
  // (so an item bought in the same step is already on the statement the e-mail carries)
  for (const [channel, event, at] of [['webhook', 'invoice.issued', now], ['email', 'invoice.issued', now + s.invoice_mail_delay_minutes * MIN]]) {
    await ctx.db.run(
      'INSERT INTO invoice_delivery (id, tenant_id, invoice_id, product, channel, event, ref, status, next_at, to_addr, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      newId('dlv'), ctx.tenantId, id, row.key, channel, event, '', 'pending', at, channel === 'email' ? p.account.email_norm : null, now,
    );
  }
  await audit(ctx, 'invoice.issue', { id, number, product: row.key, payment_ref: p.paymentRef });
  await ctx.db.run('DELETE FROM invoice_pending WHERE tenant_id = ? AND payment_ref = ?', ctx.tenantId, p.paymentRef);
  return { id, number };
}

// ---------- the Moneypenny credit transaction ID ----------
/**
 * One ID per item credits were applied to: MPC-<CODE>-<YYYYMMDD>-<NNNNNN>. Made when the hold is captured (the credits are spent).
 * The same hold never gets a second ID. A product with no confirmed registry code, or a name that is not in the product table,
 * gets no ID (null and a reason): an ID is never made up.
 */
export async function mintMpc(ctx, hold) {
  const existing = await ctx.db.first('SELECT * FROM mpc_txn WHERE hold_id = ?', hold.id);
  if (existing) return mpcOut(existing, await invoiceNumberOf(ctx, existing.invoice_id));
  const row = productRow(hold.product);
  if (!row) return { mpc_txn_id: null, mpc_note: 'product_not_in_invoice_table' };
  const code = productCode(hold.product);
  if (!code) return { mpc_txn_id: null, mpc_note: 'registry_code_not_confirmed' };
  if (!(hold.credits > 0)) return { mpc_txn_id: null, mpc_note: 'no_credits_applied' };
  const meta = hold.apply_meta ? JSON.parse(hold.apply_meta) : {};
  const now = ctx.now();
  const day = ymd(now);
  await ctx.db.run('INSERT INTO mpc_counter (code, day, last_no) VALUES (?,?,0) ON CONFLICT (code, day) DO NOTHING', code, day);
  await ctx.db.run('UPDATE mpc_counter SET last_no = last_no + 1 WHERE code = ? AND day = ?', code, day);
  const { last_no: seq } = await ctx.db.first('SELECT last_no FROM mpc_counter WHERE code = ? AND day = ?', code, day);
  const id = `MPC-${code}-${day}-${String(seq).padStart(6, '0')}`;
  // the invoice whose purchase this applies to: the person's latest invoice of this product with room left on its statement
  const inv = await ctx.db.first("SELECT * FROM invoice WHERE tenant_id = ? AND account_id = ? AND product = ? AND kind = 'invoice' ORDER BY issued_at DESC, seq DESC LIMIT 1", ctx.tenantId, hold.account_id, row.key);
  let invoiceId = null, value = null, currency = null;
  if (inv) {
    const snap = JSON.parse(inv.snapshot);
    const used = (await ctx.db.first('SELECT COALESCE(SUM(credits),0) n FROM mpc_txn WHERE invoice_id = ?', inv.id)).n;
    if (used + hold.credits <= snap.statement.opening_credits + snap.statement.purchased_credits) {
      invoiceId = inv.id;
      value = mulDiv(snap.total_minor, hold.credits, snap.statement.purchased_credits);
      currency = inv.currency;
    }
  }
  if (value == null) { // not tied to an invoice: valued in US dollars at the rate held with the credits
    currency = 'USD';
    value = mulDiv(hold.credits, 100, hold.rate_cpu || 100);
  }
  await ctx.db.run(
    'INSERT INTO mpc_txn (id, tenant_id, code, day, seq, product, item, item_id, item_name, account_id, hold_id, invoice_id, credits, value_minor, currency, rate_cpu, rate_inr, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, ctx.tenantId, code, day, seq, row.key, hold.item ?? null, meta.item_id ?? null, meta.item_name ?? null, hold.account_id, hold.id, invoiceId, hold.credits, value, currency, hold.rate_cpu ?? null, hold.rate_inr ?? null, hold.apply_meta ?? null, now,
  );
  if (invoiceId) {
    await ctx.db.run(
      "INSERT INTO invoice_delivery (id, tenant_id, invoice_id, product, channel, event, ref, status, next_at, created_at) VALUES (?,?,?,?,'webhook','invoice.credits_applied',?,'pending',?,?)",
      newId('dlv'), ctx.tenantId, invoiceId, row.key, id, now, now,
    );
  }
  const created = await ctx.db.first('SELECT * FROM mpc_txn WHERE id = ?', id);
  return mpcOut(created, inv?.number ?? null);
}

const invoiceNumberOf = async (ctx, invoiceId) => (invoiceId ? (await ctx.db.first('SELECT number FROM invoice WHERE id = ?', invoiceId))?.number ?? null : null);
export const mpcOut = (r, invoiceNumber = null) => ({
  mpc_txn_id: r.id,
  mpc: { id: r.id, code: r.code, product: r.product, item: r.item, item_id: r.item_id, item_name: r.item_name, credits: r.credits, value_minor: r.value_minor, currency: r.currency, rate_cpu: r.rate_cpu, rate_inr: r.rate_inr, invoice_id: r.invoice_id, invoice_number: invoiceNumber, created_at: r.created_at },
});

/** Cleans what a product said about an item it holds credits for (kept on the hold, printed on the statement). */
export const cleanApplyMeta = (b) => {
  const m = { item_id: clean(b.item_id, 80), item_name: clean(b.item_name), item_date: clean(b.item_date, 40), item_module: clean(b.item_module), item_product: clean(b.item_product) };
  const out = Object.fromEntries(Object.entries(m).filter(([, v]) => v));
  return Object.keys(out).length ? JSON.stringify(out) : null;
};

// ---------- reading ----------
/** The invoice with its credit statement. The money parts never change; statement lines are the items applied since. */
export async function invoiceView(ctx, row) {
  const snap = JSON.parse(row.snapshot);
  const lines = await ctx.db.all('SELECT id, item, item_id, item_name, credits, value_minor, created_at, meta FROM mpc_txn WHERE invoice_id = ? ORDER BY created_at, seq', row.id);
  const st = snap.statement;
  const openingValue = mulDiv(snap.total_minor, st.opening_credits, st.purchased_credits);
  const applied = lines.reduce((n, l) => n + l.credits, 0);
  const appliedValue = lines.reduce((n, l) => n + l.value_minor, 0);
  return {
    id: row.id,
    ...snap,
    statement: {
      ...st,
      opening_value_minor: openingValue,
      purchased_value_minor: snap.total_minor,
      applied: lines.map((l) => ({ mpc_txn_id: l.id, item: l.item, item_id: l.item_id, item_name: l.item_name, item_date: (l.meta ? JSON.parse(l.meta).item_date : null) ?? null, credits: l.credits, value_minor: l.value_minor, created_at: l.created_at })),
      applied_credits: applied,
      applied_value_minor: appliedValue,
      closing_credits: st.opening_credits + st.purchased_credits - applied,
      closing_value_minor: openingValue + snap.total_minor - appliedValue,
    },
  };
}

export const invoiceSummary = (row, base = '') => {
  const snap = JSON.parse(row.snapshot);
  return {
    id: row.id, number: row.number, series: row.series, fy: row.fy, kind: row.kind, invoice_type: snap.invoice_type, product: row.product,
    email: row.buyer_email, currency: row.currency, total_minor: row.total_minor, credits: row.credits, issued_at: row.issued_at,
    payment_ref: row.payment_ref, order_ref: row.order_ref, inr_equiv_minor: snap.fx?.inr_equiv_minor ?? null, fx_flag: snap.fx?.flag ?? null,
  };
};


/** Two clean metas, the second wins field by field (an empty field never wipes a known one). */
export function mergeMeta(a, b) {
  const x = a || {}, y = b || {};
  const out = { ...x };
  for (const [k, v] of Object.entries(y)) if (v != null && k !== 'item') out[k] = v;
  out.item = { ...(x.item || {}), ...(y.item || {}) };
  return out;
}
