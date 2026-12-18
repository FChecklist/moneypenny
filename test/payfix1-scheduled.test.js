// PAY-FIX-1 (C1, C2), Moneypenny 0.5.6, 18 Dec 2026.
// C1: the "game is paid" notice is sent by the scheduled run (outbox drain), once, and a second run sends nothing.
// C2: the scheduled run asks IT Services to deliver captured credit payments, and a failure is never counted as success.
// Also checks that wrangler.toml has the 5-minute cron trigger. Each test fails on the 0.5.5 code (no scheduled work, no trigger).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, HOUR } from './helpers.js';
import { addEndpoint, emit } from '../src/outbox.js';
import { checkStatus } from '../src/status.js';
import { runScheduledWork, callItsCreditSweep, cronJob, runFxRefresh, itsSweepAllowed, CRON_NOTICES, CRON_FX } from '../src/scheduled.js';
import { utcDayStart } from '../src/fx.js';

const ENDPOINT = 'https://console.example.com/mnp/hook';

/** Adds one game notice and one console endpoint for the demo tenant. Returns the setup and the context used. */
async function withPaidNotice() {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, ENDPOINT);
  await emit(ctx, 'game.paid', { game_ref: 'G-SCHED-1', product: 'housie', item: 'game_standard' });
  return s;
}

/** A fake console: records every call and answers with the status (and body) we give it. 200 carries {ok:true} by default. */
function recordingSend(status = 200, text = '{"ok":true}') {
  const calls = [];
  const send = async (url, { body }) => {
    calls.push({ url, type: JSON.parse(body).type });
    return { status, text: async () => text };
  };
  return { calls, send };
}

test('C1-1 the scheduled run sends the game.paid notice once, and a second run sends nothing more', async () => {
  const s = await withPaidNotice();
  const rec = recordingSend(200);
  const first = await runScheduledWork(s.app, { send: rec.send, now: s.now });
  const second = await runScheduledWork(s.app, { send: rec.send, now: s.now });
  const paid = rec.calls.filter((c) => c.type === 'game.paid');
  assert.equal(paid.length, 1, 'the notice must be sent exactly once across two runs');
  assert.equal(paid[0].url, ENDPOINT);
  assert.equal(first.notices_sent, 1);
  assert.equal(second.notices_sent, 0);
  const row = await s.db.first("SELECT status FROM outbox WHERE type = 'game.paid'");
  assert.equal(row.status, 'sent');
});

test('C1-2 a failed notice is never counted as sent, and it is tried again later', async () => {
  const s = await withPaidNotice();
  const bad = recordingSend(500);
  const r1 = await runScheduledWork(s.app, { send: bad.send, now: s.now });
  assert.equal(r1.notices_sent, 0, 'a 500 answer is not a success');
  const row1 = await s.db.first("SELECT status, attempts FROM outbox WHERE type = 'game.paid'");
  assert.equal(row1.status, 'pending');
  assert.equal(row1.attempts, 1);
  // a later run, after the back-off, sends it for real
  const good = recordingSend(200);
  const r2 = await runScheduledWork(s.app, { send: good.send, now: () => s.now() + HOUR });
  assert.equal(r2.notices_sent, 1);
  assert.equal(good.calls.filter((c) => c.type === 'game.paid').length, 1);
});

test('C1-3 the run summary holds counts only (no address, key or secret)', async () => {
  const s = await withPaidNotice();
  const summary = await runScheduledWork(s.app, { send: recordingSend(200).send, now: s.now });
  const text = JSON.stringify(summary);
  assert.ok(!text.includes('console.example.com'));
  assert.ok(!text.includes(s.master));
  assert.deepEqual(Object.keys(summary).sort(), ['notice_errors', 'notices_sent', 'notices_tried', 'skipped', 'sweep_errors', 'tenants', 'tenants_paused']);
});

