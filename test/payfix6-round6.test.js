// PAY-FIX-1 round 6 (audit PAY1-A5 M-1 and minors; PAY1-B5 minors), MoneyPenny 0.5.7, 19 Dec 2026.
// Text checks on the CHANGELOG, README and source comments named by the audits. They are source-text checks, not behaviour tests.
// Run: node --test test/payfix6-round6.test.js. These fail on the round-5 head 54fb26e (the old wording is still there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');

// Round 7 (PAY1-A6 MP-M2 and MP-M3): step 5 no longer gives a binding procedure. It says binding stays OFF, names the known limit, and says the listing is for inspection only.
test('A5 M-1 (round 7 text): owner checklist step 5 keeps product binding OFF and names the known limit', () => {
  const cl = read('CHANGELOG.md');
  const step5 = cl.split('\n').find((l) => l.startsWith('5. Product binding stays OFF'));
  assert.ok(step5, 'step 5 exists');
  assert.doesNotMatch(step5, /rebind/i, 'no rebind route exists');
  assert.doesNotMatch(step5, /issue_key|revoke_key/, 'no procedure that the single console key cannot follow');
  assert.match(step5, /per-game console key/);
  assert.match(step5, /not ticketed/);
  assert.match(step5, /inspection only/);
  assert.doesNotMatch(cl, /Switch product binding on only after step 5/);
});

test('A5 m-1: the FX run times are dated correctly (12 Dec 18:00:23Z, 13 Dec 00:00:23Z)', () => {
  const cl = read('CHANGELOG.md');
  assert.match(cl, /2026-12-12T18:00:23Z and 2026-12-13T00:00:23Z/);
  assert.doesNotMatch(cl, /18:00:23Z and 00:00:23Z on 12-13 Dec/);
});

test('A5 m-2: the non-discriminating provenance argument is removed', () => {
  assert.doesNotMatch(read('CHANGELOG.md'), /d2d5fd2 is not the deployed commit/);
});

test('A5 m-3: "paid orders are left failed" is replaced by the exact status', () => {
  const cl = read('CHANGELOG.md');
  assert.doesNotMatch(cl, /but paid orders are left failed/);
  assert.match(cl, /Orders not yet sent to the rail \(status pending_rail/);
});

test('A5 m-4: scheduled.js says a 200 is recorded only with ok:true', () => {
  const sj = read('src/scheduled.js');
  assert.match(sj, /answered 200 with ok:true is recorded/);
  assert.doesNotMatch(sj, /an endpoint that answered 200 is recorded/);
});

test('A5 m-5 / CLAUDE 3E: the README points to the single checklist in CHANGELOG', () => {
  assert.match(read('README.md'), /Owner pre-deploy checklist \(0\.5\.7\): the single ordered list is in CHANGELOG\.md/);
});

test('B5 stale header: worker.js no longer says NOT deployed in Phase 0', () => {
  const w = read('src/worker.js');
  assert.doesNotMatch(w, /NOT deployed in Phase 0/);
  assert.match(w, /Status: version 0\.5\.7 is NOT deployed/);
  assert.doesNotMatch(w, /Deployed: this Worker is the live/);
});

test('A5 m-9 / CLAUDE 3C: the modified source files carry a project header block', () => {
  for (const f of ['src/outbox.js', 'src/api.js', 'src/fx.js', 'src/worker.js']) {
    assert.match(read(f).split('\n')[0], /^\/\/ Project: MONEYPENNY \| Version: 0\.5\.7 \| Change ID: unverified/, f);
  }
});

test('B5 minors are stated in the CHANGELOG (ordering, log-only dead events, text-only gate test, FX fallback)', () => {
  const cl = read('CHANGELOG.md');
  assert.match(cl, /Ordering trade-off \(B5 MP-m1\)/);
  assert.match(cl, /Dead events are logged, not alerted \(B5 MP-m2\)/);
  assert.match(cl, /The gate test is text-only \(B5 MP-m3\)/);
  assert.match(cl, /FX fallback \(B5 MP-m4\)/);
});
