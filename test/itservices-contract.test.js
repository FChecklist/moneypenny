// The paid path against the LIVE IT Services contract: Moneypenny's real rail (src/itservices-rail.js) talks HTTP to a stand-in built from the live code's rules
// (test/fake-itservices.js). Console -> Moneypenny -> IT Services -> (customer pays) -> console confirm OR IT Services call-back -> credits, invoice, game paid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, MIN, T0 } from './helpers.js';
import { refreshRates, utcDayStart } from '../src/fx.js';
import { verifyBalances } from '../src/ledger.js';
import { itServicesRail, railFromEnv } from '../src/itservices-rail.js';
import { unconfiguredRail, stubRail } from '../src/rail.js';
import { fakeItServices, MNP_HOST, DEFAULT_PACKS } from './fake-itservices.js';

const DAY0 = utcDayStart(T0);
const src = (r) => ({ name: 't', async fetch() { return { rates: { INR: r } }; } });
const ORG = 'org@example.com';
const BASE = 'https://its.example.test';

async function world({ packs, packsUsd, site = MNP_HOST, siteKey, razorpayReady, inrPacks = { 3400: 239900, 5100: 349900 } } = {}) {
  const its = fakeItServices({ ...(packs ? { packs } : {}), ...(packsUsd ? { packsUsd } : {}), ...(razorpayReady === undefined ? {} : { razorpayReady }) });
  await its.ready;
  const s = await setup();
  s.app.rail = itServicesRail({ baseUrl: BASE, site, siteKey: siteKey ?? its.siteKey, fetchImpl: its.fetch, now: () => s.clock.t });
  await s.admin.put('/v1/admin/settings', { inr_packs: inrPacks });
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'game_standard', credits: 3400 });
  await refreshRates(s.db, src(88), DAY0);
  s.clock.t = DAY0 + 3 * MIN;
  return { s, its, keys: s.demo.purchase };
}
const start = (s, o = {}) => s.api.post('/v1/game_pay/start', { order_ref: 'G1', email: ORG, product: 'tambola', item: 'game_standard', ...o });
const n = async (s, sql) => (await s.db.first(sql)).n;
const invoices = (s) => n(s, "SELECT COUNT(*) n FROM invoice WHERE kind = 'invoice'");
const lots = (s) => n(s, "SELECT COUNT(*) n FROM lot WHERE source = 'purchase'");

// ---------- the request Moneypenny sends ----------
test('IC1: the order request matches the live credit-order contract: site key header, site, credits, amount, INR, our order id, payer, game id', async () => {
  const { s, its } = await world();
  const r = await start(s);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const call = its.calls.find((c) => c.path === '/api/pay/credit-order');
  assert.ok(call, 'IT Services was asked for an order');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['x-site-key'], its.siteKey);
  assert.equal(call.headers['content-type'], 'application/json');
  const b = call.body;
  assert.equal(b.site, MNP_HOST);
  assert.equal(b.credits, 3400);
  assert.equal(b.amount_minor, 239900); // the listed pack price, exactly
  assert.equal(b.currency, 'INR');
  assert.equal(b.payer_email, ORG);
  assert.equal(b.game_id, 'G1');
  assert.match(b.payment_ref, /^[A-Za-z0-9_-]{1,60}$/); // our order id: IT Services keeps it as site_payment_ref and hands it back as order_id
  assert.equal(b.payment_ref, r.body.order.order_id);
  assert.equal(b.mp_order_ref, 'gp:G1:1');
  // what the console gets for the payment window: from IT Services' answer, same amount
  assert.equal(r.body.order.status, 'awaiting_payment');
  assert.equal(r.body.order.payframe.amount, 239900);
  assert.equal(r.body.order.payframe.currency, 'INR');
  assert.equal(r.body.order.payframe.order_id, [...its.orders.keys()][0]);
});

