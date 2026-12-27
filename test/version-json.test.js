// Project MONEYPENNY | 27 Dec 2026 | REG-S1191. The open version route gives the package version and nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp, APP_VERSION } from '../src/api.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('VJ1 APP_VERSION equals package.json version', () => {
  assert.equal(APP_VERSION, pkg.version);
});

test('VJ2 GET /version.json needs no signature and returns name and version only', async () => {
  const app = createApp({ db: {}, master: 'x'.repeat(32) });
  const r = await app.fetch(new Request('https://example.test/version.json'));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { name: 'moneypenny', version: pkg.version });
});
