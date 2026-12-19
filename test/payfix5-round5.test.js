// PAY-FIX-1 round 5 (PAY1-B4 findings M-MP-1, M-MP-2, m-2), Moneypenny 0.5.7, 19 Dec 2026.
// M-MP-1: events that keep failing must not hold back a newer, valid game notice (the batch takes untried events first).
// Each failing event backs off and goes dead after 10 tries, with one log line.
// M-MP-2: the exchange-rate provider is called OUTSIDE the database transaction (the single writer lock is not held while waiting).
// m-2: the Worker's IT Services gate (worker.js) has a test: removing it fails this file.
// Each test below fails on the round-4 head (0821bd6) and passes on this head.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, HOUR, MIN } from './helpers.js';
import { addEndpoint, emit } from '../src/outbox.js';
import { runScheduledWork } from '../src/scheduled.js';
import { refreshRates, utcDayStart } from '../src/fx.js';

const ENDPOINT = 'https://console.example.com/mnp/hook';

/** A console that refuses every game_ref starting with G-BAD (500) and accepts the rest (200 with ok:true). Records what it was sent. */
function consoleThatRefusesBad() {
  const refs = [];
  const send = async (url, { body }) => {
    const ref = JSON.parse(body).data.game_ref;
    refs.push(ref);
    if (ref.startsWith('G-BAD')) return { status: 500, text: async () => 'boom' };
    return { status: 200, text: async () => '{"ok":true}' };
  };
  return { refs, send };
}

async function withEndpoint() {
  const s = await setup();
  const ctx = { db: s.db, tenantId: 'demo', now: s.now, master: s.master, actor: 'test', callerType: 'system', _settings: null };
  await addEndpoint(ctx, ENDPOINT);
  return { s, ctx };
}

test('R5-1 500 matching events that keep failing cannot delay a fresh matching notice: it is sent in the first run after it arrives', async () => {
  const { s, ctx } = await withEndpoint();
  for (let i = 0; i < 500; i++) await emit(ctx, 'game.paid', { game_ref: `G-BAD-${i}`, product: 'housie', item: 'game_standard' });
  const c = consoleThatRefusesBad();
  // Ten runs an hour apart: each takes 50 untried bad events, so after them all 500 have failed once and are due again.
  for (let r = 0; r < 10; r++) {
    s.clock.t += HOUR;
    await runScheduledWork(s.app, { send: c.send, now: s.now });
  }
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM outbox WHERE payload LIKE '%G-BAD%' AND attempts = 1")).n, 500, 'all 500 bad events have failed once');
  s.clock.t += HOUR;
  await emit(ctx, 'game.paid', { game_ref: 'G-FRESH-1', product: 'housie', item: 'game_standard' });
  c.refs.length = 0;
  const first = await runScheduledWork(s.app, { send: c.send, now: s.now });
  assert.ok(c.refs.includes('G-FRESH-1'), 'the fresh notice must be sent in the first run, not held behind the failing backlog');
  assert.equal(first.notices_sent, 1);
  const fresh = await s.db.first("SELECT status FROM outbox WHERE payload LIKE '%G-FRESH-1%'");
  assert.equal(fresh.status, 'sent');
});

test('R5-2 a fresh notice is sent in the first run even when 500 bad events have never been tried (newest untried go first)', async () => {
  const { s, ctx } = await withEndpoint();
  for (let i = 0; i < 500; i++) await emit(ctx, 'game.paid', { game_ref: `G-BAD-${i}`, product: 'housie', item: 'game_standard' });
  await emit(ctx, 'game.paid', { game_ref: 'G-FRESH-2', product: 'housie', item: 'game_standard' });
  const c = consoleThatRefusesBad();
  await runScheduledWork(s.app, { send: c.send, now: s.now });
  assert.ok(c.refs.includes('G-FRESH-2'), 'the fresh notice is in the first batch');
  const fresh = await s.db.first("SELECT status FROM outbox WHERE payload LIKE '%G-FRESH-2%'");
  assert.equal(fresh.status, 'sent');
});