test('IC2: the live default price list is what Moneypenny packs must equal: every default pack is orderable', async () => {
  const { s, its } = await world({ inrPacks: DEFAULT_PACKS });
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'game_big', credits: 42100 });
  const r = await start(s, { order_ref: 'G2', item: 'game_big' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(its.calls.find((c) => c.path === '/api/pay/credit-order').body.amount_minor, 2949900);
});

// ---------- refusals by IT Services ----------
test('IC3: a wrong site key is refused (401) and the order fails at once, no retry loop, no payment window', async () => {
  const { s, its } = await world({ siteKey: 'not-the-key' });
  const r = await start(s);
  assert.equal(r.body.order.status, 'failed');
  assert.equal(r.body.order.payframe, undefined);
  assert.equal(its.calls.filter((c) => c.path === '/api/pay/credit-order').length, 1); // one try: a permanent refusal is not retried
  const dead = (await s.admin.get('/v1/admin/dead_letters')).body.dead_letters;
  assert.equal(dead.length, 1);
  assert.equal(dead[0].last_error, 'its_401');
  assert.equal(its.orders.size, 0);
});

test('IC4: a site that is not registered on IT Services (or registered but not active) is refused', async () => {
  const a = await world({ site: 'other.example.com' });
  assert.equal((await start(a.s)).body.order.status, 'failed');
  const b = await world();
  b.its.sites.get(MNP_HOST).active = false; // the row exists but is not switched on
  assert.equal((await start(b.s)).body.order.status, 'failed');
  assert.equal(b.its.orders.size, 0);
});

test('IC5: a pack that is not on the IT Services price list is refused (400); a pack at another price is refused (400)', async () => {
  const a = await world({ packs: { 5100: 349900 } }); // 3400 is not listed over there
  const r = await start(a.s);
  assert.equal(r.body.order.status, 'failed');
  assert.equal((await a.s.admin.get('/v1/admin/dead_letters')).body.dead_letters[0].last_error, 'its_400');
  assert.equal(a.its.orders.size, 0);
  const b = await world({ packs: { 3400: 100 } }); // listed, but at another price than Moneypenny's inr_packs
  assert.equal((await start(b.s)).body.order.status, 'failed');
  assert.equal(b.its.orders.size, 0);
});

test('IC6: a US$ pack order goes to IT Services in cents with currency USD and is accepted; a wrong amount still fails', async () => {
  const { s, its } = await world();
  const r = await start(s, { currency: 'USD', order_ref: 'U1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.order.status, 'awaiting_payment', JSON.stringify(r.body));
  const call = its.calls.find((c) => c.path === '/api/pay/credit-order');
  assert.equal(call.body.currency, 'USD');
  assert.equal(call.body.credits, 3400);
  assert.equal(call.body.amount_minor, 3400); // US$34.00 in cents, no GST
  assert.equal(r.body.order.payframe.currency, 'USD');
  assert.equal(r.body.order.payframe.amount, 3400);
  const bad = await world({ packsUsd: { 3400: 3500 } }); // IT Services lists another US$ price: refused, never shown to a payer
  assert.equal((await start(bad.s, { currency: 'USD' })).body.order.status, 'failed');
});

test('IC6b: if IT Services echoes another amount or currency than asked, the order fails and is never shown to a payer', async () => {
  for (const mut of [{ amount_minor: 3500 }, { currency: 'INR' }]) {
    const { s, its } = await world();
    const real = its.fetch;
    s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: its.siteKey, now: () => s.clock.t, fetchImpl: async (u, i) => {
      const r = await real(u, i);
      if (!String(u).endsWith('/credit-order')) return r;
      return new Response(JSON.stringify({ ...(await r.json()), ...mut }), { status: 200, headers: { 'content-type': 'application/json' } });
    } });
    const r = await start(s, { currency: 'USD', order_ref: 'M1' });
    assert.equal(r.body.order.status, 'failed', JSON.stringify(mut));
    assert.equal(r.body.order.payframe, undefined);
  }
});