test('C2-1 the IT Services sweep is called with the reconcile key header and counts as success only on 200 ok', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, method: init.method, key: init.headers['x-reconcile-key'] });
    return new Response(JSON.stringify({ ok: true, queued: 0, sent: 1, dead_total: 0 }), { status: 200 });
  };
  const r = await callItsCreditSweep({ ITS_BASE_URL: 'https://its.example.com/', RECONCILE_KEY: 'test-only-key' }, fetchFn);
  assert.equal(r.ok, true);
  assert.equal(seen[0].url, 'https://its.example.com/api/pay/credit-outbox-run');
  assert.equal(seen[0].method, 'POST');
  assert.equal(seen[0].key, 'test-only-key');
});

test('C2-2 a 503 "credit_push_dead" answer is not a success', async () => {
  const fetchFn = async () => new Response(JSON.stringify({ ok: false, alert: 'credit_push_dead', dead_total: 2 }), { status: 503 });
  const r = await callItsCreditSweep({ ITS_BASE_URL: 'https://its.example.com', RECONCILE_KEY: 'k' }, fetchFn);
  assert.equal(r.ok, false);
  assert.equal(r.status, 503);
  assert.equal(r.dead_total, 2);
});

test('C2-3 with the key or the URL missing, nothing is called and nothing is counted', async () => {
  let called = 0;
  const fetchFn = async () => { called++; return new Response('{}', { status: 200 }); };
  assert.deepEqual(await callItsCreditSweep({ ITS_BASE_URL: 'https://its.example.com' }, fetchFn), { ok: false, reason: 'not_configured' });
  assert.deepEqual(await callItsCreditSweep({ RECONCILE_KEY: 'k' }, fetchFn), { ok: false, reason: 'not_configured' });
  assert.equal(called, 0);
});

test('C2-4 a network error is reported as not ok, and the thrown message is not returned', async () => {
  const fetchFn = async () => { throw new Error('socket to its.example.com with key k failed'); };
  const r = await callItsCreditSweep({ ITS_BASE_URL: 'https://its.example.com', RECONCILE_KEY: 'k' }, fetchFn);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'unreachable');
  assert.ok(!JSON.stringify(r).includes('socket'));
});

test('C1-4 wrangler.toml has the 5-minute cron trigger', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /\[triggers\][\s\S]*crons\s*=\s*\["\*\/5 \* \* \* \*", "0 \*\/6 \* \* \*"\]/);
});

test('C1-5 the scheduled entry point is wired to the scheduled run and the IT Services call (text check of worker.js)', () => {
  const src = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(src, /scheduled\(event, env, ctx\)/);
  assert.match(src, /runScheduled\(\)/);
  assert.match(src, /callItsCreditSweep\(env\)/);
  const body = src.split('scheduled(event, env, ctx)')[1] ?? '';
  assert.ok(!body.includes('deliverInvoices'), 'the cron must not start invoice delivery (the owner has not chosen that yet)');
});


test('C2-5 a 200 answer whose body says ok:false is not a success (no credit sweep is logged as done)', async () => {
  const fetchFn = async () => new Response(JSON.stringify({ ok: false, error: 'nope' }), { status: 200 });
  const r = await callItsCreditSweep({ ITS_BASE_URL: 'https://its.example.com', RECONCILE_KEY: 'k' }, fetchFn);
  assert.equal(r.ok, false);
});

test('MJ-1 the off-switch stops the cron: while it is not on, nothing is sent and nothing is swept', async () => {
  const s = await withPaidNotice();
  s.app.status = async () => ({ hub: { mode: 'off' } });
  const rec = recordingSend(200);
  const r = await runScheduledWork(s.app, { send: rec.send, now: s.now });
  assert.equal(r.skipped, 'paused_global');
  assert.equal(rec.calls.length, 0);
  assert.equal((await s.db.first("SELECT status FROM outbox WHERE type = 'game.paid'")).status, 'pending');
});

