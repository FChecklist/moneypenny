// Worker entry. All money requests go to ONE Durable Object (single writer, SQLite inside, atomic per request).
// NOT deployed in Phase 0. Needs the Cloudflare runtime ('cloudflare:workers'), so it is not imported by tests;
// the adapter it uses (do.js) is tested against a stand-in storage in test/do.test.js.
import { DurableObject } from 'cloudflare:workers';
import { railFromEnv } from './itservices-rail.js';
import { createApp } from './api.js';
import { doDb } from './do.js';
import { migrateFiles as migrate } from './migrate.js';
import { MIGRATIONS } from './migrations.gen.js';
import { urlStatus } from './status.js';
import { resendMailer, fetchSend } from './invoice/delivery.js';
import { runScheduledWork, callItsCreditSweep } from './scheduled.js';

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
}

export default {
  fetch(request, env) {
    return env.MNP.get(env.MNP.idFromName('main')).fetch(request);
  },
  // PAY-FIX-1 (C1, C2): the cron trigger (wrangler.toml [triggers], every 5 minutes) runs two independent jobs.
  // 1) inside the Durable Object: the game notices and the settle sweep (src/scheduled.js runScheduledWork).
  // 2) IT Services' credit outbox: asks /api/pay/credit-outbox-run on IT Services to deliver captured credit payments it has not delivered yet.
  // One job failing never stops the other. Logs hold counts and status codes only (no keys, no addresses).
  scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      // The notices first. If the off-switch stopped them (skipped), the IT Services sweep is stopped too (MJ-1).
      const notices = await env.MNP.get(env.MNP.idFromName('main')).runScheduled().then((value) => ({ ok: true, value }), () => ({ ok: false }));
      const skipped = notices.ok && notices.value.skipped;
      const its = skipped ? { ok: false, reason: 'skipped_off_switch' } : await callItsCreditSweep(env).catch(() => ({ ok: false, reason: 'failed' }));
      console.log(JSON.stringify({
        job: 'scheduled',
        notices: notices.ok ? notices.value : { error: 'failed' },
        its_credit_sweep: its,
      }));
    })());
  },
};
