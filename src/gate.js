// The gate: the one place products and IT Services meet.
// Products price and spend only in credits and call only this service. This service calls the payment
// rail (IT Services) through a pluggable adapter. Rail calls wait in an outbox, are retried, and end
// up as dead letters a person can requeue. Phase 0 ships only the stub rail.
import { ApiError, MIN, newId, int, ref, isUniqueError, canonEmail } from './util.js';
import { getSettings, minorFromCredits, creditsFromMinor, fmtUsd, fmtCredits, displayText, packPrice, fmtInr, USD_PACKS } from './settings.js';
import { findAccount, ensureAccount } from './accounts.js';
import { creditPurchase, payId, findPayment, claimPaymentRef } from './wallet.js';
import { settleForOrder } from './gamepay.js';
import { displayRate, currentRate } from './fx.js';
import { RATE_ATTRIBUTION } from './fx-sources.js';
import { audit } from './audit.js';
import { emit } from './outbox.js';
import { productRow } from './invoice/products.js';
import { cleanMeta, mergeMeta } from './invoice/engine.js';

const MAX_ATTEMPTS = 8;

export const withTimeout = (p, ms) =>
  new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('rail_timeout')), ms);
    Promise.resolve(p).then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
/** Rail error text is outside text: keep a short code-like string, nothing that could carry a name or address. */
const safeError = (e) => String((e && e.code) || (e && e.message) || 'error').replace(/[^A-Za-z0-9 _.:-]/g, '?').slice(0, 80);

// ---------- price list (credits, per tenant and product) ----------
export async function setCatalogue(ctx, b) {
  const product = ref(b.product, 'product', 60);
  const item = ref(b.item, 'item', 60);
  const credits = int(b.credits, 'credits', { min: 1, max: 1000000000 });
  const active = b.active === 0 || b.active === false ? 0 : 1;
  const old = await ctx.db.first('SELECT credits, active FROM catalogue_item WHERE tenant_id = ? AND product = ? AND item = ?', ctx.tenantId, product, item);
  await ctx.db.run(
    'INSERT INTO catalogue_item (tenant_id, product, item, credits, active, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(tenant_id, product, item) DO UPDATE SET credits = excluded.credits, active = excluded.active, updated_at = excluded.updated_at',
    ctx.tenantId, product, item, credits, active, ctx.now(),
  );
  await audit(ctx, 'catalogue.set', { product, item, from: old ?? null, to: { credits, active } });
  return { product, item, credits, active };
}

export async function listCatalogue(ctx, product = null, { activeOnly = false } = {}) {
  const rows = await ctx.db.all(
    `SELECT product, item, credits, active FROM catalogue_item WHERE tenant_id = ? ${product ? 'AND product = ?' : ''} ${activeOnly ? 'AND active = 1' : ''} ORDER BY product, item`,
    ctx.tenantId, ...(product ? [product] : []),
  );
  return { items: rows };
}

// ---------- prices in money (display helper) ----------
const roundInr = (s, minor) => (s.inr_round_to_rupee ? Math.ceil(minor / 100) * 100 : minor);

/** Cash price of some credits in INR or USD, rounded in our disfavour never: always enough to cover the credits. */
export function priceMinor(s, cur, credits) {
  if (cur === 'USD' && Object.hasOwn(USD_PACKS, String(credits))) return USD_PACKS[String(credits)]; // owner table 6 Dec 2026, never fx
  if (cur === 'INR') { const fixed = packPrice(s, credits); if (fixed != null) return fixed; } // a listed pack costs exactly its list price
  const raw = minorFromCredits(s, cur, credits);
  return cur === 'INR' ? roundInr(s, raw) : raw;
}