test('MJ-1 an unreadable off-switch also stops the cron (fail closed, as the HTTP routes do)', async () => {
  const s = await withPaidNotice();
  s.app.status = async () => null;
  const rec = recordingSend(200);
  const r = await runScheduledWork(s.app, { send: rec.send, now: s.now });
  assert.equal(r.skipped, 'status_unknown');
  assert.equal(rec.calls.length, 0);
  assert.equal(checkStatus(null, { op: null, method: 'POST', scope: 'admin' }).code, 'status_unknown');
});

test('MJ-3 only HTTP 200 counts: a 202 ("not done") is retried, not counted as sent', async () => {
  const s = await withPaidNotice();
  const r = await runScheduledWork(s.app, { send: recordingSend(202).send, now: s.now });
  assert.equal(r.notices_sent, 0);
  const row = await s.db.first("SELECT status, attempts FROM outbox WHERE type = 'game.paid'");
  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 1);
  const again = await runScheduledWork(s.app, { send: recordingSend(200).send, now: () => s.now() + HOUR });
  assert.equal(again.notices_sent, 1);
});

test('MJ-2 an endpoint that already answered 200 is never sent the same event again (partial failure)', async () => {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, 'https://a.example.com/hook');
  await addEndpoint(ctx, 'https://b.example.com/hook');
  await emit(ctx, 'game.paid', { game_ref: 'G-PART', product: 'housie', item: 'game_standard' });
  const calls = [];
  const flaky = async (url) => { calls.push(url); const bad = url.includes('b.example') && calls.filter((u) => u.includes('b.example')).length === 1; return bad ? { status: 500, text: async () => '' } : { status: 200, text: async () => '{"ok":true}' }; };
  await runScheduledWork(s.app, { send: flaky, now: s.now });
  await runScheduledWork(s.app, { send: flaky, now: () => s.now() + HOUR });
  assert.equal(calls.filter((u) => u.includes('a.example')).length, 1, 'a must get the notice once only');
  assert.equal(calls.filter((u) => u.includes('b.example')).length, 2, 'b is tried again after its failure');
});

test('MJ-2 an endpoint for another product gets no notice of this product', async () => {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, 'https://bingo.example.com/hook', 'bingo');
  await emit(ctx, 'game.paid', { game_ref: 'G-PRD', product: 'housie', item: 'game_standard' });
  const rec = recordingSend(200);
  await runScheduledWork(s.app, { send: rec.send, now: s.now });
  assert.equal(rec.calls.length, 0, 'a housie notice must not reach the bingo endpoint');
});

test('MJ-2 the cron sends game.paid only: other event types wait for a person', async () => {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, 'https://console.example.com/mnp/hook');
  await emit(ctx, 'refund.money_due', { account_id: 'x', amount: 1 });
  const rec = recordingSend(200);
  await runScheduledWork(s.app, { send: rec.send, now: s.now });
  assert.equal(rec.calls.length, 0);
  assert.equal((await s.db.first("SELECT status FROM outbox WHERE type = 'refund.money_due'")).status, 'pending');
});

test('C2-6 a 503 whose body says ok:true is still not a success (the status code is checked on its own)', async () => {
  const fetchFn = async () => new Response(JSON.stringify({ ok: true }), { status: 503 });
  const r = await callItsCreditSweep({ ITS_BASE_URL: 'https://its.example.com', RECONCILE_KEY: 'k' }, fetchFn);
  assert.equal(r.ok, false);
  assert.equal(r.status, 503);
});

// ---- round 3 (PAY1-B2 M-1, M-2, M-4; PAY1-A2 MP-M1) ----
async function setKill(s, on) {
  const r = await s.admin.put('/v1/admin/settings', { kill_switch: on ? 1 : 0 });
  assert.equal(r.status, 200);
}

