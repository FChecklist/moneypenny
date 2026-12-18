// Project MNP (Moneypenny), version 0.5.6, change PAY-FIX-1 (findings C1 and C2), 18 Dec 2026.
// Purpose: the scheduled work that the Worker's cron trigger runs every 5 minutes (wrangler.toml [triggers]).
// It reuses the existing code and builds nothing new:
//   1. the event outbox drain (outbox.js drain): sends the due events, such as the "game.paid" notice to the console;
//   2. the admin sweep (admin.js sweep): the same work the admin route runs, which retries games whose credits arrived but are not paid yet;
//   3. the call to IT Services that delivers captured credit payments it has not delivered yet (its route
//      /api/pay/credit-outbox-run, which only holds RECONCILE_KEY on its side).
// Why it is safe to run again and again: a notice is marked "sent" after its 2xx answer and is never picked again;
// a game that is already paid is never tried again; IT Services sends each payment once (its own idempotency key).
import { drain } from './outbox.js';
import { sweep } from './admin.js';

// How many events one run may send per tenant. A bounded batch keeps one run short; the next run takes the rest.
export const NOTICE_BATCH = 50;
// The longest we wait for IT Services. Its route is quick; a slow answer counts as "not done" and is tried again by the next run.
export const ITS_TIMEOUT_MS = 20000;

/**
 * Runs the outbox drain and the settle sweep for every tenant, one tenant at a time.
 * Returns counts only (no addresses, keys or e-mail addresses), so it is safe to log.
 * A failed send is counted as failed, never as sent.
 */
export async function runScheduledWork(app, { send, now = () => Date.now(), limit = NOTICE_BATCH } = {}) {
  const summary = { tenants: 0, notices_sent: 0, notices_tried: 0, notice_errors: 0, sweep_errors: 0 };
  const tenants = await app.db.all('SELECT id FROM tenant ORDER BY created_at LIMIT 200');
  for (const t of tenants) {
    summary.tenants++;
    // The same context shape the admin route builds, so the sweep behaves exactly as it does when an admin calls it.
    const ctx = { db: app.db, tenantId: t.id, now, master: app.master, rail: app.rail, requireRate: app.requireRate, allowStubRate: app.allowStubRate, app, publicUrl: app.publicUrl, setAfter: () => {}, opAllowed: null, cache: app.cache, scope: 'admin', actor: 'scheduler', keyId: null, callerType: 'system', idem: null, _settings: null };
    try {
      const d = await drain(ctx, send, { limit }); // a failed send stays "pending" and is retried later with back-off
      summary.notices_sent += d.sent;
      summary.notices_tried += d.tried;
    } catch {
      summary.notice_errors++; // the message is not logged: it can carry addresses
    }
    try {
      await app.db.tx((t2) => sweep({ ...ctx, db: t2 }));
    } catch {
      summary.sweep_errors++;
    }
  }
  return summary;
}

/**
 * Asks IT Services to deliver captured credit payments it has not delivered yet.
 * Returns {ok:true} only for a 200 answer with ok:true. Anything else (503 "credit_push_dead", 404 wrong key,
 * timeout, network error) is reported as not ok, so it is never counted as success.
 * The key is sent in a header and is never logged or returned.
 */
export async function callItsCreditSweep(env, fetchFn = globalThis.fetch) {
  // Without the URL or the key this call does nothing. The owner must set RECONCILE_KEY on this Worker (same value as on IT Services).
  if (!env.ITS_BASE_URL || !env.RECONCILE_KEY) return { ok: false, reason: 'not_configured' };
  try {
    const res = await fetchFn(String(env.ITS_BASE_URL).replace(/\/$/, '') + '/api/pay/credit-outbox-run', {
      method: 'POST',
      headers: { 'x-reconcile-key': env.RECONCILE_KEY },
      signal: AbortSignal.timeout(ITS_TIMEOUT_MS),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.status === 200 && body?.ok === true, status: res.status, dead_total: body?.dead_total ?? null, sent: body?.sent ?? null };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}
