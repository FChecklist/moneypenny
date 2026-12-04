// Delivery of an invoice, after it is made: (a) to the product by signed webhook, (b) to the person by e-mail from THAT
// product's own brand mailbox. Both go through invoice_delivery rows (an outbox): retried with back-off, never lost.
// The network calls happen outside the database transaction.
import { hmacHex, MIN, DAY } from '../util.js';
import { audit } from '../audit.js';
import { webhookSecret } from '../outbox.js';
import { productRow } from './products.js';
import { invoiceView, invoiceSummary } from './engine.js';
import { renderHtml, renderText, emailSubject } from './render.js';

const MAX_ATTEMPTS = 10;
const LEASE = 10 * MIN; // a row being sent is invisible to a second run for this long

/** How long a signed invoice link works: 30 days from the moment it is issued. Every pull answer and every e-mail carries a fresh one. */
export const VIEW_TTL = 30 * DAY;

/** The expiry written in a link: whole seconds since 1970. */
export const viewExp = (nowMs, ttl = VIEW_TTL) => Math.floor((nowMs + ttl) / 1000);

/** The signature in an invoice link: only Moneypenny can make it (HMAC of the invoice id AND the expiry, with the master secret). */
export const viewSig = async (master, id, exp) => (await hmacHex(master, `mnp-inv-view:${id}:${exp}`)).slice(0, 32);
/** A link with a given expiry (seconds). */
export const viewUrlAt = async (base, master, id, exp) => `${String(base).replace(/\/$/, '')}/inv/${id}?e=${exp}&s=${await viewSig(master, id, exp)}`;
/** A fresh link, good for VIEW_TTL from nowMs. */
export const viewUrl = (base, master, id, nowMs) => viewUrlAt(base, master, id, viewExp(nowMs));

/** E-mail through Resend, the same provider and call IT Services uses (api.resend.com/emails). The caller chooses From; this never does. */
export function resendMailer(apiKey, fetchFn = globalThis.fetch) {
  return {
    name: 'resend',
    async send(m) {
      const r = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: m.from, to: m.to, subject: m.subject, text: m.text, html: m.html, headers: m.headers }),
      });
      if (!r.ok) throw new Error(`mail refused ${r.status}`);
      return { ok: true };
    },
  };
}

/** The signed-webhook sender used by the Worker (a test passes its own). */
export const fetchSend = (fetchFn = globalThis.fetch) => (url, { headers, body }) => fetchFn(url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(8000) });

const safeErr = (e) => String((e && e.message) || e || 'error').replace(/[^A-Za-z0-9 _.:-]/g, '?').slice(0, 120);

/** The webhook body for one delivery: the invoice, its statement, and (for a credits_applied event) the MPC transaction. */
export async function webhookPayload(ctx, d, base, master) {
  const inv = await ctx.db.first('SELECT * FROM invoice WHERE id = ?', d.invoice_id);
  const view = await invoiceView(ctx, inv);
  const data = { invoice: view, summary: invoiceSummary(inv), view_url: await viewUrl(base, master, inv.id, ctx.now()) };
  if (d.event === 'invoice.credits_applied') data.mpc_txn_id = d.ref;
  return { id: d.id, type: d.event, created_at: d.created_at, data };
}

/**
 * Sends what is due for one tenant. app = { db, now, master, publicUrl, send, mail }.
 *   webhook rows go to every active webhook address of THAT product (never to another product's)
 *   e-mail rows go out from the product's own mailbox only; a mailbox that is not set up, or no mail sender, holds the row (logged)
 */
