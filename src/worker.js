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
import { refreshRates } from './fx.js';
import { chainSource, erApiSource, fawazSource } from './fx-sources.js';

export class MoneypennyDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.app = null;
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
  // Sends the invoice webhooks and e-mails that are due, for every tenant. Called by the Worker's scheduled() below.
  async deliverInvoices() {
    const out = [];
    for (const t of await this.app.db.all('SELECT id FROM tenant')) out.push(await this.app.deliverInvoices(t.id));
    return out;
  }
  // Pulls today's exchange rates from the real sources (first good answer wins) and stores them.
  // Why: before this, nothing in the code called the refresh, so rates went stale (the 4 Dec gap).
  async refreshFx() {
    return refreshRates(this.app.db, chainSource(erApiSource(), fawazSource()), Date.now());
  }
}

export default {
  fetch(request, env) {
    return env.MNP.get(env.MNP.idFromName('main')).fetch(request);
  },
  // Runs on the cron in wrangler.toml ([triggers], every 6 hours): invoice delivery and the exchange-rate refresh.
  // Each job logs its result or its error, so a failed run is visible in the Worker logs (it is not silent).
  scheduled(event, env, ctx) {
    const stub = env.MNP.get(env.MNP.idFromName('main'));
    const logged = (name, p) => p.then(
      // refreshRates reports a failed fetch as { ok: false } rather than throwing, so check that field too.
      (r) => console.log(JSON.stringify({ job: name, ok: !(r && r.ok === false) })),
      (e) => console.log(JSON.stringify({ job: name, ok: false, error: String((e && e.message) || 'error').slice(0, 120) })),
    );
    ctx.waitUntil(logged('deliverInvoices', stub.deliverInvoices()));
    ctx.waitUntil(logged('refreshFx', stub.refreshFx()));
  },
};