/** Fields every price answer carries: where the rate came from, how long an order keeps it. Attribution only for a real source. */
// The note follows the tenant's rate_lock_minutes setting (PR 7 follow-up, REG-S1166), so it never promises a different time than the order gets.
export function priceNote(minutes) {
  const [n, unit] = minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  return `Price held for ${n} ${unit}${n === 1 ? '' : 's'}. After that, credits may differ.`;
}
const REAL_SOURCES = ['er-api', 'fawaz'];
export function rateFields(s) {
  return {
    rate_source: s.fx_source ?? null,
    rate_as_of: s.fx_as_of ? new Date(s.fx_as_of).toISOString() : null,
    ...(REAL_SOURCES.includes(s.fx_source) ? { rate_attribution: RATE_ATTRIBUTION } : {}),
    rate_lock_minutes: s.rate_lock_minutes,
    price_note_en: priceNote(s.rate_lock_minutes),
  };
}

/** Credits, US$, the payment currencies and an optional display-only local figure, with the "rate as of" stamp. */
export async function quote(ctx, credits, currency = null) {
  const s = await getSettings(ctx);
  int(credits, 'credits', { min: 1, max: 1000000000 });
  const out = {
    credits,
    credits_text: `${fmtCredits(credits)} ${s.unit_label}`,
    currency_name: s.currency_name,
    usd: fmtUsd(s, credits),
    usd_minor: priceMinor(s, 'USD', credits),
    inr_fixed: packPrice(s, credits) != null,
    inr_minor: s.fx_state === 'stale' && packPrice(s, credits) == null ? null : priceMinor(s, 'INR', credits), // no price without a usable rate
    pay_in: ['INR', 'USD'],
    base_currency: s.base_currency,
    rate_state: s.fx_state, // fresh, fallback, stale, or none (hand-set rate)
    ...rateFields(s),
    inr_paise_per_usd: s.fx_state === 'stale' ? null : s.inr_paise_per_usd,
  };
  if (currency && currency !== 'INR' && currency !== 'USD') {
    const r = await displayRate(ctx, currency);
    out.local = r ? { currency, amount: ((credits / s.credits_per_usd) * r.units_per_usd).toFixed(2), display_only: true, rate_as_of: new Date(r.as_of).toISOString() } : null;
  } else if (s.display_currency && !(s.display_currency === 'INR' && s.fx_state === 'stale')) {
    const r = await displayRate(ctx, s.display_currency);
    out.local = r ? { currency: s.display_currency, amount: ((credits / s.credits_per_usd) * r.units_per_usd).toFixed(2), display_only: true, rate_as_of: new Date(r.as_of).toISOString() } : null;
  }
  const localText = out.local
    ? `about ${out.local.currency === 'INR' ? fmtInr(Math.round(Number(out.local.amount) * 100)) : `${out.local.amount} ${out.local.currency}`}`
    : out.inr_minor == null ? null : `about ${fmtInr(out.inr_minor)}`;
  out.display_text = displayText(s, credits, localText);
  return out;
}

