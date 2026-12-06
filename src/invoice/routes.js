// HTTP handlers of the invoice engine: what a product pulls, what an admin runs, and the signed view link.
import { ApiError, safeEqual, ref } from '../util.js';
import { audit } from '../audit.js';
import { findAccount } from '../accounts.js';
import { productRow } from './products.js';
import { issueInvoice, invoiceView, invoiceSummary, mpcOut, cleanMeta, fyOf, SERIES } from './engine.js';
import { renderHtml, renderText } from './render.js';
import { viewSig, viewUrl, viewUrlAt, deliverInvoices, requeueFailed } from './delivery.js';

/**
 * Which product's invoices this caller may see. A key made for one product sees only that product. An admin key may name any
 * product or none (all). Any other key that is not made for a product is REFUSED (403 key_not_bound): until a product key is
 * issued bound to its product, it could read every other product's invoices and MPC IDs.
 */
export async function scopeProduct(ctx, asked) {
  const row = asked ? productRow(asked) : null;
  if (asked && !row) throw new ApiError(400, 'unknown_product', 'That product is not in the product table.');
  const k = ctx.keyId ? await ctx.db.first('SELECT product FROM api_key WHERE key_id = ?', ctx.keyId) : null;
  if (k?.product) {
    if (row && row.key !== k.product) throw new ApiError(403, 'wrong_product', 'This key belongs to another product.');
    return k.product;
  }
  if (ctx.scope === 'admin') return row?.key ?? null;
  throw new ApiError(403, 'key_not_bound', 'This key is not made for one product, so it cannot read invoices. Ask for a key bound to your product.');
}

const lim = (v) => Math.min(Math.max(Number(v) || 50, 1), 100);

/** GET /v1/invoices?product=&email=&limit=&before= : newest first. `before` is an issued_at (ms), exclusive. */
export async function listInvoices(ctx, q, base, master) {
  const product = await scopeProduct(ctx, q.get('product'));
  const email = q.get('email') ? (await findAccount(ctx, q.get('email')))?.email_norm ?? '\u0000none' : null;
  const rows = await ctx.db.all(
    `SELECT * FROM invoice WHERE tenant_id = ? ${product ? 'AND product = ?' : ''} ${email ? 'AND buyer_email = ?' : ''} ${q.get('before') ? 'AND issued_at < ?' : ''} ORDER BY issued_at DESC, seq DESC LIMIT ?`,
    ctx.tenantId, ...(product ? [product] : []), ...(email ? [email] : []), ...(q.get('before') ? [Number(q.get('before'))] : []), lim(q.get('limit')),
  );
  const invoices = [];
  for (const r of rows) invoices.push({ ...invoiceSummary(r), view_url: await viewUrl(base, master, r.id, ctx.now()) });
  return { invoices };
}

/** GET /v1/invoices/{id} : the whole invoice and its credit statement as data (the product draws its own billing page from it). */
export async function getInvoice(ctx, id, base, master) {
  const row = await ctx.db.first('SELECT * FROM invoice WHERE tenant_id = ? AND id = ?', ctx.tenantId, id);
  if (!row) throw new ApiError(404, 'no_invoice', 'No such invoice.');
  await scopeProduct(ctx, row.product); // 403 when the key belongs to another product
  return { invoice: await invoiceView(ctx, row), view_url: await viewUrl(base, master, row.id, ctx.now()) };
}

/** GET /v1/mpc_txn?hold_id= or ?product=&email= : the Moneypenny credit transaction IDs. */
export async function listMpc(ctx, q) {
  const product = await scopeProduct(ctx, q.get('product'));
  const hold = q.get('hold_id');
  const email = q.get('email') ? (await findAccount(ctx, q.get('email')))?.id ?? '\u0000none' : null;
  if (!hold && !email) throw new ApiError(400, 'bad_request', 'Give hold_id or email.');
  const rows = await ctx.db.all(
    `SELECT m.*, i.number inv_number FROM mpc_txn m LEFT JOIN invoice i ON i.id = m.invoice_id WHERE m.tenant_id = ? ${product ? 'AND m.product = ?' : ''} ${hold ? 'AND m.hold_id = ?' : 'AND m.account_id = ?'} ORDER BY m.created_at DESC, m.seq DESC LIMIT 100`,
    ctx.tenantId, ...(product ? [product] : []), hold ? hold : email,
  );
  return { transactions: rows.map((r) => mpcOut(r, r.inv_number).mpc) };
}

