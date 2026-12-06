// A stand-in for the LIVE IT Services 0.2.2 (https://itservices-rajat-agarwal.pages.dev), built from the rules in its code:
//   functions/api/pay/credit-order.js, credit-verify.js, ping.js, _mnp.js and _lib.js (authSite, MNP_HOST).
// It speaks HTTP (a fetch function), so the real itServicesRail is tested through its real requests. No live call, no Razorpay, no real money.
// Rules copied from the live code, on purpose, so a drift in Moneypenny's request shows up as a failing test:
//   - site must be the registered Moneypenny host AND the x-site-key must hash to the site's key_hash AND the site row must be active: else 401
//   - credits must be an integer 1..1e9, amount_minor an integer 100..5e8, currency INR or USD (else 400)
//   - the price list is held HERE (CREDIT_PACKS, default = Moneypenny's eight live INR packs): credits not listed -> 400; USD or a different amount -> 400
//   - payment_ref 1..60 of [A-Za-z0-9_-]; payer_email a real address; game_id 1..40 of [A-Za-z0-9_-]
//   - the same payment_ref again returns the same Razorpay order (repeat: true); with different figures -> 409
import { randomBytes } from 'node:crypto';
import { hmacHex, sha256Hex } from '../src/util.js';
import { keySecret } from '../src/auth.js';

export const MNP_HOST = 'moneypenny.corporatetambola.com';
export const DEFAULT_PACKS = { 3400: 239900, 5100: 349900, 6700: 469900, 8400: 589900, 10100: 709900, 16900: 1179900, 25300: 1769900, 42100: 2949900 };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z]{2,24}$/;
export const DEFAULT_PACKS_USD = { 3400: 3400, 5100: 5100, 6700: 6700, 8400: 8400, 10100: 10100, 16900: 16900, 25300: 25300, 42100: 42100 }; // IT Services 0.3.0 DEFAULT_PACKS_USD (cents)
const rid = () => randomBytes(9).toString('hex');

const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

