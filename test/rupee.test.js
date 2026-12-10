// The rupee-sign rule: every amount a payer or the owner can read uses the rupee sign and Indian grouping, never "Rs" or a code in front of a number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setup } from './helpers.js';
import { fmtInr, SCHEMA } from '../src/settings.js';

test('RS1: fmtInr gives the rupee sign and Indian grouping, paise only when there are some', () => {
  assert.equal(fmtInr(100), '₹1');
  assert.equal(fmtInr(0), '₹0');
  assert.equal(fmtInr(50), '₹0.50');
  assert.equal(fmtInr(239900), '₹2,399');
  assert.equal(fmtInr(23990000), '₹2,39,900');
  assert.equal(fmtInr(123456789), '₹12,34,567.89');
  assert.equal(fmtInr(100000000000), '₹1,00,00,00,000');
  assert.equal(fmtInr(-250), '-₹2.50');
});

test('RS2: the quote a payer sees uses the rupee sign and never "Rs" or a code before a number', async () => {
  const s = await setup();
  const q = (await s.read.get('/v1/quote?credits=3400')).body;
  assert.match(q.display_text, /\(about ₹[0-9,]+(\.[0-9]{2})?\)$/, q.display_text);
  assert.ok(!/\bRs\b/i.test(q.display_text) && !/INR/.test(q.display_text), q.display_text);
});

const SKIP = new Set(['node_modules', '.git', '.data', '.claude', 'test']); // tests may name the old text in order to forbid it
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|json|md|sql|html|toml|txt)$/i.test(name) || name === 'LICENSE') files.push(p);
  }
})(resolve('.'));

test('RS3: no shipped file writes an amount as "Rs 1", "Rs. 1", "Rs1" or "INR 1" (src, docs, templates, e-mails, invoices, contract, scripts)', () => {
  assert.ok(files.length > 30);
  const hits = [];
  for (const p of files) {
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      if (/\bRs\b/.test(line) || /\bINR ?[0-9]/.test(line)) hits.push(`${p}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('RS4: the settings table text never says "Rs"', () => {
  for (const [k, v] of Object.entries(SCHEMA)) assert.ok(!/\bRs\b/.test(v.doc ?? ''), k);
});
