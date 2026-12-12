// Runtime test of the rate refresh and the cron job (P04, 12 Dec 2026). Stubs the provider fetch; no network.
// Proves: provider 1 ok; provider 1 fails then provider 2 ok; both fail (nothing stored, alert, no ok:true);
// the cron job logs ok:false on a failed refresh and never calls invoice delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, T0 } from './helpers.js';
import { refreshRates, utcDayStart } from '../src/fx.js';
import { chainSource, erApiSource, fawazSource, ER_API_URL, FAWAZ_URL } from '../src/fx-sources.js';
import { runScheduled } from '../src/cron.js';

const DAY0 = utcDayStart(T0);
const RATES = { INR: 70, EUR: 0.92, GBP: 0.79, AED: 3.6725 };
// Builds a fetch stub that answers by URL: `plan` maps each provider URL to 'ok' or 'fail'.
const providers = (plan) => async (url) => {
  if (plan[url] === 'fail') throw new Error('network down');
  if (url === ER_API_URL) return { ok: true, status: 200, json: async () => ({ result: 'success', rates: RATES }) };
  if (url === FAWAZ_URL) return { ok: true, status: 200, json: async () => ({ usd: { inr: 70.5, eur: 0.92, gbp: 0.79, aed: 3.6725 } }) };
  throw new Error('unexpected URL');
};
const sourceFor = (plan) => chainSource(erApiSource(providers(plan)), fawazSource(providers(plan)));

test('FX-R1 provider 1 answers: the rate is stored from er-api', async () => {
  const s = await setup();
  const r = await refreshRates(s.db, sourceFor({}), DAY0);
  assert.equal(r.ok, true);
  const row = await s.db.first("SELECT source, rate_x10000 FROM fx_rate WHERE currency = 'INR' AND status = 'active'");
  assert.equal(row.source, 'er-api');
  assert.equal(row.rate_x10000, 700000);
});

test('FX-R2 provider 1 fails, provider 2 answers: the rate is stored from fawaz', async () => {
  const s = await setup();
  const r = await refreshRates(s.db, sourceFor({ [ER_API_URL]: 'fail' }), DAY0);
  assert.equal(r.ok, true);
  const row = await s.db.first("SELECT source FROM fx_rate WHERE currency = 'INR' AND status = 'active'");
  assert.equal(row.source, 'fawaz');
});

test('FX-R3 both providers fail: nothing stored, an alert is queued, result is not ok', async () => {
  const s = await setup();
  const before = (await s.db.all('SELECT id FROM fx_rate')).length;
  const r = await refreshRates(s.db, sourceFor({ [ER_API_URL]: 'fail', [FAWAZ_URL]: 'fail' }), DAY0);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'fetch_failed');
  assert.equal((await s.db.all('SELECT id FROM fx_rate')).length, before, 'no rate row written');
  assert.ok(await s.db.first("SELECT 1 x FROM outbox WHERE type = 'fx.fetch_failed'"));
});

test('FX-R4 cron job: a failed refresh logs ok:false, and invoice delivery is never called', async () => {
  const lines = [];
  let invoiceCalls = 0;
  const failingStub = {
    refreshFx: async () => ({ ok: false, error: 'fetch_failed', results: {} }),
    deliverInvoices: async () => { invoiceCalls += 1; return []; },
  };
  const env = { MNP: { idFromName: () => 'main', get: () => failingStub } };
  const waited = [];
  runScheduled(env, { waitUntil: (p) => waited.push(p) }, (l) => lines.push(l));
  await Promise.all(waited);
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).ok, false, 'failed refresh must not log ok:true');
  assert.equal(JSON.parse(lines[0]).job, 'refreshFx');
  assert.equal(invoiceCalls, 0, 'invoice delivery must not run from the cron');
});

test('FX-R5 cron job: a successful refresh logs ok:true; a thrown error logs ok:false with a clean message', async () => {
  const lines = [];
  const okStub = { refreshFx: async () => ({ ok: true, results: { INR: 'active' } }) };
  const badStub = { refreshFx: async () => { throw new Error('boom <key>'); } };
  const waited = [];
  const ctx = { waitUntil: (p) => waited.push(p) };
  runScheduled({ MNP: { idFromName: () => 'main', get: () => okStub } }, ctx, (l) => lines.push(l));
  runScheduled({ MNP: { idFromName: () => 'main', get: () => badStub } }, ctx, (l) => lines.push(l));
  await Promise.all(waited);
  assert.equal(JSON.parse(lines[0]).ok, true);
  assert.equal(JSON.parse(lines[1]).ok, false);
  assert.doesNotMatch(lines[1], /</, 'error text must be sanitised');
});

test('FX-R6 cron job: a SYNCHRONOUS throw from refreshFx also logs ok:false (not lost)', async () => {
  const lines = [];
  const syncBad = { refreshFx: () => { throw new Error('sync boom'); } };
  const waited = [];
  runScheduled({ MNP: { idFromName: () => 'main', get: () => syncBad } }, { waitUntil: (p) => waited.push(p) }, (l) => lines.push(l));
  await Promise.all(waited);
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).ok, false);
  assert.equal(JSON.parse(lines[0]).error, 'sync boom');
});
