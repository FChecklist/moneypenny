// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261223-WO16 | Date: 2026-12-23 | Purpose: IT Services rail adapter; a 409 "in_progress" is a wait, not a refusal (AUD-XCH-01).
import { unconfiguredRail } from './rail.js';

// The rail adapter for IT SERVICES BY RAJAT AGARWAL (central payment service). Only Moneypenny calls it.
//   createOrder -> POST {base}/api/pay/credit-order   opens the Razorpay order and returns what the payment window needs
//   verify      -> POST {base}/api/pay/credit-verify  asks IT Services to check the payment with Razorpay and say who/what/how much
//   health      -> GET  {base}/api/pay/ping           then a no-effect key probe (see below)
// The site key is a secret held by Moneypenny alone (a Worker secret). Nothing here runs unless the settings are present.
// `fetchImpl` is injectable so tests use a stand-in; no live call is made by any test.
//
// The contract with IT Services (functions/api/pay/credit-order.js, credit-verify.js, _mnp.js). It sells packs in INR and, from 0.3.0, in US$:
//   request   header x-site-key: <site key>; body { site, payment_ref (our order id), mp_order_ref, credits, amount_minor, currency: "INR" or "USD", payer_email, game_id? }
//   IT Services answers 401 for an unknown site or wrong key, 400 for credits not on its own price list or an amount that is not that pack's price in that currency,
//   409 for a payment_ref reused for a different order, 503 when Razorpay is not configured there. It never trusts our amount: it holds its own list.
//   409 with the body exactly {"error":"in_progress"} (IT Services 0.3.3, credit-order.js) means another call is still opening the order for the
//   same payment_ref. That is a wait, not a refusal: the order is tried again later and IT Services then returns the order it recorded (AUD-XCH-01).
//   After a capture it calls us back (signed with the purchase key) at POST /v1/game_pay/payment_confirmed with { order_id, payment_ref, paid_minor, currency, payer_email }.
import { PAYEE } from './payee.js';

const HEALTH_TTL_MS = 30_000; // /health is open to anyone: it must not become a way to hammer IT Services
const HEALTH_TIMEOUT_MS = 3_000;
const PERMANENT = new Set([400, 401, 403, 404, 409, 422]); // asking again will not change the answer; a person fixes the cause (the order goes to the dead letters at once)
// IT Services' answer while another call holds the claim on the same payment_ref (its credit-order.js: 409 {"error":"in_progress"}). Matched exactly.
export const inProgress = (status, data) => status === 409 && data?.error === 'in_progress';

export function itServicesRail({ baseUrl, site, siteKey, fetchImpl = fetch, name = PAYEE.name, now = Date.now }) {
  if (!baseUrl || !site || !siteKey) throw new Error('itServicesRail needs baseUrl, site and siteKey');
  const base = baseUrl.replace(/\/$/, '');
  const fail = (status, data) => {
    const e = new Error(String(data?.error ?? `status ${status}`).slice(0, 80));
    e.code = `its_${status}`;
    // a permanent answer sends the order to the dead letters at once (src/gate.js processRail). The one 409 that is NOT permanent is
    // "in_progress": the same order is being opened by another call, so asking again later gets it. Any other 409 (a payment_ref used
    // for a different order) stays permanent.
    e.permanent = PERMANENT.has(status) && !inProgress(status, data);
    return e;
  };
  const call = async (path, body) => {
    const r = await fetchImpl(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-site-key': siteKey }, body: JSON.stringify({ site, ...body }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(r.status, data);
    return data;
  };
  let seen = null; // { at, ok } the last health answer
  const probe = async () => {
    const t = (p, init) => fetchImpl(`${base}${p}`, { ...init, signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    // 1. reachable: the service's own ping
    const ping = await t('/api/pay/ping');
    const pj = await ping.json().catch(() => null);
    if (!ping.ok || pj?.ok !== true) return false;
    // 2. the key is accepted: an order with 0 credits is refused with 400 "bad credits" AFTER the key check (a wrong key or unregistered site is 401, an unconfigured Razorpay is 503). Nothing is created.
    const key = await t('/api/pay/credit-order', { method: 'POST', headers: { 'content-type': 'application/json', 'x-site-key': siteKey }, body: JSON.stringify({ site, credits: 0 }) });
    return key.status === 400;
  };
  return {
    name: 'it_services',
    // must be safe to call twice with the same order_id: IT Services returns the same Razorpay order for the same payment_ref
    async createOrder(o) {
      // IT Services 0.3.0 sells packs in INR and US$ (cents, no GST); the amount/currency it echoes is checked below
      const d = await call('/api/pay/credit-order', { payment_ref: o.order_id, mp_order_ref: o.order_ref, credits: o.credits, amount_minor: o.amount_minor, currency: o.currency, payer_email: o.payer_email, game_id: o.game_ref ?? undefined });
      if (typeof d.orderId !== 'string' || typeof d.keyId !== 'string') throw new Error('its_bad_answer');
      // what IT Services opened must be what we asked for: a different amount or currency is never shown to a payer
      if (d.amount_minor !== o.amount_minor || d.currency !== o.currency) {
        const e = new Error('its_amount_mismatch');
        e.code = 'its_amount_mismatch';
        e.permanent = true;
        throw e;
      }
      return { rail_order_id: d.orderId, pay_url: null, payframe: { key: d.keyId, order_id: d.orderId, amount: d.amount_minor, currency: d.currency, name, description: 'Game payment', prefill: { email: o.payer_email ?? undefined } } };
    },
    async verify(v) {
      const d = await call('/api/pay/credit-verify', { razorpay_order_id: v.razorpay_order_id, razorpay_payment_id: v.razorpay_payment_id, razorpay_signature: v.razorpay_signature });
      // order_payer_email is the e-mail fixed when the order was made, never the one typed into the card window
      return { paid: d.paid === true, rail_order_id: d.razorpay_order_id, payment_ref: d.razorpay_payment_id, amount_minor: d.amount_minor, currency: d.currency, payer_email: d.order_payer_email, mp_order_id: d.payment_ref, ...(Number.isInteger(d.paid_at) ? { paid_at: d.paid_at } : {}) };
    },
    /** True only when IT Services answers its ping AND accepts our site key. Never throws. Cached for 30 s so an open /health cannot hammer it. */
    async health() {
      if (seen && now() - seen.at < HEALTH_TTL_MS) return { ok: seen.ok };
      let ok = false;
      try {
        ok = await probe();
      } catch {
        ok = false;
      }
      seen = { at: now(), ok };
      return { ok };
    },
    async instruct() {
      throw new Error('rail_cannot_instruct'); // payouts are not part of this rail
    },
  };
}

/** The rail for a Worker: the real IT Services rail only when ITS_BASE_URL, ITS_SITE and ITS_SITE_KEY are all set. Otherwise the stub that refuses (health false). */
export function railFromEnv(env, { fetchImpl } = {}) {
  return env?.ITS_BASE_URL && env?.ITS_SITE && env?.ITS_SITE_KEY ? itServicesRail({ baseUrl: env.ITS_BASE_URL, site: env.ITS_SITE, siteKey: env.ITS_SITE_KEY, ...(fetchImpl ? { fetchImpl } : {}) }) : unconfiguredRail;
}
