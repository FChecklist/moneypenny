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

test('FX2 scheduled() calls the rate refresh as well as invoice delivery', () => {
  assert.match(worker, /stub\.refreshFx\(\)/);
  assert.match(worker, /stub\.deliverInvoices\(\)/);
});

test('FX3 wrangler.toml has a cron trigger that fires scheduled()', () => {
  assert.match(toml, /^\[triggers\]/m);
  assert.match(toml, /^crons = \["0 \*\/6 \* \* \*"\]/m);
});
