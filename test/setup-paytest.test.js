// Project: MONEYPENNY | Change ID: CHG-MNP-20261228-PAYTESTSETUP | Date: 2026-12-28
// Purpose: run the owner's script (scripts/setup-paytest.ps1) against a real in-memory Moneypenny, with the typed answers and the two hosting tools
// replaced by stand-ins. Skipped where PowerShell 7 (pwsh) is not installed; GitHub's runners have it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openDb, migrate } from '../src/db.js';
import { createApp } from '../src/api.js';
import { createTenant } from '../src/admin.js';

let hasPwsh = true;
try { execFileSync('pwsh', ['-NoProfile', '-Command', '1'], { stdio: 'ignore' }); } catch { hasPwsh = false; }

test('the owner script makes the items, the test pack and the three keys, and prints no secret', { skip: !hasPwsh }, async () => {
  const db = openDb(); migrate(db);
  const master = randomBytes(24).toString('hex');
  const app = createApp({ db, master, aiWithoutStatus: true });
  await db.tx((t) => createTenant({ db: t, now: Date.now, master }, { id: 'demo', name: 'Demo' }));
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length', 'expect'].includes(k)));
    const r = await app.fetch(new Request(`http://t.local${req.url}`, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const dir = mkdtempSync(join(tmpdir(), 'mnp-paytest-'));
  try {
    const log = join(dir, 'saved.txt'), runner = join(dir, 'run.ps1');
    writeFileSync(runner, `
function Read-Host { param([string]$Prompt, [switch]$AsSecureString)
  $v = if ($Prompt -like '*master secret*') { '${master}' } elseif ($Prompt -like '*admin key id*') { '' } elseif ($Prompt -like '*sign-in e-mail*') { 'owner@sample.example' } elseif ($Prompt -like '*test key*') { 'typed-test-key-0123456789' } else { 'y' }
  if ($AsSecureString) { if ($v) { ConvertTo-SecureString $v -AsPlainText -Force } } else { $v }
}
function npx { $v = @($input) -join ''; Add-Content -Path '${log}' -Value ("pages|" + $args[5] + "|" + $args[7] + "|" + $v); $global:LASTEXITCODE = 0 }
function supabase { foreach ($a in $args) { if ($a -like '*=*') { $n, $v = $a -split '=', 2; Add-Content -Path '${log}' -Value ("supabase|" + $n + "|dpdp|" + $v) } }; $global:LASTEXITCODE = 0 }
& '${resolve('scripts/setup-paytest.ps1')}' -Url 'http://127.0.0.1:${server.address().port}'
`);
    const out = await new Promise((ok, no) => execFile('pwsh', ['-NoProfile', '-File', runner], { timeout: 120000 }, (e, so, se) => (e ? no(new Error(so + se)) : ok(so + se))));

    const items = await db.all("SELECT product, credits, active FROM catalogue_item WHERE item = 'rs1_test' ORDER BY product");
    assert.deepEqual(items.map((i) => i.product), ['bingo', 'dpdp', 'luckydraw', 'startup', 'tambola', 'townhall']);
    assert.ok(items.every((i) => i.credits === 100 && i.active === 1));
    const pack = await db.first("SELECT value FROM tenant_setting WHERE key = 'inr_test_pack'");
    assert.deepEqual(JSON.parse(pack.value), { 100: 100 });

    const saved = readFileSync(log, 'utf8').trim().split(/\r?\n/).map((l) => l.split('|'));
    const names = (where) => saved.filter((s) => s[2] === where).map((s) => s[1]).sort();
    assert.deepEqual(names('voter-list'), ['MNP_KEY', 'MNP_SECRET', 'MNP_URL', 'PAYTEST_OWNER_EMAIL']);
    assert.deepEqual(names('rajat-agarwal-startup-coach'), ['MNP_KEY', 'MNP_SECRET', 'MNP_URL', 'PAYTEST_OWNER_KEY']);
    assert.deepEqual(names('dpdp'), ['MNP_KEY_ID', 'MNP_KEY_SECRET', 'MNP_URL']);
    for (const [, name, , value] of saved) if (/SECRET|OWNER_KEY/.test(name)) assert.ok(!out.includes(value), `${name} was printed`);
    assert.ok(!out.includes(master));
    const admin = await db.all("SELECT status FROM api_key WHERE label = 'paytest-setup-temporary'");
    assert.deepEqual(admin.map((a) => a.status), ['revoked']);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