// ---------- buy credits ----------
/** A product asks for credits for a person. We ask the rail for an order; credits arrive only on confirmation. */
export async function buyCredits(ctx, b, { gameRef = null, payerEmail = null } = {}) {
  const s = await getSettings(ctx);
  const orderRef = ref(b.order_ref, 'order_ref');
  const credits = int(b.credits, 'credits', { min: s.buy_min_credits, max: s.buy_max_credits });
  const cur = b.currency ?? s.base_currency;
  if (cur !== 'INR' && cur !== 'USD') throw new ApiError(400, 'bad_currency', 'Payment is in INR or USD only.');
  const fixed = (cur === 'INR' && packPrice(s, credits) != null) || (cur === 'USD' && Object.hasOwn(USD_PACKS, String(credits)));
  if (cur === 'INR' && s.fx_source === 'stub' && !ctx.allowStubRate) throw new ApiError(503, 'rate_source_not_configured', 'Paying in INR is not switched on yet: no real exchange-rate source is set up. Pay in US$ for now.');
  if (cur === 'INR' && !fixed && s.fx_state === 'stale') throw new ApiError(503, 'rate_stale', 'The exchange rate is out of date. Try again shortly or pay in US$.');
  const amount = priceMinor(s, cur, credits);
  const expected = b.expected_amount_minor == null ? null : int(b.expected_amount_minor, 'expected_amount_minor', { min: 0, max: Number.MAX_SAFE_INTEGER });
  // What the invoice will say about the product, the item and the buyer (docs/INVOICE-API.md). A product name that is not in the table is refused now, before any money moves.
  if (b.product != null && !productRow(b.product)) throw new ApiError(400, 'unknown_product', 'That product is not in the invoice product table.');
  const invoiceMeta = cleanMeta(b);

  const prior = await ctx.db.first('SELECT * FROM purchase_order WHERE tenant_id = ? AND order_ref = ?', ctx.tenantId, orderRef);
  if (prior) {
    const acc = await findAccount(ctx, b.email);
    if (!acc || acc.id !== prior.account_id || prior.credits !== credits || prior.currency !== cur) throw new ApiError(409, 'order_ref_used', 'That order reference was used for a different order.');
    // An unpaid pack order made at an old pack price is not handed out again after the price changed: use a new order reference.
    if (prior.fixed_price && ['pending_rail', 'awaiting_payment'].includes(prior.status) && prior.amount_minor !== amount) throw new ApiError(409, 'price_changed', 'The pack price has changed. Start a new order.', { amount_minor: amount });
    if (expected != null && prior.amount_minor !== expected) throw new ApiError(409, 'price_changed', 'The price has changed. Check the price and start a new order.', { amount_minor: prior.amount_minor });
    // A repeated order_ref answers with the rate facts of when the order was made, to match its old amount (PR 7 follow-up).
    const then = await ctx.db.first("SELECT source, fetched_at FROM fx_rate WHERE currency = 'INR' AND status = 'active' AND fetched_at <= ? AND valid_from <= ? ORDER BY valid_from DESC, id DESC LIMIT 1", prior.created_at, prior.created_at);
    return orderView(prior, { ...s, fx_source: then?.source ?? null, fx_as_of: then?.fetched_at ?? null, rate_lock_minutes: Math.round((prior.lock_until - prior.created_at) / MIN) });
  }
  // Optional guard: the caller sends the amount it showed the person; a different price now means no order is made.
  if (expected != null && expected !== amount) throw new ApiError(409, 'price_changed', 'The price has changed. Check the price and try again.', { amount_minor: amount });
  if (!ctx.rail || ctx.rail.name === 'not_configured') throw new ApiError(503, 'rail_not_configured', 'Buying credits is not switched on yet.');
  const known = await findAccount(ctx, b.email);
  if (known && known.status === 'frozen') throw new ApiError(403, 'account_frozen', 'This account is paused.');
  const acc = await ensureAccount(ctx, b.email, { velocity: true });
  const id = newId('ord');
  const now = ctx.now();
  await ctx.db.run(
    "INSERT INTO purchase_order (id, tenant_id, account_id, order_ref, credits, currency, amount_minor, lock_until, rate_cpu, rate_inr, fixed_price, status, created_at, updated_at, invoice_meta, game_ref, payer_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending_rail',?,?,?,?,?)",
    id, ctx.tenantId, acc.id, orderRef, credits, cur, amount, now + s.rate_lock_minutes * MIN, s.credits_per_usd, s.inr_paise_per_usd, fixed ? 1 : 0, now, now, invoiceMeta ? JSON.stringify(invoiceMeta) : null, gameRef, payerEmail,
  );
  await ctx.db.run('INSERT INTO rail_outbox (id, tenant_id, order_id, next_at, created_at) VALUES (?,?,?,?,?)', newId('rob'), ctx.tenantId, id, now, now);
  await processRail(ctx, ctx.rail, { orderId: id });
  return orderView(await ctx.db.first('SELECT * FROM purchase_order WHERE id = ?', id), s);
}