test('R5-3 a failing event backs off (2, 4, 8 minutes ...) and is not retried before its due time; after 10 tries it is dead, with one log line', async () => {
  const { s, ctx } = await withEndpoint();
  await emit(ctx, 'game.paid', { game_ref: 'G-BAD-ONLY', product: 'housie', item: 'game_standard' });
  const c = consoleThatRefusesBad();
  const logs = [];
  const realLog = console.log;
  console.log = (line) => logs.push(String(line));
  try {
    await runScheduledWork(s.app, { send: c.send, now: s.now });
    const row1 = await s.db.first("SELECT attempts, next_at, status FROM outbox WHERE payload LIKE '%G-BAD-ONLY%'");
    assert.equal(row1.attempts, 1);
    assert.equal(row1.status, 'pending');
    assert.equal(row1.next_at, s.clock.t + 2 * MIN, 'first back-off is 2 minutes');
    // A run before the due time does not send it again.
    s.clock.t += MIN;
    await runScheduledWork(s.app, { send: c.send, now: s.now });
    assert.equal(c.refs.filter((r) => r === 'G-BAD-ONLY').length, 1, 'not retried before its due time');
    // Each later try happens when due; after the tenth failed try the event is dead.
    for (let i = 0; i < 9; i++) {
      s.clock.t += 6 * HOUR;
      await runScheduledWork(s.app, { send: c.send, now: s.now });
    }
    const dead = await s.db.first("SELECT attempts, status FROM outbox WHERE payload LIKE '%G-BAD-ONLY%'");
    assert.equal(dead.attempts, 10);
    assert.equal(dead.status, 'failed', 'after 10 tries the event is dead and no longer retried');
    s.clock.t += 6 * HOUR;
    await runScheduledWork(s.app, { send: c.send, now: s.now });
    assert.equal(c.refs.filter((r) => r === 'G-BAD-ONLY').length, 10, 'a dead event is never sent again');
  } finally {
    console.log = realLog;
  }
  const deadLines = logs.filter((l) => l.includes('"event":"dead"'));
  assert.equal(deadLines.length, 1, 'exactly one log line for the dead event');
  assert.ok(!deadLines[0].includes('G-BAD-ONLY'), 'the log line carries no payload');
});

test('R5-4 an event that was acknowledged is never sent again, even while a failing backlog is retried', async () => {
  const { s, ctx } = await withEndpoint();
  await emit(ctx, 'game.paid', { game_ref: 'G-OK-1', product: 'housie', item: 'game_standard' });
  for (let i = 0; i < 20; i++) await emit(ctx, 'game.paid', { game_ref: `G-BAD-${i}`, product: 'housie', item: 'game_standard' });
  const c = consoleThatRefusesBad();
  await runScheduledWork(s.app, { send: c.send, now: s.now });
  for (let r = 0; r < 5; r++) {
    s.clock.t += HOUR;
    await runScheduledWork(s.app, { send: c.send, now: s.now });
  }
  assert.equal(c.refs.filter((r) => r === 'G-OK-1').length, 1, 'the acknowledged event was sent exactly once');
  const ok = await s.db.first("SELECT status FROM outbox WHERE payload LIKE '%G-OK-1%'");
  assert.equal(ok.status, 'sent');
});

test('R5-5 the exchange-rate provider is called outside the database transaction (the write lock is not held while waiting)', async () => {
  const s = await setup();
  const day0 = utcDayStart(s.now());
  let depth = 0; // how many transactions are open right now
  const violations = [];
  const realTx = s.db.tx;
  s.db.tx = async (fn) => {
    depth++;
    try {
      return await realTx.call(s.db, fn);
    } finally {
      depth--;
    }
  };
  const source = {
    name: 'test',
    async fetch() {
      if (depth > 0) violations.push('fetch called inside a transaction');
      return { rates: { INR: 88 } };
    },
  };
  const r = await refreshRates(s.db, source, day0);
  assert.deepEqual(violations, [], 'the provider must be asked before the transaction opens');
  assert.equal(r.ok, true);
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM fx_rate WHERE currency = 'INR' AND status = 'active'")).n, 1, 'the rate is still stored');
});

test('R5-6 a rate outside the sanity band is rejected with error rate_rejected, and the last good rate is kept', async () => {
  const s = await setup();
  const day0 = utcDayStart(s.now());
  await refreshRates(s.db, { name: 't', async fetch() { return { rates: { INR: 88 } }; } }, day0);
  const r = await refreshRates(s.db, { name: 't', async fetch() { return { rates: { INR: 0.83 } }; } }, day0 + 86400000);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'rate_rejected');
  assert.equal((await s.db.first("SELECT COUNT(*) n FROM fx_rate WHERE currency = 'INR' AND status = 'active'")).n, 1, 'the last good rate is kept');
});

test('R5-7 the Worker keeps the IT Services gate: the sweep is skipped only on a global stop (text check of worker.js; removing the gate fails this)', () => {
  const src = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(src, /notices\.ok\s*&&\s*!itsSweepAllowed\(notices\.value\)/, 'the IT Services sweep must be gated by itsSweepAllowed');
  assert.match(src, /callItsCreditSweep\(env\)/, 'the sweep call itself must still be present');
});