test('R3-1 the tenant kill switch stops that tenant (no notice), and leaves the other tenant running', async () => {
  const s = await setup({ other: true });
  const dctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  const tctx = { db: s.db, tenantId: 'tenb', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(dctx, 'https://demo.example.com/hook');
  await addEndpoint(tctx, 'https://other.example.com/hook');
  await emit(dctx, 'game.paid', { game_ref: 'G-KS-D', product: 'housie', item: 'game_standard' });
  await emit(tctx, 'game.paid', { game_ref: 'G-KS-T', product: 'housie', item: 'game_standard' });
  await setKill(s, true);
  const rec = recordingSend(200);
  const r = await runScheduledWork(s.app, { send: rec.send, now: s.now });
  assert.equal(r.tenants_paused, 1);
  assert.ok(rec.calls.every((c) => c.url.includes('other.example')), 'nothing may reach the paused tenant');
  assert.equal(rec.calls.length, 1, 'the other tenant still gets its notice');
  assert.equal((await s.db.first("SELECT status FROM outbox WHERE tenant_id = 'demo' AND type = 'game.paid'")).status, 'pending');
});

test('R3-2 an event with no matching endpoint cannot block the batch: 50 unmatched events, then a matching one is sent', async () => {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, 'https://housie.example.com/hook', 'housie');
  for (let i = 0; i < 50; i++) await emit(ctx, 'game.paid', { game_ref: `G-BING-${i}`, product: 'bingo', item: 'game_standard' });
  await emit(ctx, 'game.paid', { game_ref: 'G-HOUSIE-1', product: 'housie', item: 'game_standard' });
  const rec = recordingSend(200);
  await runScheduledWork(s.app, { send: rec.send, now: s.now });
  await runScheduledWork(s.app, { send: rec.send, now: s.now });
  const housie = rec.calls.filter((c) => c.url.includes('housie.example'));
  assert.equal(housie.length, 1, 'the housie notice must be sent despite 50 bingo events waiting first');
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM outbox WHERE status = 'pending' AND payload LIKE '%bingo%'")).n, 50, 'unmatched events stay pending, untouched');
});

test('R3-3 an ack needs 200 AND ok:true: a 200 with an empty body or ok:false is not delivered and is retried', async () => {
  const s = await withPaidNotice();
  const empty = await runScheduledWork(s.app, { send: recordingSend(200, '').send, now: s.now });
  assert.equal(empty.notices_sent, 0);
  assert.equal((await s.db.first("SELECT status FROM outbox WHERE type = 'game.paid'")).status, 'pending');
  const notOk = await runScheduledWork(s.app, { send: recordingSend(200, '{"ok":false}').send, now: () => s.now() + HOUR });
  assert.equal(notOk.notices_sent, 0);
  const acked = await runScheduledWork(s.app, { send: recordingSend(200, '{"ok":true}').send, now: () => s.now() + 2 * HOUR });
  assert.equal(acked.notices_sent, 1);
});

test('R3-4 each cron string runs exactly one job; an unknown cron runs nothing', () => {
  assert.equal(cronJob(CRON_NOTICES), 'notices');
  assert.equal(cronJob(CRON_FX), 'fx');
  assert.equal(cronJob('*/5 * * * *'), 'notices');
  assert.equal(cronJob('0 */6 * * *'), 'fx');
  assert.equal(cronJob('0 3 * * *'), null);
});

test('R3-5 the exchange-rate job runs the existing refreshRates and stores a rate', async () => {
  const s = await setup();
  const day = utcDayStart(s.now());
  const src = { name: 'test', async fetch() { return { rates: { INR: 88 } }; } };
  const r = await runFxRefresh(s.app, src, () => day + 3 * HOUR);
  assert.equal(r.ok, true);
  assert.ok(await s.db.first("SELECT id FROM fx_rate WHERE currency = 'INR' AND status = 'active'"));
});

test('R3-6 IT Services is called only over https (the key travels in a header)', async () => {
  let called = 0;
  const r = await callItsCreditSweep({ ITS_BASE_URL: 'http://its.example.com', RECONCILE_KEY: 'k' }, async () => { called++; return new Response('{}', { status: 200 }); });
  assert.equal(r.reason, 'not_https');
  assert.equal(called, 0);
});