// MNP-06: an order that only timed out is stored as 'failed' although a late payment is still credited (railConfirm). The answer says so.
// A timed-out order has a rail order id (the payment side holds it); an order the rail refused has none, and gets no such flag.
export const lateFlag = (o) => (o.status === 'failed' && o.rail_order_id ? { late_payment_accepted: true } : {});

const orderView = (o, s) => ({
  ...lateFlag(o),
  order_id: o.id, order_ref: o.order_ref, status: o.status, credits: o.credits, currency: o.currency, amount_minor: o.amount_minor, fixed_price: !!o.fixed_price,
  pay_url: o.pay_url ?? null, rail_order_id: o.rail_order_id ?? null,
  ...rateFields(s),
  ...(o.payframe ? { payframe: JSON.parse(o.payframe) } : {}),
});

/** Sends waiting orders to the rail. A failure waits (back-off) and tries again; after too many tries it is a dead letter. */
export async function processRail(ctx, rail, { orderId = null, limit = 25 } = {}) {
  if (!rail || typeof rail.createOrder !== 'function') return { sent: 0, failed: 0, dead: 0 };
  const due = orderId
    ? await ctx.db.all("SELECT * FROM rail_outbox WHERE tenant_id = ? AND order_id = ? AND status = 'pending'", ctx.tenantId, orderId)
    : await ctx.db.all("SELECT * FROM rail_outbox WHERE tenant_id = ? AND status = 'pending' AND next_at <= ? ORDER BY created_at LIMIT ?", ctx.tenantId, ctx.now(), limit);
  let sent = 0, failed = 0, dead = 0;
  for (const j of due) {
    const o = await ctx.db.first('SELECT * FROM purchase_order WHERE id = ?', j.order_id);
    if (o.status !== 'pending_rail') {
      await ctx.db.run("UPDATE rail_outbox SET status = 'sent' WHERE id = ?", j.id);
      continue;
    }
    try {
      // The rail must treat order_id as its idempotency key: a retry must not make a second order.
      const who = o.payer_email ?? (await ctx.db.first('SELECT email_norm FROM account WHERE id = ?', o.account_id))?.email_norm ?? null; // the payer is fixed here, at order time
      const out = await withTimeout(rail.createOrder({ order_id: o.id, order_ref: o.order_ref, amount_minor: o.amount_minor, currency: o.currency, credits: o.credits, payer_email: who, game_ref: o.game_ref ?? null }), 4000);
      if (!out || typeof out.rail_order_id !== 'string') throw new Error('rail gave no order id');
      const frame = out.payframe && typeof out.payframe === 'object' ? JSON.stringify(out.payframe).slice(0, 4000) : null;
      await ctx.db.run("UPDATE purchase_order SET status = 'awaiting_payment', rail_order_id = ?, pay_url = ?, payframe = ?, updated_at = ? WHERE id = ?", out.rail_order_id, typeof out.pay_url === 'string' ? out.pay_url : null, frame, ctx.now(), o.id);
      await ctx.db.run("UPDATE rail_outbox SET status = 'sent', attempts = attempts + 1, last_error = NULL WHERE id = ?", j.id);
      sent++;
    } catch (e) {
      const attempts = j.attempts + 1;
      const msg = safeError(e);
      if (attempts >= MAX_ATTEMPTS || (e && e.permanent === true)) { // a permanent refusal (wrong key, pack not on the list, amount differs) will not change by asking again
        await ctx.db.run("UPDATE rail_outbox SET status = 'dead', attempts = ?, last_error = ? WHERE id = ?", attempts, msg, j.id);
        await ctx.db.run("UPDATE purchase_order SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending_rail'", ctx.now(), o.id);
        await emit(ctx, 'rail.dead_letter', { order_id: o.id, order_ref: o.order_ref, error: msg });
        dead++;
      } else {
        await ctx.db.run("UPDATE rail_outbox SET attempts = ?, next_at = ?, last_error = ? WHERE id = ?", attempts, ctx.now() + Math.min(2 ** attempts, 60) * MIN, msg, j.id);
        failed++;
      }
    }
  }
  return { sent, failed, dead };
}

