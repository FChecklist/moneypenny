// Wiring check (P04, 12 Dec 2026): the exchange-rate refresh must be reachable from the cron.
// Why: the audit found refreshRates had no caller in the product code, so the rate went stale on 4 Dec.
// This reads the source files, so it needs no Cloudflare runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');

test('FX1 the Durable Object refreshes rates from the real source chain', () => {
  assert.match(worker, /async refreshFx\(\)/);
  assert.match(worker, /refreshRates\(this\.app\.db, chainSource\(erApiSource\(\), fawazSource\(\)\)/);
});

test('FX2 the cron job calls the rate refresh, and NOT invoice delivery (owner decision: invoices stay manual)', () => {
  const cron = readFileSync(new URL('../src/cron.js', import.meta.url), 'utf8');
  const workerScheduled = worker.slice(worker.indexOf('scheduled(event, env, ctx)'), worker.indexOf('scheduled(event, env, ctx)') + 200);
  assert.match(workerScheduled, /runScheduled\(env, ctx\)/);
  assert.match(cron, /stub\.refreshFx\(\)/);
  assert.doesNotMatch(cron, /deliverInvoices/);
  const body = worker.slice(worker.indexOf('scheduled(event, env, ctx)'));
  assert.doesNotMatch(body.slice(0, body.indexOf('\n  },')), /deliverInvoices/, 'scheduled() must not call invoice delivery');
});

test('FX3 wrangler.toml has a cron trigger that fires scheduled()', () => {
  assert.match(toml, /^\[triggers\]/m);
  assert.match(toml, /^crons = \["0 \*\/6 \* \* \*"\]/m);
});

test('FX4 the provider call runs before the success-path transaction opens', () => {
  const fx = readFileSync(new URL('../src/fx.js', import.meta.url), 'utf8');
  const fetchAt = fx.indexOf('await source.fetch()');
  // The success path is the transaction that starts with the UTC day key; the catch block has its own transaction.
  const m = /return db\.tx\(async \(t\) => \{\s*\n\s*const day/.exec(fx);
  assert.ok(fetchAt > 0 && m, 'expected the fetch and the success transaction in refreshRates');
  assert.ok(fetchAt < m.index, 'source.fetch() must come before the success-path db.tx(');
});
