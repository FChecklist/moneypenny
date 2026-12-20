// Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: RULES.md settings table must equal what scripts/gen-rules.js prints from the schema.
// Run: node --test test/rules-doc.test.js   Regenerate after a schema change: npm run rules-doc (paste the table into RULES.md)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('RULES.md settings table matches the generator output (the schema defaults and docs)', () => {
  const gen = fileURLToPath(new URL('../scripts/gen-rules.js', import.meta.url));
  const table = execFileSync(process.execPath, [gen]).toString().replace(/\n$/, '');
  const rules = readFileSync(fileURLToPath(new URL('../RULES.md', import.meta.url)), 'utf8');
  assert.ok(rules.includes(table), 'RULES.md is out of date: run npm run rules-doc and paste the table');
});
