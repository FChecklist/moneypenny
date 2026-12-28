// Project: MONEYPENNY | Version: 0.5.7 | Change ID: unverified (PAY-FIX-1 round 7) | Date: 2026-12-19 | Purpose: see CHANGELOG.md 0.5.7 (round 7 notes) for what this file does and changed.
// Worker entry. All money requests go to ONE Durable Object (single writer, SQLite inside, atomic per request).
// Status: version 0.5.7 is NOT deployed (see CHANGELOG.md). Whether the live `moneypenny` Worker runs any version of this code is UNVERIFIED from this repo. It needs the Cloudflare runtime ('cloudflare:workers'), so it is not imported by tests;
// the adapter it uses (do.js) is tested against a stand-in storage in test/do.test.js.
import { DurableObject } from 'cloudflare:workers';
import { railFromEnv } from './itservices-rail.js';
import { createApp } from './api.js';
import { chatResponse } from './chat.js';
import { doDb } from './do.js';
import { migrateFiles as migrate } from './migrate.js';
import { MIGRATIONS } from './migrations.gen.js';
import { urlStatus } from './status.js';
import { resendMailer, fetchSend } from './invoice/delivery.js';
import { runScheduledWork, callItsCreditSweep, runFxRefresh, cronJob, itsSweepAllowed } from './scheduled.js';

export class MoneypennyDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.app = null;
    // PAY-FIX-1 (C1): scheduled runs queue up behind each other inside this one object, so two runs never overlap
    this.queue = Promise.resolve();
    ctx.blockConcurrencyWhile(async () => {
      const db = doDb(ctx.storage);
      ctx.storage.transactionSync(() => migrate(db, MIGRATIONS)); // a half-applied migration is rolled back
      // MNP_STATUS_URL (a plain variable, not a secret) points at the Hub's status.json: the global off-switch
      this.app = createApp({ db, master: env.MNP_MASTER_SECRET, rail: railFromEnv(env) /* the real payment side only when ITS_BASE_URL, ITS_SITE and ITS_SITE_KEY are all set; otherwise the stub that refuses */, status: env.MNP_STATUS_URL ? urlStatus(env.MNP_STATUS_URL, { store: { get: () => ctx.storage.get('mnp_status'), set: (v) => ctx.storage.put('mnp_status', v) } }) : env.MNP_STATUS_OPTIONAL === '1' ? async () => ({ hub: { mode: 'on' } }) /* chosen on purpose: no global switch */ : async () => null /* no switch configured: changes stay shut */, requireRate: true, send: fetchSend(), mail: env.RESEND_API_KEY ? resendMailer(env.RESEND_API_KEY) : null /* no key: invoice e-mails are held, never sent */, publicUrl: env.MNP_PUBLIC_URL || undefined });
    });
  }
  fetch(request) {
    return this.app.fetch(request);
  }
  // Sends the invoice webhooks and e-mails that are due, for every tenant. Not run by the cron (the owner has not chosen that yet); POST /v1/admin/invoices/deliver does the same.
  async deliverInvoices() {
    const out = [];
    for (const t of await this.app.db.all('SELECT id FROM tenant')) out.push(await this.app.deliverInvoices(t.id));
    return out;
  }
  // PAY-FIX-1 (C1): the 5-minute cron's job inside the object: game notices (outbox drain) and the settle sweep, for every tenant.
  // Each run waits for the one before it to finish, so the drain never sends the same event twice at the same time.
  runScheduled() {
    const run = this.queue.then(() => runScheduledWork(this.app, { send: fetchSend() }));
    this.queue = run.catch(() => {});
    return run;
  }
  // PAY-FIX-1 (round 3 M-4): the 6-hourly job, the daily exchange-rate refresh. Queued behind the notices like every other run.
  runFx() {
    const run = this.queue.then(() => runFxRefresh(this.app));
    this.queue = run.catch(() => {});
    return run;
  }
}

export default {
  fetch(request, env) {
    // the chat files do not touch money or data, so they never reach the single-writer object
    return chatResponse(request) || env.MNP.get(env.MNP.idFromName('main')).fetch(request);
  },
  // PAY-FIX-1 (C1, C2, round 3 M-4): the cron trigger runs ONE job per cron string (src/scheduled.js cronJob):
  //  - "*/5 * * * *": the game notices and the settle sweep inside the Durable Object, then the IT Services credit sweep.
  //    While the global off-switch stops the notices, the IT Services sweep is skipped too. A tenant's kill switch does not skip it.
  //  - "0 */6 * * *": the exchange-rate refresh (refreshRates, which keeps one good rate per UTC day) inside the Durable Object.
  //  - any other cron string: nothing runs, and the log says so.
  // Logs hold counts and status codes only (no keys, no addresses).
  scheduled(event, env, ctx) {
    const job = cronJob(event.cron);
    if (job === 'fx') {
      ctx.waitUntil(env.MNP.get(env.MNP.idFromName('main')).runFx().then(
        (value) => console.log(JSON.stringify({ job: 'fx', ok: value?.ok === true, skipped: value?.skipped ?? null, results: value?.results ? Object.keys(value.results).length : null })),
        () => console.log(JSON.stringify({ job: 'fx', ok: false, error: 'failed' })),
      ));
      return;
    }
    if (job !== 'notices') {
      console.log(JSON.stringify({ job: 'unknown_cron', cron: String(event.cron) }));
      return;
    }
    ctx.waitUntil((async () => {
      // The notices first. Only the global off-switch skips the IT Services sweep (see itsSweepAllowed).
      const notices = await env.MNP.get(env.MNP.idFromName('main')).runScheduled().then((value) => ({ ok: true, value }), () => ({ ok: false }));
      // Only the global stop skips the IT Services sweep. A tenant's kill switch never does (round 4, M-MP-2).
      const its = (notices.ok && !itsSweepAllowed(notices.value)) ? { ok: false, reason: 'skipped_off_switch' } : await callItsCreditSweep(env).catch(() => ({ ok: false, reason: 'failed' }));
      console.log(JSON.stringify({
        job: 'scheduled',
        notices: notices.ok ? notices.value : { error: 'failed' },
        its_credit_sweep: its,
      }));
    })());
  },
};