test('IC7: IT Services down or not configured over there: the order waits and is retried (not lost); a later run completes it', async () => {
  const { s, its } = await world();
  its.down = true;
  const r = await start(s);
  assert.equal(r.body.order.status, 'pending_rail');
  its.down = false;
  s.clock.t += 5 * MIN;
  await s.admin.post('/v1/admin/rail/process', {});
  const st = (await s.read.get('/v1/game_pay/status?order_ref=G1')).body;
  assert.equal(st.order.status, 'awaiting_payment');
  assert.equal(its.orders.size, 1);
});

test('IC8: IT Services answering with another amount than asked is never shown to a payer', async () => {
  const { s, its } = await world();
  const real = its.fetch;
  s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: its.siteKey, now: () => s.clock.t, fetchImpl: async (u, i) => { const res = await real(u, i); if (!String(u).endsWith('credit-order')) return res; const d = await res.json(); return new Response(JSON.stringify({ ...d, amount_minor: d.amount_minor - 1 }), { status: 200 }); } });
  const r = await start(s);
  assert.equal(r.body.order.status, 'failed');
  assert.equal(r.body.order.payframe, undefined);
});

// ---------- AUD-XCH-01: IT Services "in_progress" (409) is a wait, not a refusal ----------
// IT Services 0.3.3 (its credit-order.js, the claim loop) answers 409 {"error":"in_progress"} while another call is still opening the order
// for the same payment_ref. Moneypenny must not treat that as a permanent refusal (dead letter, order failed): it tries again later and
// gets the order IT Services recorded. Every other 409 (a payment_ref used for a different order) stays permanent.
const inProgressOnce = (its, times = 1) => {
  let left = times;
  return async (u, i) => {
    if (String(u).endsWith('/api/pay/credit-order') && left > 0) { left--; return new Response(JSON.stringify({ error: 'in_progress' }), { status: 409, headers: { 'content-type': 'application/json' } }); }
    return its.fetch(u, i);
  };
};

test('IC8b (AUD-XCH-01): the rail marks 409 "in_progress" as not permanent; 409 for a different order, 400 and 401 stay permanent', async () => {
  const answer = (status, body) => itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: 'k', fetchImpl: async () => new Response(JSON.stringify(body), { status }) });
  const order = { order_id: 'ord_1', order_ref: 'gp:G1:1', amount_minor: 239900, currency: 'INR', credits: 3400, payer_email: ORG };
  const errOf = async (status, body) => { try { await answer(status, body).createOrder(order); } catch (e) { return e; } assert.fail('createOrder should have been refused'); };
  const wait = await errOf(409, { error: 'in_progress' });
  assert.equal(wait.code, 'its_409');
  assert.equal(wait.permanent, false, '409 in_progress must be retried, not dead-lettered');
  assert.equal((await errOf(409, { error: 'this payment_ref was used for a different order' })).permanent, true);
  assert.equal((await errOf(409, {})).permanent, true); // a 409 without the exact word stays permanent
  assert.equal((await errOf(400, { error: 'unknown credit pack' })).permanent, true);
  assert.equal((await errOf(401, { error: 'unknown site or wrong key' })).permanent, true);
  assert.equal((await errOf(503, { error: 'paused' })).permanent, false); // the 0.3.3 kill switch answer is also a wait
});

test('IC8c (AUD-XCH-01): an order answered 409 "in_progress" waits (no dead letter, not failed); the next run gets the order', async () => {
  const { s, its } = await world();
  s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: its.siteKey, now: () => s.clock.t, fetchImpl: inProgressOnce(its) });
  const r = await start(s);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.order.status, 'pending_rail', 'the order waits for the other call');
  assert.equal((await s.admin.get('/v1/admin/dead_letters')).body.dead_letters.length, 0);
  s.clock.t += 5 * MIN;
  await s.admin.post('/v1/admin/rail/process', {});
  const st = (await s.read.get('/v1/game_pay/status?order_ref=G1')).body;
  assert.equal(st.order.status, 'awaiting_payment');
  assert.equal(its.orders.size, 1); // one Razorpay order, never two
});

