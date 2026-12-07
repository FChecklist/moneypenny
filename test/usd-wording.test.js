// Owner rule: people read "US$", never "USD". The stale-rate and rate-source messages are shown to a payer.
// Currency codes, API fields and Razorpay payloads keep "USD" (not touched here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, buy } from './helpers.js';
import { refreshRates, utcDayStart } from '../src/fx.js';
import { T0 } from './helpers.js';

const src = (rates) => ({ name: 'test', async fetch() { return { rates }; } });
const failing = { name: 'broken', async fetch() { throw new Error('network down'); } };

test('stale INR rate: the messages tell the payer to pay in US$, not USD', async () => {
  const s = await setup();
  const d0 = utcDayStart(T0);
  await refreshRates(s.db, src({ INR: 70 }), d0);
  await refreshRates(s.db, failing, d0 + 86400000);
  s.clock.t = d0 + 4 * 86400000;
  const a = await s.api.post('/v1/buy_credits', { email: 'a@x.com', credits: 1000, currency: 'INR', order_ref: 'w1' });
  assert.equal(a.body.error.code, 'rate_stale');
  assert.match(a.body.error.message, /pay in US\$\./);
  assert.doesNotMatch(a.body.error.message, /USD/);
  await buy(s.api, 'a@x.com', 1000, 'pw1');
  const b = await s.api.post('/v1/spend/reserve', { email: 'a@x.com', order_ref: 'w2', amount_minor: 500000, currency: 'INR' });
  assert.equal(b.body.error.code, 'rate_stale');
  assert.match(b.body.error.message, /pay in US\$\./);
  assert.doesNotMatch(b.body.error.message, /USD/);
});

test('the other payer-facing "pay in USD" messages (gamepay.js, gate.js) are worded US$', () => {
  for (const f of ['src/gamepay.js', 'src/gate.js', 'src/spend.js']) {
    const t = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(t, /[Pp]ay in USD/, f);
    assert.match(t, /[Pp]ay in US\$/, f);
  }
});
