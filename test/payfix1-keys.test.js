// PAY-FIX-1 (M1, M2), Moneypenny 0.5.6, 18 Dec 2026.
// M1: a key bound to one product may not act for another product (403). Aliases of the same product still work.
// M2: issue_key without tenant_id is refused when more than one tenant exists (it used to pick the oldest tenant).
// Both fail on the 0.5.5 code (no product check; the oldest tenant was picked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { createApiKey } from '../src/auth.js';
import { hmacHex } from '../src/util.js';

/** The owner switches product binding on (PAY-FIX-1 setting, default off). */
async function enforce(s) {
  const r = await s.admin.put('/v1/admin/settings', { product_binding_enforced: 1 });
  assert.equal(r.status, 200);
}

/** Makes a key for the demo tenant with the given scope and product binding. Returns a client that signs with it. */
async function boundKey(s, scope, product) {
  const k = await createApiKey({ db: s.db, now: s.now, master: s.master, tenantId: 'demo', actor: 'test', callerType: 'owner' }, { scope, product });
  return s.mk({ key_id: k.key_id });
}

async function setupCall(s, body, label) {
  const raw = JSON.stringify(body);
  const t = s.clock.t;
  const sig = await hmacHex(s.master, `mnp-setup\n${t}\n${raw}`);
  return s.app.fetch(new Request('http://x/v1/setup', { method: 'POST', body: raw, headers: { 'x-setup-ts': String(t), 'x-setup-sig': sig } }));
}

test('M1-1 a key bound to bingo cannot spend for housie (403 product_mismatch, body product)', async () => {
  const s = await setup();
  await enforce(s);
  const c = await boundKey(s, 'api', 'bingo');
  const r = await c.post('/v1/spend/reserve', { email: 'a@x.com', credits: 10, product: 'housie', item: 'game_small', order_ref: 'X1' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'product_mismatch');
});

test('M1-2 a key bound to housie cannot read another product on a GET route (query product)', async () => {
  const s = await setup();
  await enforce(s);
  const c = await boundKey(s, 'read', 'housie');
  const r = await c.get('/v1/catalogue?product=bingo');
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'product_mismatch');
});

test('M1-3 an alias of the bound product is the same product (luckydraw is housie): allowed', async () => {
  const s = await setup();
  await enforce(s);
  const c = await boundKey(s, 'read', 'housie');
  const r = await c.get('/v1/catalogue?product=luckydraw');
  assert.notEqual(r.status, 403);
});

test('M1-4 a key with no binding (as the demo keys are) is not checked: the same request passes', async () => {
  const s = await setup();
  const r = await s.read.get('/v1/catalogue?product=bingo');
  assert.notEqual(r.status, 403);
});

test('M2-1 with two tenants, issue_key without tenant_id is refused and names the fix', async () => {
  const s = await setup({ other: true });
  const r = await setupCall(s, { action: 'issue_key', scope: 'read', label: 'no tenant' });
  assert.equal(r.status, 400);
  const body = await r.json();
  assert.equal(body.error.code, 'tenant_required');
});

test('M2-2 with two tenants, issue_key with an explicit tenant_id works for that tenant only', async () => {
  const s = await setup({ other: true });
  const r = await setupCall(s, { action: 'issue_key', scope: 'read', label: 'for demo', tenant_id: 'demo' });
  assert.equal(r.status, 200);
  const row = await s.db.first('SELECT tenant_id FROM api_key ORDER BY created_at DESC LIMIT 1');
  assert.equal(row.tenant_id, 'demo');
});

test('M2-3 with one tenant only, issue_key without tenant_id still works (no change for a single-tenant deploy)', async () => {
  const s = await setup();
  const r = await setupCall(s, { action: 'issue_key', scope: 'read', label: 'single' });
  assert.equal(r.status, 200);
});

test('M1-5 with the setting OFF (the default), a bound key is not refused: deploying changes nothing for live keys', async () => {
  const s = await setup();
  const c = await boundKey(s, 'api', 'bingo');
  const r = await c.post('/v1/spend/reserve', { email: 'a@x.com', credits: 10, product: 'housie', item: 'game_small', order_ref: 'X2' });
  assert.notEqual(r.body?.error?.code, 'product_mismatch');
});

test('M1-6 game routes named by order_ref: a bingo-bound key cannot read a housie game status (403), an alias can', async () => {
  const s = await setup();
  await enforce(s);
  const T = s.clock.t;
  await s.db.run("INSERT INTO account (id, tenant_id, email_norm, email_canon, status, paid_credits, created_at) VALUES ('acc-k1','demo','k1@example.com','k1@example.com','active',0,?)", T);
  const acc = { id: 'acc-k1' };
  await s.db.run("INSERT INTO game_pay (tenant_id, game_ref, account_id, product, item, credits, status, source, created_at, updated_at) VALUES ('demo','G-K1',?,'housie','game_standard',100,'open','console',?,?)", acc.id, T, T);
  const bingo = await boundKey(s, 'read', 'bingo');
  const r = await bingo.get('/v1/game_pay/status?order_ref=G-K1');
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'product_mismatch');
  const alias = await boundKey(s, 'read', 'luckydraw');
  assert.notEqual((await alias.get('/v1/game_pay/status?order_ref=G-K1')).status, 403);
});

test('M1-7 the key listing shows each key with its product binding, and never a secret', async () => {
  const s = await setup();
  await boundKey(s, 'api', 'bingo');
  const r = await s.admin.get('/v1/admin/key_bindings');
  assert.equal(r.status, 200);
  const bound = r.body.keys.find((k) => k.product === 'bingo');
  assert.ok(bound, 'the bingo-bound key is listed');
  assert.ok(!JSON.stringify(r.body).includes('secret'), 'no secret in the listing');
  assert.deepEqual(Object.keys(bound).sort(), ['key_id', 'product', 'scope', 'status']);
});
