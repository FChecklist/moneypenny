// Owner tool: one signed call to a deployed Moneypenny, with a key the owner holds (admin key for settings and catalogue, spend key for a game start).
// The key id and secret are read from the environment (MNP_API_KEY_ID, MNP_API_KEY_SECRET) and are never printed or written anywhere.
// Usage:  MNP_API_KEY_ID=... MNP_API_KEY_SECRET=... node scripts/call.js https://moneypenny.corporatetambola.com PUT /v1/admin/settings '{"inr_test_pack":{"100":100}}'
//         node scripts/call.js <base> GET /v1/game_pay/status?order_ref=TEST1
import { hmacHex, sha256Hex } from '../src/util.js';
import { signString } from '../src/auth.js';
import { fileURLToPath } from 'node:url';

/** Signs and sends one request the way every product does (docs: API.md). Returns { status, body }. */
export async function signedCall({ base, keyId, secret, method, path, body, fetchImpl = fetch, now = Date.now(), nonce = crypto.randomUUID(), idem = null }) {
  const m = method.toUpperCase();
  const text = body === undefined || m === 'GET' ? '' : JSON.stringify(body);
  const key = m === 'GET' ? '' : idem ?? crypto.randomUUID();
  const sig = await hmacHex(secret, signString(String(now), nonce, m, path, await sha256Hex(text), key));
  const headers = { 'x-mnp-key': keyId, 'x-mnp-timestamp': String(now), 'x-mnp-nonce': nonce, 'x-mnp-signature': sig, ...(m === 'GET' ? {} : { 'content-type': 'application/json', 'idempotency-key': key }) };
  const res = await fetchImpl(`${base.replace(/\/$/, '')}${path}`, { method: m, headers, body: m === 'GET' ? undefined : text });
  return { status: res.status, body: await res.json().catch(() => null) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, method, path, json] = process.argv.slice(2);
  const keyId = process.env.MNP_API_KEY_ID, secret = process.env.MNP_API_KEY_SECRET;
  if (!base || !method || !path || !keyId || !secret) {
    console.error('Need: <base url> <GET|POST|PUT> <path> [json body], and MNP_API_KEY_ID and MNP_API_KEY_SECRET in the environment.');
    process.exit(1);
  }
  const r = await signedCall({ base, keyId, secret, method, path, body: json ? JSON.parse(json) : method.toUpperCase() === 'GET' ? undefined : {} });
  console.log(r.status, JSON.stringify(r.body, null, 2));
}