// ---------- confirm: the console path and the IT Services call-back ----------
test('IC9: console confirm -> credit-verify (contract) -> credits, ONE invoice, game paid; the call-back after it adds nothing', async () => {
  const { s, its, keys } = await world();
  const r = await start(s);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  const c = await s.api.post('/v1/game_pay/confirm', { order_ref: 'G1', order_id: r.body.order.order_id, ...paid });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.paid, true);
  const v = its.calls.find((x) => x.path === '/api/pay/credit-verify');
  assert.equal(v.headers['x-site-key'], its.siteKey);
  assert.equal(v.body.site, MNP_HOST);
  assert.equal(v.body.razorpay_payment_id, paid.razorpay_payment_id);
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
  assert.deepEqual(await verifyBalances(s.ctx()), []);
  // IT Services' own call-back arrives for the same payment: nothing more is credited or invoiced
  const p = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
});

test('IC10: IT Services call-back alone (closed tab): signed with the purchase key, credits + invoice + game paid, invoice dated by paid_at when sent', async () => {
  const { s, its, keys } = await world();
  const r = await start(s);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  const capturedAt = s.clock.t - 90 * 1000;
  const p = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t, extra: { paid_at: capturedAt } });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(p.body.data?.paid ?? p.body.paid, true);
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
  const inv = await s.db.first("SELECT snapshot, product FROM invoice WHERE kind = 'invoice'");
  assert.equal(inv.product, 'housie'); // the game's product reached the invoice: it is issued now, not left pending
  assert.equal(JSON.parse(inv.snapshot).payment.paid_at, capturedAt);
  assert.equal(await n(s, 'SELECT COUNT(*) n FROM invoice_pending'), 0);
});

test('IC11: the call-back sent twice (retry, same key), and again under another key: ONE credit, ONE invoice, one game.paid', async () => {
  const { s, its, keys } = await world();
  const r = await start(s);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  const a = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t });
  const b = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t });
  const c = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t, idem: `pay:/v1/game_pay/payment_confirmed:${paid.razorpay_payment_id}` });
  assert.deepEqual([a.status, b.status, c.status], [200, 200, 200]);
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
  assert.equal(await n(s, "SELECT COUNT(*) n FROM outbox WHERE type = 'game.paid'"), 1);
  assert.deepEqual(await verifyBalances(s.ctx()), []);
});

test('IC12: a call-back with less money than the order is refused (payment_mismatch): no credit, no invoice, game still open', async () => {
  const { s, its, keys } = await world();
  const r = await start(s);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  const p = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t, mutate: { paid_minor: 239899 } });
  assert.equal(p.status, 422);
  assert.equal(p.body.error.code, 'payment_mismatch');
  assert.equal(await lots(s), 0);
  assert.equal(await invoices(s), 0);
  assert.equal((await s.read.get('/v1/game_pay/status?order_ref=G1')).body.paid, false);
});

test('IC13: a call-back in another currency, or naming another payer, is refused', async () => {
  const { s, its, keys } = await world();
  const r = await start(s);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  assert.equal((await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t, mutate: { currency: 'USD' } })).status, 422);
  assert.equal((await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t, mutate: { payer_email: 'someone@else.example' } })).status, 409);
  assert.equal(await lots(s), 0);
  assert.equal(await invoices(s), 0);
});

test('IC14: a call-back signed with the wrong key, or not signed for this path, is refused', async () => {
  const { s, its, keys } = await world();
  const r = await start(s);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  const other = await its.push(s.app, { key_id: s.demo.api.key_id }, paid.razorpay_payment_id, { now: s.clock.t }); // a spend key, not the purchase key
  assert.ok([401, 403].includes(other.status), String(other.status));
  assert.equal(await lots(s), 0);
  const stale = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t - 20 * MIN }); // clock skew: refused, IT Services keeps the row and tries later
  assert.ok([401, 403].includes(stale.status), String(stale.status));
  assert.equal(await lots(s), 0);
});