// ---------- admin ----------
/** POST /v1/admin/invoices/issue : makes the invoice of a verified payment that arrived without a product. */
export async function issuePending(ctx, b) {
  const payRef = ref(b.payment_ref, 'payment_ref').toLowerCase();
  const pend = await ctx.db.first('SELECT * FROM invoice_pending WHERE tenant_id = ? AND payment_ref = ?', ctx.tenantId, payRef);
  if (!pend) {
    const done = await ctx.db.first("SELECT id, number FROM invoice WHERE tenant_id = ? AND payment_ref = ? AND kind = 'invoice'", ctx.tenantId, payRef);
    if (done) return { id: done.id, number: done.number, already: true };
    throw new ApiError(404, 'no_pending_invoice', 'No verified payment is waiting for an invoice with that reference.');
  }
  if (!productRow(b.product)) throw new ApiError(400, 'unknown_product', 'That product is not in the product table.');
  const lot = await ctx.db.first('SELECT l.*, a.email_norm, a.id aid FROM lot l JOIN account a ON a.id = l.account_id WHERE l.id = ?', pend.lot_id);
  const old = JSON.parse(pend.meta || '{}');
  const meta = cleanMeta({ ...old, ...b, product: b.product, item: { ...(old.item || {}), ...(b.item || {}) } });
  const out = await issueInvoice(ctx, { lotId: lot.id, paymentRef: payRef, orderRef: old.order_ref ?? null, account: { id: lot.aid, email_norm: lot.email_norm }, currency: lot.currency, paidMinor: lot.paid_minor, credits: lot.original, openingCredits: pend.opening_credits, meta });
  return { id: out.id, number: out.number };
}

export const listPending = async (ctx) => ({ pending: await ctx.db.all('SELECT payment_ref, lot_id, opening_credits, created_at FROM invoice_pending WHERE tenant_id = ? ORDER BY created_at', ctx.tenantId) });

/** GET /v1/admin/invoices/export?fy=2026-27&series=IN : the two series are listed apart, never mixed. */
export async function exportInvoices(ctx, q) {
  const fy = q.get('fy') || fyOf(ctx.now());
  const only = q.get('series');
  if (only && !SERIES.includes(only)) throw new ApiError(400, 'bad_request', `series must be one of ${SERIES.join(', ')}.`);
  const out = { fy, series: {} };
  for (const s of only ? [only] : SERIES) {
    const rows = await ctx.db.all('SELECT * FROM invoice WHERE tenant_id = ? AND fy = ? AND series = ? ORDER BY seq', ctx.tenantId, fy, s);
    out.series[s] = rows.map((r) => ({ ...invoiceSummary(r), fx_flag: JSON.parse(r.snapshot).fx?.flag ?? null }));
  }
  return out;
}

/** POST /v1/admin/invoices/deliver : sends what is due now (webhooks and e-mail). { requeue: true } first gives failed rows a fresh start. */
export async function runDelivery(ctx, b, app) {
  const re = b.requeue ? await requeueFailed(ctx) : null;
  await audit(ctx, 'invoice.deliver', { requeue: !!b.requeue });
  ctx.setAfter(() => app.deliverInvoices(ctx.tenantId)); // the sending itself happens after this transaction closes
  return { ...(re ?? {}) };
}

// ---------- the signed view link (no key: the signature is the key) ----------
/** GET /inv/{id}?e=<expiry seconds>&s=<sig>&f=html|text . Same 404 for an unknown invoice, a wrong signature and an expired link. */
export async function viewResponse(app, url) {
  const m = url.pathname.match(/^\/inv\/(inv_[a-f0-9]{32})$/);
  const notFound = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (!m) return notFound();
  const sig = url.searchParams.get('s') || '';
  const e = url.searchParams.get('e') || '';
  if (!/^\d{1,12}$/.test(e)) return notFound();
  const exp = Number(e);
  if (!safeEqual(sig, await viewSig(app.master, m[1], exp))) return notFound(); // the expiry is inside the signature: a changed expiry fails here
  if (app.now() > exp * 1000) return notFound(); // expired
  const row = await app.db.first('SELECT * FROM invoice WHERE id = ?', m[1]);
  if (!row) return notFound();
  const ctx = { db: app.db, tenantId: row.tenant_id, now: app.now, master: app.master };
  const v = await invoiceView(ctx, row);
  const link = await viewUrlAt(app.publicUrl, app.master, row.id, exp); // same expiry: opening a link never extends it
  const text = url.searchParams.get('f') === 'text';
  const headers = { 'content-type': text ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'" };
  return new Response(text ? renderText(v, { link }) : renderHtml(v, { mode: 'page' }), { status: 200, headers });
}

