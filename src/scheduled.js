// Project MNP (Moneypenny), version 0.5.7, change PAY-FIX-1 (findings C1, C2; round 3 M-1 to M-4), 19 Dec 2026.
// Purpose: the scheduled work that the Worker's cron trigger runs every 5 minutes (wrangler.toml [triggers]).
// It reuses the existing code and builds nothing new:
//   1. the event outbox drain (outbox.js drain): sends the due events, such as the "game.paid" notice to the console;
//   2. the admin sweep (admin.js sweep): the same work the admin route runs, which retries games whose credits arrived but are not paid yet;
//   3. the call to IT Services that delivers captured credit payments it has not delivered yet (its route
//      /api/pay/credit-outbox-run, which only holds RECONCILE_KEY on its side);
//   4. (a separate cron, every 6 hours) the daily exchange-rate refresh, runFxRefresh (the same refreshRates the code already has).
// The cron string decides which job runs (cronJob). A cron string this file does not know runs nothing.
// Why it is safe to run again and again: an endpoint that answered 200 with ok:true is recorded and never sent that event again (outbox_delivered; src/outbox.js explicitAck);
// an event is marked "sent" only when every endpoint for it has answered 200; a game that is already paid is never tried again.
// A repeated payment call to Moneypenny from IT Services is not credited twice: Moneypenny ignores a payment it has already accepted.
import { drain } from './outbox.js';
import { sweep } from './admin.js';
import { checkStatus } from './status.js';
import { getSettings } from './settings.js';
import { refreshRates } from './fx.js';
import { productionSource } from './fx-sources.js';

// The cron strings in wrangler.toml [triggers]. Each one runs exactly one job.
export const CRON_NOTICES = '*/5 * * * *';
export const CRON_FX = '0 */6 * * *'; // every 6 hours, as the 12 Dec 2026 deploy recorded (exact minute: UNVERIFIED against the live trigger set)
export function cronJob(cron) {
  if (cron === CRON_NOTICES) return 'notices';
  if (cron === CRON_FX) return 'fx';
  return null;
}

// The event types the cron sends. Only the game notice for now (PAY-FIX-1, MJ-2): money events (refunds, conversions) stay manual until reviewed.
export const NOTICE_TYPES = ['game.paid'];

// How many events one run may send per tenant. A bounded batch keeps one run short; the next run takes the rest.
export const NOTICE_BATCH = 50;
// The longest we wait for IT Services. Its route is quick; a slow answer counts as "not done" and is tried again by the next run.
export const ITS_TIMEOUT_MS = 20000;

/**
 * Runs the outbox drain and the settle sweep for every tenant, one tenant at a time.
 * Returns counts only (no addresses, keys or e-mail addresses), so it is safe to log.
 * A failed send is counted as failed, never as sent. While the off-switch is not "on", returns {skipped: <reason>} and does nothing.
 */
/**
 * The global off-switch (the Hub status file), read the way the HTTP routes read it. Returns the stop (an object with a code) or null.
 * If the switch cannot be read, that is a stop too (fail closed). Used by the notice job and by the rate job (PAY-FIX-1 round 4).
 */
export async function hubStop(app) {
  if (!app.status) return null;
  return checkStatus(await app.status().catch(() => null), { op: null, method: 'POST', scope: 'admin' });
}

/**
 * Whether the IT Services credit sweep may run after the notice job. It is global (one route for all tenants), so only the
 * global stop may skip it. A tenant's kill switch never does (PAY1-A3 M-MP-2): a captured payment of another tenant must still be credited.
 */
export function itsSweepAllowed(summary) {
  return !(summary && summary.skipped);
}

export async function runScheduledWork(app, { send, now = () => Date.now(), limit = NOTICE_BATCH, types = NOTICE_TYPES } = {}) {
  const summary = { skipped: null, tenants: 0, tenants_paused: 0, notices_sent: 0, notices_tried: 0, notice_errors: 0, sweep_errors: 0 };
  // MJ-1: the global off-switch (the Hub status file) stops the cron exactly as it stops the HTTP routes.
  // If the switch cannot be read, the same rule applies: nothing runs (fail closed). Nothing is sent or swept while stopped.
  const stop = await hubStop(app);
  if (stop) return { ...summary, skipped: stop.code };
  const tenants = await app.db.all('SELECT id FROM tenant ORDER BY created_at LIMIT 200');
  for (const t of tenants) {
    summary.tenants++;
    // The same context shape the admin route builds, so the sweep behaves exactly as it does when an admin calls it.
    const ctx = { db: app.db, tenantId: t.id, now, master: app.master, rail: app.rail, requireRate: app.requireRate, allowStubRate: app.allowStubRate, app, publicUrl: app.publicUrl, setAfter: () => {}, opAllowed: null, cache: app.cache, scope: 'admin', actor: 'scheduler', keyId: null, callerType: 'system', idem: null, _settings: null };
    // Round 3 (M-1): the tenant's own kill switch stops this tenant's notices and sweep, as its HTTP routes refuse calls (src/api.js: every
    // call except admin keys). Other tenants are not affected, and the IT Services credit sweep is not skipped (see itsSweepAllowed).
    const set = await getSettings(ctx);
    if (set.kill_switch) {
      summary.tenants_paused++;
      continue;
    }
    try {
      const d = await drain(ctx, send, { limit, types }); // a failed send stays "pending" and is retried later with back-off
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
  // the key is sent in a header, so the address must be https (B2 m-6)
  if (!String(env.ITS_BASE_URL).startsWith('https://')) return { ok: false, reason: 'not_https' };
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

/**
 * The daily-rate job of the 6-hourly cron (PAY-FIX-1, round 3 M-4): refreshes the exchange rate through the existing refreshRates.
 * The source defaults to the production source (src/fx-sources.js): er-api first, fawaz as the fallback. That is the same chain as the
 * 12 Dec 2026 deploy recorded in ops-register (moneypenny PR 17 head b434a07: worker.js refreshFx = refreshRates(db, chainSource(erApiSource(), fawazSource()), now)); not re-checked here.
 * The wiring file differs (that deploy used src/cron.js; this code uses this file), the rate function and the chain are the same. Returns
 * refreshRates' own answer (ok, results), or {ok:false, skipped} while the Hub switch stops it.
 */
export async function runFxRefresh(app, source = productionSource(), now = () => Date.now()) {
  // Round 4 (B3 M-1): the rate job stops with the global off-switch, exactly like the notice job. A tenant's kill switch does not
  // apply: the rate table is global, not per tenant.
  const stop = await hubStop(app);
  if (stop) return { ok: false, skipped: stop.code };
  return refreshRates(app.db, source, now());
}
