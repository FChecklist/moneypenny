// Cron job logic for the Moneypenny Worker (P04, 12 Dec 2026).
// Kept in its own file with no Cloudflare imports, so the tests can run it. worker.js scheduled() calls this.
// The cron runs the exchange-rate refresh ONLY. Invoice delivery stays manual (POST /v1/admin/invoices/deliver).
// Every job logs one line: ok true when it worked, ok false when it did not (including a refresh that returns { ok: false }).
export function runScheduled(env, ctx, log = (line) => console.log(line)) {
  const stub = env.MNP.get(env.MNP.idFromName('main'));
  const logged = (name, p) => p.then(
    (r) => log(JSON.stringify({ job: name, ok: !(r && r.ok === false) })),
    (e) => log(JSON.stringify({ job: name, ok: false, error: String((e && e.message) || 'error').replace(/[^A-Za-z0-9 _.:-]/g, '?').slice(0, 80) })),
  );
  ctx.waitUntil(logged('refreshFx', stub.refreshFx()));
}