export function fakeItServices({ packs = DEFAULT_PACKS, packsUsd = DEFAULT_PACKS_USD, razorpayReady = true } = {}) {
  const siteKey = randomBytes(24).toString('hex'); // random per run: no secret in code
  const razorpaySecret = randomBytes(16).toString('hex');
  const f = {
    siteKey, calls: [], down: false, packs, razorpayReady,
    sites: new Map(), // host -> { active, key_hash }
    orders: new Map(), // razorpay order id -> row
    byRef: new Map(), // payment_ref -> razorpay order id
    payments: new Map(), // razorpay payment id -> { order, captured }
  };
  f.ready = (async () => { f.sites.set(MNP_HOST, { active: true, key_hash: await sha256Hex(siteKey) }); })();

  async function authSite(headers, host) {
    const key = headers.get('x-site-key') ?? '';
    const row = f.sites.get(String(host));
    if (!key || !host || !row || !row.active || !row.key_hash) return null;
    return (await sha256Hex(key)) === row.key_hash ? host : null;
  }

  f.fetch = async (url, init = {}) => {
    await f.ready;
    const u = new URL(url);
    const headers = new Headers(init.headers ?? {});
    const text = typeof init.body === 'string' ? init.body : '';
    f.calls.push({ method: init.method ?? 'GET', path: u.pathname, headers: Object.fromEntries(headers), body: text ? JSON.parse(text) : null });
    if (f.down) throw new TypeError('fetch failed');
    if (u.pathname === '/api/pay/ping') return f.ping ? reply(f.ping.body, f.ping.status ?? 200) : reply({ ok: true, service: 'IT Services payments' }); // f.ping: a test can make the ping itself answer badly
    if (init.method !== 'POST') return new Response('Not found', { status: 404 });
    let b = null;
    try { b = JSON.parse(text); } catch { /* bad request below */ }
    if (!b || typeof b !== 'object') return reply({ error: 'bad request' }, 400);
    const host = await authSite(headers, b.site);
    if (!host || host !== MNP_HOST) return reply({ error: 'unknown site or wrong key' }, 401);

    if (u.pathname === '/api/pay/credit-order') {
      if (!f.razorpayReady) return reply({ error: 'payments are not configured' }, 503);
      const credits = Number(b.credits), amount = Number(b.amount_minor), cur = String(b.currency ?? '');
      if (!Number.isInteger(credits) || credits < 1 || credits > 1_000_000_000) return reply({ error: 'bad credits' }, 400);
      if (!Number.isInteger(amount) || amount < 100 || amount > 500_000_000) return reply({ error: 'bad amount' }, 400);
      if (cur !== 'INR' && cur !== 'USD') return reply({ error: 'bad currency' }, 400);
      const list = cur === 'USD' ? packsUsd : f.packs;
      if (!Object.prototype.hasOwnProperty.call(list, String(credits))) return reply({ error: 'unknown credit pack' }, 400);
      if (list[String(credits)] !== amount) return reply({ error: 'amount does not match the pack price' }, 400);
      const ref = String(b.payment_ref ?? '');
      if (!/^[A-Za-z0-9_-]{1,60}$/.test(ref)) return reply({ error: 'bad payment_ref' }, 400);
      const payer = String(b.payer_email ?? '').trim().toLowerCase();
      if (!EMAIL.test(payer)) return reply({ error: 'bad payer e-mail' }, 400);
      if (b.game_id !== undefined && b.game_id !== null && b.game_id !== '' && !/^[A-Za-z0-9_-]{1,40}$/.test(String(b.game_id))) return reply({ error: 'bad game id' }, 400);
      const plan = `credits_${credits}`;
      const prior = f.orders.get(f.byRef.get(ref));
      if (prior) {
        if (prior.amount_minor !== amount || prior.currency !== cur || prior.plan !== plan || prior.payer_email !== payer) return reply({ error: 'this payment_ref was used for a different order' }, 409);
        return reply({ ok: true, keyId: 'rzp_test_fake', orderId: prior.id, amount_minor: prior.amount_minor, currency: prior.currency, repeat: true });
      }
      const id = `order_${rid()}`;
      f.orders.set(id, { id, site_payment_ref: ref, payer_email: payer, amount_minor: amount, currency: cur, plan, game_id: b.game_id ? String(b.game_id) : null });
      f.byRef.set(ref, id);
      return reply({ ok: true, keyId: 'rzp_test_fake', orderId: id, amount_minor: amount, currency: cur });
    }

    if (u.pathname === '/api/pay/credit-verify') {
      const oid = String(b.razorpay_order_id ?? ''), pid = String(b.razorpay_payment_id ?? ''), sig = String(b.razorpay_signature ?? '');
      if (!/^order_\w+$/.test(oid) || !/^pay_\w+$/.test(pid)) return reply({ error: 'bad ids' }, 400);
      if ((await hmacHex(razorpaySecret, `${oid}|${pid}`)) !== sig) return reply({ error: 'bad signature' }, 400);
      const order = f.orders.get(oid);
      if (!order) return reply({ error: 'unknown order for this site' }, 404);
      const p = f.payments.get(pid);
      if (!p || p.order.id !== oid) return reply({ error: 'payment does not match the order' }, 409);
      return reply({ ok: true, paid: true, status: 'captured', razorpay_order_id: oid, razorpay_payment_id: pid, amount_minor: order.amount_minor, currency: order.currency, payment_ref: order.site_payment_ref, order_payer_email: order.payer_email, game_id: order.game_id, txn_id: `MNP-${order.site_payment_ref}` });
    }
    return new Response('Not found', { status: 404 });
  };

  /** The customer pays in the payment window. Returns what the window hands back to the console, with a correct Razorpay signature. */
  f.customerPays = async (railOrderId) => {
    const order = f.orders.get(railOrderId);
    const pid = `pay_${rid()}`;
    f.payments.set(pid, { order, captured: true });
    return { razorpay_order_id: railOrderId, razorpay_payment_id: pid, razorpay_signature: await hmacHex(razorpaySecret, `${railOrderId}|${pid}`) };
  };

  /**
   * IT Services calls Moneypenny back after a capture (functions/_mnp.js signedPost): POST /v1/game_pay/payment_confirmed, signed with the PURCHASE key,
   * idempotency key pay:<path>:<razorpay payment id>. `keys` = { key_id } of the purchase key; `master` lets this test derive the secret IT Services would hold.
   */
  f.push = async (app, keys, paymentId, { idem, extra = {}, mutate = {}, now = Date.now() } = {}) => {
    const p = f.payments.get(paymentId);
    const PATH = '/v1/game_pay/payment_confirmed';
    const body = JSON.stringify({ order_id: p.order.site_payment_ref, payment_ref: paymentId, paid_minor: p.order.amount_minor, currency: p.order.currency, payer_email: p.order.payer_email, ...extra, ...mutate });
    const nonce = `n-${rid()}`;
    const key = idem ?? `pay:${PATH}:${paymentId}`;
    const sig = await hmacHex(await keySecret(app.master, keys.key_id), [String(now), nonce, 'POST', PATH, await sha256Hex(body), key].join('\n'));
    const res = await app.fetch(new Request(`http://t.local${PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mnp-key': keys.key_id, 'x-mnp-timestamp': String(now), 'x-mnp-nonce': nonce, 'x-mnp-signature': sig, 'idempotency-key': key }, body }));
    return { status: res.status, body: await res.json() };
  };
  return f;
}
