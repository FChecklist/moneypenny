// The payee and gateway names live in src/payee.js only (REG-S0353 / S0528).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PAYEE, payeeOf } from '../src/payee.js';

const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
const src = join(import.meta.dirname, '..', 'src');

// chat.gen.js is built from the published chat answers in chat/: page text, not code that pays anyone.
test('the payee name is written in src/payee.js and nowhere else in the code', () => {
  const holders = files(src).filter((f) => f.endsWith('.js') && !f.endsWith('chat.gen.js')).filter((f) =>
    readFileSync(f, 'utf8').split('\n').some((l) => !l.trim().startsWith('//') && l.split('//')[0].toLowerCase().includes(PAYEE.name.toLowerCase())));
  assert.deepEqual(holders.map((f) => f.slice(src.length + 1).replace(/\\/g, '/')), ['payee.js']);
});

test('a receipt keeps the names frozen on it; one without them reads as before', () => {
  assert.deepEqual(payeeOf({ payee: { name: 'Other Payee', gateway: 'Other Gateway' } }), { name: 'Other Payee', gateway: 'Other Gateway' });
  assert.deepEqual(payeeOf({}), { name: 'IT Services by Rajat Agarwal', gateway: 'Razorpay' });
});