export async function deliverInvoices(app, tenantId, { limit = 25 } = {}) {
  const { db, now, master } = app;
  // 1) claim the due rows (lease), read what is needed to send
  const work = await db.tx(async (t) => {
    const ctx = { db: t, tenantId, now, master, actor: 'invoice-delivery', callerType: 'system', _settings: null };
    const due = await t.all("SELECT * FROM invoice_delivery WHERE tenant_id = ? AND status IN ('pending','held') AND next_at <= ? ORDER BY created_at LIMIT ?", tenantId, now(), limit);
    const out = [];
    for (const d of due) {
      await t.run('UPDATE invoice_delivery SET next_at = ? WHERE id = ?', now() + LEASE, d.id);
      const inv = await t.first('SELECT * FROM invoice WHERE id = ?', d.invoice_id);
      const view = await invoiceView(ctx, inv);
      const link = await viewUrl(app.publicUrl, master, inv.id, now());
      const eps = d.channel === 'webhook' ? await t.all("SELECT id, url FROM webhook_endpoint WHERE tenant_id = ? AND status = 'active' AND product = ?", tenantId, d.product) : [];
      const payload = d.channel === 'webhook' ? await webhookPayload(ctx, d, app.publicUrl, master) : null;
      const secrets = Object.fromEntries(await Promise.all(eps.map(async (e) => [e.id, await webhookSecret(master, e.id)])));
      out.push({ d, inv, view, link, eps, payload, secrets });
    }
    return out;
  });

  // 2) the network calls, outside any transaction
  const done = [];
  for (const w of work) {
    const { d } = w;
    let status = 'sent', err = null, from = null, hold = false;
    if (d.channel === 'webhook') {
      if (!app.send) { status = 'pending'; err = 'no_webhook_sender'; hold = true; }
      else if (!w.eps.length) { status = 'pending'; err = 'no_webhook_for_product'; hold = true; } // nowhere to send yet: kept, the product can still pull
      else {
        const body = JSON.stringify(w.payload);
        for (const ep of w.eps) {
          const ts = String(now());
          const sig = await hmacHex(w.secrets[ep.id], `${ts}.${body}`);
          try {
            const r = await app.send(ep.url, { headers: { 'content-type': 'application/json', 'x-mnp-event-id': d.id, 'x-mnp-timestamp': ts, 'x-mnp-signature': sig }, body });
            if (r.status < 200 || r.status >= 300) throw new Error(`status ${r.status}`);
          } catch (e) { status = 'retry'; err = safeErr(e); }
        }
      }
    } else {
      const row = productRow(w.d.product);
      if (!row || !row.mailbox || !row.mailReady) { status = 'held'; err = 'mailbox_not_set_up'; hold = true; } // never from another brand's address
      else if (!app.mail) { status = 'held'; err = 'no_mail_sender'; hold = true; }
      else {
        from = `${row.name} <${row.mailbox}>`;
        try {
          await app.mail.send({ from, to: [d.to_addr], subject: emailSubject(w.view), text: renderText(w.view, { link: w.link }), html: renderHtml(w.view, { mode: 'email', link: w.link }), headers: { 'Auto-Submitted': 'auto-generated' } });
        } catch (e) { status = 'retry'; err = safeErr(e); }
      }
    }
    done.push({ ...w, status, err, from, hold });
  }

  // 3) write the results
  const result = await db.tx(async (t) => {
    const ctx = { db: t, tenantId, now, master, actor: 'invoice-delivery', callerType: 'system', _settings: null };
    let sent = 0, held = 0, retry = 0, failed = 0;
    for (const x of done) {
      const { d } = x;
      if (x.status === 'sent') {
        await t.run("UPDATE invoice_delivery SET status = 'sent', attempts = attempts + 1, sent_at = ?, last_error = NULL, from_addr = COALESCE(?, from_addr), next_at = ? WHERE id = ?", now(), x.from, now(), d.id);
        sent++;
      } else if (x.hold) {
        // waiting for something a person must set up: looked at again in an hour, no attempt is used up
        const first = d.last_error !== x.err;
        await t.run('UPDATE invoice_delivery SET status = ?, last_error = ?, next_at = ? WHERE id = ?', x.status === 'held' ? 'held' : 'pending', x.err, now() + 60 * MIN, d.id);
        if (first && d.channel === 'email') await audit(ctx, 'invoice.mail_held', { invoice_id: d.invoice_id, product: d.product, reason: x.err });
        held++;
      } else {
        const attempts = d.attempts + 1;
        const dead = attempts >= MAX_ATTEMPTS;
        await t.run('UPDATE invoice_delivery SET status = ?, attempts = ?, last_error = ?, next_at = ? WHERE id = ?', dead ? 'failed' : 'pending', attempts, x.err, now() + Math.min(2 ** attempts, 360) * MIN, d.id);
        if (dead) { await audit(ctx, 'invoice.delivery_failed', { invoice_id: d.invoice_id, channel: d.channel, error: x.err }); failed++; } else retry++;
      }
    }
    return { due: done.length, sent, held, retry, failed };
  });
  return result;
}

/** Puts failed deliveries back in the queue (after a person fixed the cause). */
export async function requeueFailed(ctx) {
  const r = await ctx.db.run("UPDATE invoice_delivery SET status = 'pending', attempts = 0, next_at = ?, last_error = NULL WHERE tenant_id = ? AND status = 'failed'", ctx.now(), ctx.tenantId);
  return { requeued: r.changes };
}