test('IC15: an ordinary (not game) credit order paid through the IT Services call-back: one credit, one invoice', async () => {
  const { s, its, keys } = await world();
  const o = await s.api.post('/v1/buy_credits', { email: ORG, credits: 3400, currency: 'INR', order_ref: 'plain1', product: 'tambola' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(o.body.status, 'awaiting_payment');
  const paid = await its.customerPays([...its.orders.keys()][0]);
  const p = await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t, idem: 'pay:/v1/game_pay/payment_confirmed:' + paid.razorpay_payment_id });
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
});

// ---------- /health ----------
const health = async (s) => (await s.app.fetch(new Request('http://t.local/health'))).json();

test('IC16: /health rail.ok is false with no rail configured (the stub that refuses), true only when IT Services answers and accepts the key', async () => {
  const s = await setup({ requireRate: true });
  s.app.rail = unconfiguredRail;
  assert.equal((await health(s)).rail.ok, false);
  const its = fakeItServices();
  s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: its.siteKey, fetchImpl: its.fetch, now: () => s.clock.t });
  assert.equal((await health(s)).rail.ok, true);
  assert.equal(its.calls.filter((c) => c.path === '/api/pay/credit-order' && c.body.credits === 0).length, 1); // the probe: no order is made
  assert.equal(its.orders.size, 0);
});

test('IC17: /health rail.ok is false when IT Services is unreachable, when the key is wrong, when the site is inactive, and when Razorpay is off over there', async () => {
  const mk = async (tweak, siteKey) => {
    const s = await setup();
    const its = fakeItServices();
    await its.ready;
    tweak?.(its);
    s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: siteKey ?? its.siteKey, fetchImpl: its.fetch, now: () => s.clock.t });
    return health(s);
  };
  assert.equal((await mk((i) => { i.down = true; })).rail.ok, false);
  assert.equal((await mk(null, 'wrong-key')).rail.ok, false);
  assert.equal((await mk((i) => { i.sites.get(MNP_HOST).active = false; })).rail.ok, false);
  assert.equal((await mk((i) => { i.razorpayReady = false; })).rail.ok, false);
});

test('IC18: /health on an open URL cannot hammer IT Services: the answer is remembered for 30 seconds', async () => {
  const s = await setup();
  const its = fakeItServices();
  s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: its.siteKey, fetchImpl: its.fetch, now: () => s.clock.t });
  for (let i = 0; i < 5; i++) await health(s);
  assert.equal(its.calls.filter((c) => c.path === '/api/pay/ping').length, 1);
  s.clock.t += 31_000;
  await health(s);
  assert.equal(its.calls.filter((c) => c.path === '/api/pay/ping').length, 2);
});

test('IC19: a deployed service (requireRate) never reports the stand-in rail as working', async () => {
  const s = await setup({ requireRate: true });
  s.app.rail = stubRail;
  assert.equal((await health(s)).rail.ok, false);
  assert.equal((await health(s)).ok, false);
});

test('IC20: the Worker rail comes from three settings: all three set = IT Services, anything less = the rail that refuses', () => {
  const full = { ITS_BASE_URL: BASE, ITS_SITE: MNP_HOST, ITS_SITE_KEY: 'k'.repeat(30) };
  assert.equal(railFromEnv(full).name, 'it_services');
  for (const drop of Object.keys(full)) assert.equal(railFromEnv({ ...full, [drop]: '' }).name, 'not_configured', drop);
  assert.equal(railFromEnv({}).name, 'not_configured');
  assert.equal(railFromEnv(undefined).name, 'not_configured');
});

