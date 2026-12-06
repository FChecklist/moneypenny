// Guard (0.4.2 fix round 1, audit B H1): the console and IT Services call Moneypenny on its workers.dev
// address. `wrangler deploy` with workers_dev = false switches that address off, and a version rollback
// does not switch it back on. wrangler.toml must therefore say workers_dev = true, and keep the custom domain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const lines = toml.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);

test('WR1 wrangler.toml keeps the workers.dev address on (workers_dev = true, set once, at top level)', () => {
  const firstTable = lines.findIndex((l) => l.startsWith('['));
  const top = firstTable < 0 ? lines : lines.slice(0, firstTable);
  const set = lines.filter((l) => /^workers_dev\s*=/.test(l));
  assert.equal(set.length, 1, 'workers_dev must be written exactly once');
  assert.ok(top.includes(set[0]), 'workers_dev must be a top-level key (before any [table])');
  assert.match(set[0], /^workers_dev\s*=\s*true$/);
});

test('WR2 wrangler.toml keeps the custom domain route', () => {
  assert.ok(lines.includes('pattern = "moneypenny.corporatetambola.com"'));
  assert.ok(lines.includes('custom_domain = true'));
});