/** Unpaid orders past their time are marked failed (a late payment is still credited, see railConfirm). */
export async function expireOrders(ctx) {
  const s = await getSettings(ctx);
  const r = await ctx.db.run("UPDATE purchase_order SET status = 'failed', updated_at = ? WHERE tenant_id = ? AND status = 'awaiting_payment' AND lock_until < ?", ctx.now(), ctx.tenantId, ctx.now());
  return { expired: r.changes };
}

export async function listDeadLetters(ctx) {
  return { dead_letters: await ctx.db.all("SELECT j.id, j.order_id, j.attempts, j.last_error, o.order_ref, o.credits, o.currency, o.amount_minor FROM rail_outbox j JOIN purchase_order o ON o.id = j.order_id WHERE j.tenant_id = ? AND j.status = 'dead' ORDER BY j.created_at", ctx.tenantId) };
}

export async function requeueDeadLetter(ctx, b) {
  const id = ref(b.id, 'id', 100);
  const j = await ctx.db.first("SELECT * FROM rail_outbox WHERE tenant_id = ? AND id = ? AND status = 'dead'", ctx.tenantId, id);
  if (!j) throw new ApiError(404, 'no_dead_letter', 'No such dead letter.');
  const s = await getSettings(ctx);
  await ctx.db.run("UPDATE rail_outbox SET status = 'pending', attempts = 0, next_at = ?, last_error = NULL WHERE id = ?", ctx.now(), id);
  // a fresh start: a new rate lock window and a new unpaid-order clock
  const ord = await ctx.db.first('SELECT credits, currency, fixed_price FROM purchase_order WHERE id = ?', j.order_id);
  if (ord && ord.currency === 'INR' && s.fx_state === 'stale' && !ord.fixed_price) throw new ApiError(503, 'rate_stale', 'The exchange rate is out of date. Try again shortly.');
  // re-quoted at today's rate: an order that waited out an outage is not paid at an old price
  if (ord && !ord.fixed_price) await ctx.db.run("UPDATE purchase_order SET amount_minor = ?, rate_cpu = ?, rate_inr = ? WHERE id = ? AND status = 'failed' AND rail_order_id IS NULL", priceMinor(s, ord.currency, ord.credits), s.credits_per_usd, s.inr_paise_per_usd, j.order_id);
  await ctx.db.run("UPDATE purchase_order SET status = 'pending_rail', created_at = ?, lock_until = ?, updated_at = ? WHERE id = ? AND status = 'failed' AND rail_order_id IS NULL", ctx.now(), ctx.now() + s.rate_lock_minutes * MIN, ctx.now(), j.order_id);
  await audit(ctx, 'rail.requeue', { id, order_id: j.order_id });
  return { id, status: 'pending' };
}

// ---------- the rail says: paid ----------
/**
 * IT Services confirms a payment for an order (purchase key). The amount and currency must match what we
 * asked for. Credits are added at the rate locked when the order was made, even if rates have moved since,
 * and even if the order had already timed out (the money is in; the person gets the credits).
 */
// Project MONEYPENNY, version 0.5.19, change CHG-MNP-20261229-DOUBLECHARGE, 29 Dec 2026 (owner: "Refund in full").
// A second payment for a game that is already paid is a double charge: it buys NO credits. The money is recorded as due
// back to the payer in full. Moneypenny moves no money: a person issues the refund in the Razorpay dashboard.
const refundDueAnswer = (o, minor, extra = {}) => ({ order_id: o.id, status: 'paid', credited: 0, refund_due_minor: minor, refund_currency: o.currency, refund_reason: 'double_charge', ...extra });