// ---------- the owner's signed-call tool ----------
test('IC21: scripts/call.js signs a request that the service accepts (admin settings round trip)', async () => {
  const { signedCall } = await import('../scripts/call.js');
  const { keySecret } = await import('../src/auth.js');
  const s = await setup();
  const k = s.demo.admin;
  const fetchImpl = (url, init) => s.app.fetch(new Request(url, init));
  const common = { base: 'http://t.local', keyId: k.key_id, secret: await keySecret(s.app.master, k.key_id), fetchImpl, now: s.clock.t };
  const put = await signedCall({ ...common, method: 'PUT', path: '/v1/admin/settings', body: { inr_packs: { 3400: 239900 } } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const bad = await signedCall({ ...common, secret: 'wrong'.repeat(8), method: 'GET', path: '/v1/admin/settings' });
  assert.equal(bad.status, 401);
});

// ---------- the owner's Rs 1 live test, rehearsed (docs/GO-LIVE-PAID-PATH.md section 7) ----------
test('IC22: the ₹1 test recipe works end to end: the owner-set test pack 100 credits = ₹1 on both sides, a game of 100 credits, paid by the IT Services call-back', async () => {
  const { s, its, keys } = await world({ packs: { 100: 100 } });
  // the recipe's step 2, as written in docs/GO-LIVE-PAID-PATH.md section 7 (the real list stays as it is)
  assert.equal((await s.admin.put('/v1/admin/settings', { inr_test_pack: { 100: 100 } })).status, 200);
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'rs1_test', credits: 100 });
  const r = await start(s, { order_ref: 'TESTRS1', item: 'rs1_test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.order.amount_minor, 100);
  assert.equal(its.calls.find((c) => c.path === '/api/pay/credit-order').body.amount_minor, 100);
  const paid = await its.customerPays(r.body.order.payframe.order_id);
  assert.equal((await its.push(s.app, keys, paid.razorpay_payment_id, { now: s.clock.t })).status, 200);
  assert.equal((await s.read.get('/v1/game_pay/status?order_ref=TESTRS1')).body.paid, true);
  assert.equal(await invoices(s), 1);
  // the real list is untouched and still refuses a pack that cheap (100 credits for 100 paise is 1 paise a credit)
  assert.equal((await s.admin.put('/v1/admin/settings', { inr_packs: { 100: 100 } })).status, 400);
});

test('IC24: the ₹1 test pack is refused by default and only counts when the owner sets it: one pack, exactly 100 paise, a real pack wins, null switches it off', async () => {
  const { s, its } = await world({ packs: { 100: 100 } });
  await s.admin.put('/v1/admin/catalogue', { product: 'tambola', item: 'rs1_test', credits: 100 });
  // by default there is no test pack: a 100-credit game has no ₹1 price
  const before = await start(s, { order_ref: 'NOPACK', item: 'rs1_test' });
  assert.notEqual(before.body.order?.amount_minor, 100, JSON.stringify(before.body));
  // what it accepts
  for (const bad of [{ 100: 99 }, { 100: 101 }, { 100: 100, 200: 100 }, {}, [], 100, { 0: 100 }, { 10000: 100 }, { '-5': 100 }, { 100: '100' }, { 100: 1.5 }]) {
    assert.equal((await s.admin.put('/v1/admin/settings', { inr_test_pack: bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await s.admin.put('/v1/admin/settings', { inr_test_pack: { 100: 100 } })).status, 200);
  const on = await start(s, { order_ref: 'TESTRS1', item: 'rs1_test' });
  assert.equal(on.body.order.amount_minor, 100, JSON.stringify(on.body));
  // what a payee reads on the pay link: the rupee sign
  const lk = await s.api.post('/v1/game_pay/link', { order_ref: 'LK1', email: ORG, product: 'tambola', item: 'rs1_test' });
  assert.equal((await s.api.get('/v1/game_pay/link?token=' + lk.body.token)).body.amount_text, '₹1', JSON.stringify(lk.body));
  // a real pack of the same size always wins over the test pack
  await s.admin.put('/v1/admin/settings', { inr_packs: { 100: 7000, 3400: 239900 } });
  const real = await start(s, { order_ref: 'REAL1', item: 'rs1_test' });
  assert.equal(real.body.order.amount_minor, 7000, JSON.stringify(real.body));
  // off again
  await s.admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900, 5100: 349900 } });
  assert.equal((await s.admin.put('/v1/admin/settings', { inr_test_pack: null })).status, 200);
  assert.notEqual((await start(s, { order_ref: 'OFF1', item: 'rs1_test' })).body.order?.amount_minor, 100);
});

// ---------- the other callback route: /v1/rail/confirm (purchase key) with paid_at ----------
test('IC23: /v1/rail/confirm also works for an ordinary order and dates the invoice by paid_at; for a game order it needs the payment noted first (the live IT Services uses payment_confirmed, which notes it itself)', async () => {
  const { s, its } = await world();
  const plain = await s.api.post('/v1/buy_credits', { email: ORG, credits: 3400, currency: 'INR', order_ref: 'plain2', product: 'tambola' });
  const railId = [...its.orders.keys()][0];
  const paid = await its.customerPays(railId);
  const at = s.clock.t - 60_000;
  const body = { order_id: plain.body.order_id, payment_ref: paid.razorpay_payment_id, paid_minor: 239900, currency: 'INR', paid_at: at };
  const a = await s.pay.post('/v1/rail/confirm', body);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const again = await s.pay.post('/v1/rail/confirm', body, { idem: `pay:/v1/rail/confirm:${paid.razorpay_payment_id}` });
  assert.equal(again.status, 200);
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
  assert.equal(JSON.parse((await s.db.first("SELECT snapshot FROM invoice WHERE kind = 'invoice'")).snapshot).payment.paid_at, at);
  // a game order: refused until the payment side has noted the payment
  const g = await start(s, { order_ref: 'G7', email: 'second@example.com' });
  assert.ok(g.body.order, JSON.stringify(g.body));
  const gp = await its.customerPays(g.body.order.payframe.order_id);
  const refused = await s.pay.post('/v1/rail/confirm', { order_id: g.body.order.order_id, payment_ref: gp.razorpay_payment_id, paid_minor: 239900, currency: 'INR' });
  assert.equal(refused.status, 402);
  assert.equal(await invoices(s), 1);
});

// ---------- guards that were missing ----------
test('IC25: /health needs the IT Services ping itself: a ping that answers badly makes rail.ok false even when the key would be accepted', async () => {
  const mk = async (ping) => {
    const s = await setup();
    const its = fakeItServices();
    await its.ready;
    its.ping = ping;
    s.app.rail = itServicesRail({ baseUrl: BASE, site: MNP_HOST, siteKey: its.siteKey, fetchImpl: its.fetch, now: () => s.clock.t });
    return { h: await health(s), its };
  };
  assert.equal((await mk(null)).h.rail.ok, true); // the same world with a good ping is healthy
  for (const ping of [{ body: { ok: false } }, { body: { ok: true }, status: 503 }, { body: { service: 'x' } }]) {
    const { h, its } = await mk(ping);
    assert.equal(h.rail.ok, false, JSON.stringify(ping));
    assert.equal(h.ok, false);
    assert.ok(its.calls.some((c) => c.path === '/api/pay/ping'));
  }
});

test('IC26: a second confirmation of a paid order hands back the same invoice (id and number), not just "already": the invoice lookup is a guard of its own', async () => {
  const { s, its } = await world();
  const plain = await s.api.post('/v1/buy_credits', { email: ORG, credits: 3400, currency: 'INR', order_ref: 'plain26', product: 'tambola' });
  const paid = await its.customerPays([...its.orders.keys()][0]);
  const body = { order_id: plain.body.order_id, payment_ref: paid.razorpay_payment_id, paid_minor: 239900, currency: 'INR' };
  const a = await s.pay.post('/v1/rail/confirm', body);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.ok(a.body.invoice_id && a.body.invoice_number, JSON.stringify(a.body));
  const again = await s.pay.post('/v1/rail/confirm', body, { idem: `pay:/v1/rail/confirm:${paid.razorpay_payment_id}` });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.already, true);
  assert.equal(again.body.invoice_id, a.body.invoice_id);
  assert.equal(again.body.invoice_number, a.body.invoice_number);
  assert.equal(await lots(s), 1);
  assert.equal(await invoices(s), 1);
});
