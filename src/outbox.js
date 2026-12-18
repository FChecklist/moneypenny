// Event outbox. Events are written in the same transaction as the money change.
// A separate drain step delivers them (signed) to the tenant's webhook endpoints.
import { newId, hmacHex, ApiError, MIN } from './util.js';
import { productRow } from './invoice/products.js';

export async function emit(ctx, type, payload) {
  const id = newId('evt');
  await ctx.db.run(
    'INSERT INTO outbox (id, tenant_id, type, payload, created_at, next_at) VALUES (?,?,?,?,?,?)',
    id, ctx.tenantId, type, JSON.stringify(payload), ctx.now(), ctx.now(),
  );
  return id;
}

export const webhookSecret = (master, endpointId) => hmacHex(master, `mnp-wh:${endpointId}`);

export async function addEndpoint(ctx, url, product = null) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new ApiError(400, 'bad_url', 'Webhook address is not valid.');
  }
  if (u.username || u.password) throw new ApiError(400, 'bad_url', 'Webhook address must not carry a user name or password.');
  const h = u.hostname.replace(/\.+$/, '').toLowerCase(); // "example.com." is the same host as "example.com"
  const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) throw new ApiError(400, 'bad_url', 'Webhook address must be https.');
  // never aim a server-side call at private or internal addresses (localhost http stays allowed for local development)
  // The sender that really makes the call must ALSO check the resolved IP address (a name can point inside).
  const blockedName = /(^|\.)(local|internal|lan|home|corp|intranet|private|localdomain|localhost)$/.test(h) || /^localhost(\.|$)/.test(h) || /(^|\.)(nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|traefik\.me|vcap\.me|1u\.ms|metadata\.google\.internal)$/.test(h);
  if (!local && (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.startsWith('[') || h.includes(':') || blockedName || !h.includes('.'))) throw new ApiError(400, 'bad_url', 'Webhook address must be a public host name.');
  const id = newId('whk');
  await ctx.db.run('INSERT INTO webhook_endpoint (id, tenant_id, url, created_at, product) VALUES (?,?,?,?,?)', id, ctx.tenantId, url, ctx.now(), product);
  return { id, secret: await webhookSecret(ctx.master, id) };
}

/**
 * Sends due events. `send(url, {headers, body})` returns a Response-like {status, text()}. Retries with back-off, gives up after 10.
 * PAY-FIX-1 (MJ-2, MJ-3; rounds 3 and 4):
 * (a) an endpoint receives an event only when it has no product or the same product as the event (aliases count);
 * (b) only events that HAVE an eligible active endpoint are read from the outbox (the product filter is in the SQL), so events
 *     with no eligible endpoint are never read and never occupy the batch, however many there are. They stay pending and cost nothing;
 * (c) each endpoint that gave an explicit ack is recorded (outbox_delivered), so a retry never sends it again;
 * (d) an endpoint acks only with HTTP 200 and a JSON body whose ok is true. Anything else is tried again later;
 * (e) `types` (optional list) limits the run to those event types. The cron uses ['game.paid'] only.
 */
export async function drain(ctx, send, { limit = 50, types = null } = {}) {
  const eps = await ctx.db.all("SELECT * FROM webhook_endpoint WHERE tenant_id = ? AND status = 'active'", ctx.tenantId);
  if (!eps.length) return { sent: 0, tried: 0 };
  // Which products an event may carry to reach an endpoint. An endpoint with no product takes every event: then no product filter.
  const unbound = eps.some((ep) => ep.product == null);
  const names = [...new Set(eps.flatMap((ep) => (ep.product == null ? [] : productNames(ep.product))))];
  const params = [ctx.tenantId, ctx.now(), ...(types ?? [])];
  let productSql = '';
  if (!unbound) {
    productSql = ` AND lower(trim(json_extract(payload, '$.product'))) IN (${names.map(() => '?').join(',')})`;
    params.push(...names);
  }
  const typeSql = types ? ` AND type IN (${types.map(() => '?').join(',')})` : '';
  const due = await ctx.db.all(
    `SELECT * FROM outbox WHERE tenant_id = ? AND status = 'pending' AND next_at <= ?${typeSql}${productSql} ORDER BY created_at LIMIT ?`,
    ...params, limit,
  );
  const work = [];
  for (const ev of due) {
    const evProduct = productOfPayload(ev.payload);
    const mine = eps.filter((ep) => ep.product == null || sameProductName(ep.product, evProduct));
    if (mine.length) work.push({ ev, mine });
  }
  let sent = 0;
  for (const { ev, mine } of work) {
    const body = JSON.stringify({ id: ev.id, type: ev.type, created_at: ev.created_at, data: JSON.parse(ev.payload) });
    let ok = true;
    let err = null;
    for (const ep of mine) {
      const done = await ctx.db.first('SELECT 1 x FROM outbox_delivered WHERE event_id = ? AND endpoint_id = ?', ev.id, ep.id);
      if (done) continue; // this endpoint already acked this event: never send it again
      const ts = String(ctx.now());
      const sig = await hmacHex(await webhookSecret(ctx.master, ep.id), `${ts}.${body}`);
      try {
        const r = await send(ep.url, { headers: { 'content-type': 'application/json', 'x-mnp-event-id': ev.id, 'x-mnp-timestamp': ts, 'x-mnp-signature': sig }, body });
        if (!(await explicitAck(r))) throw new Error(`no ack (status ${r.status})`);
        await ctx.db.run('INSERT OR IGNORE INTO outbox_delivered (event_id, endpoint_id, delivered_at) VALUES (?,?,?)', ev.id, ep.id, ctx.now());
      } catch (e) {
        ok = false;
        err = String(e.message).slice(0, 200);
      }
    }
    if (ok) {
      await ctx.db.run("UPDATE outbox SET status = 'sent', attempts = attempts + 1 WHERE id = ?", ev.id);
      sent++;
    } else {
      const attempts = ev.attempts + 1;
      await ctx.db.run('UPDATE outbox SET status = ?, attempts = ?, next_at = ?, last_error = ? WHERE id = ?', attempts >= 10 ? 'failed' : 'pending', attempts, ctx.now() + Math.min(2 ** attempts, 360) * MIN, err, ev.id);
    }
  }
  return { sent, tried: work.length };
}

// The receiver's explicit ack: HTTP 200 AND a JSON body with ok:true. A 200 with an empty or other body is not an ack.
async function explicitAck(r) {
  if (!r || r.status !== 200) return false;
  let text = '';
  try {
    text = typeof r.text === 'function' ? await r.text() : String(r.body ?? '');
  } catch {
    return false;
  }
  try {
    return JSON.parse(text)?.ok === true;
  } catch {
    return false;
  }
}

// The product an event belongs to (game events carry `product` in their payload). null when the event names none.
function productOfPayload(payload) {
  try {
    return JSON.parse(payload).product ?? null;
  } catch {
    return null;
  }
}
// Every name that resolves to the same product row as `name` (its key and its aliases), lower case. An unknown name is just itself.
const productNames = (name) => {
  const row = productRow(String(name));
  return row ? [row.key, ...row.aliases].map((x) => String(x).toLowerCase()) : [String(name).trim().toLowerCase()];
};
// Two product names are the same product when they resolve to the same row of the product table (aliases count).
const sameProductName = (a, b) => (productRow(String(a))?.key ?? String(a)) === (productRow(String(b))?.key ?? String(b));