// ---- round 4 (PAY1-A3 M-MP-1, M-MP-2; PAY1-B3 M-1) ----
test('R4-1 more than 1000 unmatched events cannot starve an eligible one: 1200 bingo events, then one housie notice is sent', async () => {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, 'https://housie.example.com/hook', 'housie');
  for (let i = 0; i < 1200; i++) await emit(ctx, 'game.paid', { game_ref: `G-B-${i}`, product: 'bingo', item: 'game_standard' });
  await emit(ctx, 'game.paid', { game_ref: 'G-H-1', product: 'housie', item: 'game_standard' });
  const rec = recordingSend(200);
  const r = await runScheduledWork(s.app, { send: rec.send, now: s.now });
  assert.equal(rec.calls.filter((c) => c.url.includes('housie.example')).length, 1, 'the housie notice must be sent in the first run');
  assert.equal(r.notices_sent, 1);
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM outbox WHERE status = 'pending' AND payload LIKE '%bingo%'")).n, 1200, 'unmatched events stay pending and untouched');
});

test('R4-2 only the global stop skips the IT Services sweep: a paused tenant alone does not', () => {
  assert.equal(itsSweepAllowed({ skipped: null, tenants_paused: 1 }), true, 'one paused tenant must not stop the credit sweep for everyone');
  assert.equal(itsSweepAllowed({ skipped: 'paused_global', tenants_paused: 0 }), false, 'the global off-switch does stop it');
  assert.equal(itsSweepAllowed(null), true);
});

test('R4-3 tenant A paused: tenant B still gets its sweep run (the sweep writes an audit row per tenant)', async () => {
  const s = await setup({ other: true });
  await setKill(s, true); // pauses the demo tenant only (the admin key belongs to the demo tenant)
  const before = await s.db.first("SELECT COUNT(*) n FROM audit_log WHERE tenant_id = 'tenb' AND action = 'sweep'");
  const r = await runScheduledWork(s.app, { send: recordingSend(200).send, now: s.now });
  assert.equal(r.tenants_paused, 1);
  const after = await s.db.first("SELECT COUNT(*) n FROM audit_log WHERE tenant_id = 'tenb' AND action = 'sweep'");
  assert.equal(after.n, before.n + 1, 'the other tenant is swept');
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM audit_log WHERE tenant_id = 'demo' AND action = 'sweep'")).n, 0, 'the paused tenant is not swept');
});

test('R4-4 the rate job obeys the Hub switch: stopped = no rate stored; running = stored; a tenant kill switch does not stop it', async () => {
  const s = await setup();
  const day = utcDayStart(s.now());
  const src = { name: 'test', async fetch() { return { rates: { INR: 88 } }; } };
  const rows = async () => (await s.db.first("SELECT COUNT(*) n FROM fx_rate WHERE currency = 'INR'")).n;
  const start = await rows();
  s.app.status = async () => ({ hub: { mode: 'off' } });
  const off = await runFxRefresh(s.app, src, () => day + 3 * HOUR);
  assert.equal(off.skipped, 'paused_global');
  assert.equal(await rows(), start, 'nothing stored while the switch is off');
  s.app.status = async () => ({ hub: { mode: 'on' } });
  await setKill(s, true); // a tenant kill switch: the rate table is global, so the rate job still runs
  const on = await runFxRefresh(s.app, src, () => day + 4 * HOUR);
  assert.equal(on.ok, true);
  assert.equal(await rows(), start + 1, 'the rate is stored with the tenant switch on');
});

test('R4-5 the rate job fails closed when the switch cannot be read', async () => {
  const s = await setup();
  s.app.status = async () => null;
  const r = await runFxRefresh(s.app, { name: 'x', async fetch() { return { rates: { INR: 88 } }; } }, () => utcDayStart(s.now()) + 3 * HOUR);
  assert.equal(r.skipped, 'status_unknown');
});