/** True when this order's money was recorded as a double charge (its payment id was taken without buying credits). */
export async function isDoubleCharge(ctx, o) {
  if (o.status !== 'paid' || !o.game_ref || !o.payment_ref) return false;
  const r = await ctx.db.first('SELECT kind FROM payment_ref WHERE tenant_id = ? AND ref = ?', ctx.tenantId, o.payment_ref);
  return r?.kind === 'order'; // a normal credit purchase claims its payment as 'purchase'
}

export async function railConfirm(ctx, b) {
  const payRef = payId(b.payment_ref);
  const o = b.order_id
    ? await ctx.db.first('SELECT * FROM purchase_order WHERE tenant_id = ? AND id = ?', ctx.tenantId, ref(b.order_id, 'order_id'))
    : await ctx.db.first('SELECT * FROM purchase_order WHERE tenant_id = ? AND order_ref = ?', ctx.tenantId, ref(b.order_ref, 'order_ref'));
  if (!o) throw new ApiError(404, 'no_order', 'No such order.');
  if (o.status === 'paid') {
    if (o.payment_ref === payRef) {
      if (await isDoubleCharge(ctx, o)) return refundDueAnswer(o, o.paid_minor, { already: true }); // asked again: same answer, nothing written
      const inv = await ctx.db.first("SELECT id, number FROM invoice WHERE tenant_id = ? AND payment_ref = ? AND kind = 'invoice'", ctx.tenantId, payRef);
      return { order_id: o.id, status: 'paid', credited: o.credits, already: true, ...(inv ? { invoice_id: inv.id, invoice_number: inv.number } : {}) };
    }
    throw new ApiError(409, 'order_already_paid', 'This order was already paid with another payment.');
  }
  const paid = int(b.paid_minor, 'paid_minor', { min: 1, max: 10000000000 });
  if (b.currency !== o.currency) throw new ApiError(422, 'payment_mismatch', 'The payment currency does not match the order.');
  if (paid < o.amount_minor) throw new ApiError(422, 'payment_mismatch', 'The payment is less than the order amount.');
  const acc = await ctx.db.first('SELECT email_norm FROM account WHERE id = ?', o.account_id);
  // An order made for a game is only credited against a payment the payment side noted, made by the person the order was made for.
  const mustPay = o.payer_email ?? acc.email_norm;
  if (o.game_ref) {
    const known = await findPayment(ctx, payRef);
    if (!known) throw new ApiError(402, 'payment_not_verified', 'That payment has not been confirmed by the payment side yet.');
    if (known.payer !== canonEmail(mustPay)) throw new ApiError(409, 'payer_mismatch', 'That payment was made by someone else.');
  }
  // The game this order was for is already paid (another order, a pay link and the organizer both paid, or credits paid it):
  // this money bought nothing. No credits, no invoice; the whole amount is due back. Both claims stop the same payment id
  // from ever buying credits, paying a cash part or earning a commission.
  if (o.game_ref && (await ctx.db.first('SELECT status FROM game_pay WHERE tenant_id = ? AND game_ref = ?', ctx.tenantId, o.game_ref))?.status === 'paid') {
    await claimPaymentRef(ctx, payRef, 'order');
    await claimPaymentRef(ctx, `sale:${payRef}`, 'sale');
    await ctx.db.run("UPDATE purchase_order SET status = 'paid', payment_ref = ?, paid_minor = ?, updated_at = ? WHERE id = ?", payRef, paid, ctx.now(), o.id);
    await ctx.db.run("UPDATE rail_outbox SET status = 'sent' WHERE order_id = ? AND status != 'sent'", o.id);
    await audit(ctx, 'rail.double_charge', { order_id: o.id, game_ref: o.game_ref, payment_ref: payRef, refund_due_minor: paid, currency: o.currency });
    await emit(ctx, 'refund.money_due', { account_id: o.account_id, order_id: o.id, payment_ref: payRef, amount_minor: paid, currency: o.currency, credits: 0, reason: 'double_charge' });
    return refundDueAnswer(o, paid);
  }
  // Inside the lock window the order's own rate and credits apply. Later, an INR payment is re-priced at today's rate
  // (the money is in, so it is never refused); it can never buy more credits than the money is worth at that rate.
  const s = await getSettings(ctx);
  const late = ctx.now() > o.lock_until; // fixed when the order was made; changing the setting later does not re-price open orders
  const repriced = late && o.currency === 'INR' && s.fx_state !== 'stale' && !o.fixed_price; // a fixed-price pack is never re-priced // with no usable rate the order's own terms apply
  const credits = repriced ? Math.max(1, creditsFromMinor(s, 'INR', paid)) : o.credits;
  // The invoice facts: what the product said when it made the order, overridden by anything IT Services adds now (paid_at = when Razorpay captured it).
  const invoice = mergeMeta(JSON.parse(o.invoice_meta || '{}'), cleanMeta(b));
  if (invoice.product && !productRow(invoice.product)) delete invoice.product; // never block a payment that is already in; the invoice waits for a product
  invoice.rzp_payment_id = b.payment_ref; // the id exactly as Razorpay wrote it (our own key is lower case)
  const out = await creditPurchase(ctx, { email: acc.email_norm, amount: credits, paid_minor: repriced ? paid : Math.min(paid, o.amount_minor), currency: o.currency, payment_ref: payRef, order_ref: o.order_ref, invoice }, { payer: mustPay, ...(repriced ? {} : { lock: { rateCpu: o.rate_cpu, rateInr: o.rate_inr }, fixedPrice: !!o.fixed_price }) }); // the order check above already proved paid >= the fixed price
  await ctx.db.run("UPDATE purchase_order SET status = 'paid', payment_ref = ?, paid_minor = ?, updated_at = ? WHERE id = ?", payRef, paid, ctx.now(), o.id);
  // More money than the order asked for: credits are given for the order only. The extra is flagged so the payment side can refund it.
  const overpaid = !repriced && paid > o.amount_minor ? paid - o.amount_minor : 0;
  if (overpaid) await emit(ctx, 'payment.overpaid', { order_id: o.id, payment_ref: payRef, overpaid_minor: overpaid, currency: o.currency });
  await ctx.db.run("UPDATE rail_outbox SET status = 'sent' WHERE order_id = ? AND status != 'sent'", o.id);
  // The credits are in (the money is safe). If this order was for a game, pay that game from them now, in the same step.
  const game = o.game_ref ? await settleForOrder(ctx, o) : null;
  return { order_id: o.id, status: 'paid', credited: out.credited, ...(out.invoice_number ? { invoice_id: out.invoice_id, invoice_number: out.invoice_number } : { invoice_pending: true }), ...(repriced ? { repriced: true } : {}), ...(overpaid ? { overpaid_minor: overpaid } : {}), ...(game ? { game } : {}) };
}

// ---------- health ----------
export async function railHealth(ctx) {
  try {
    // A deployed service (requireRate) never reports a stand-in rail as working, whatever it says about itself.
    if (ctx.requireRate && (!ctx.rail || ctx.rail.name === 'stub' || ctx.rail.name === 'not_configured')) return { name: ctx.rail?.name ?? 'none', ok: false };
    const r = ctx.rail && typeof ctx.rail.health === 'function' ? await ctx.rail.health() : { ok: !!ctx.rail };
    return { name: ctx.rail?.name ?? 'none', ok: r?.ok === true };
  } catch {
    return { name: ctx.rail?.name ?? 'none', ok: false };
  }
}

export async function fxHealth(ctx) {
  const s = await getSettings(ctx);
  return { state: s.fx_state, as_of: s.fx_as_of ? new Date(s.fx_as_of).toISOString() : null };
}

export { isUniqueError, creditsFromMinor, currentRate };
