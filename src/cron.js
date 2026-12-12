// Cron job logic for the Moneypenny Worker (P04, 12 Dec 2026).
// Kept in its own file with no Cloudflare imports, so the tests can run it. worker.js scheduled() calls this.
// The cron runs the exchange-rate refresh ONLY. Invoice delivery stays manual (POST /v1/admin/invoices/deliver).
// Every job logs one line: ok true when it worked, ok false when it did not (including a refresh that returns { ok: false }).
export function runScheduled(env, ctx, log = (line) => console.log(line)) {
  const clean = (v) => String(v || 'error').replace(/[^A-Za-z0-9 _.:-]/g, '?').slice(0, 80);
  // Promise.resolve().then(...) turns a synchronous throw into a rejection, so it is logged too.
  const logged = (name, make) => Promise.resolve().then(make).then(
    (r) => log(JSON.stringify(r && r.ok === false ? { job: name, ok: false, error: clean(r.error) } : { job: name, ok: true })),
    (e) => log(JSON.stringify({ job: name, ok: false, error: clean(e && e.message) })),
  );
  // The stub lookup is inside the wrapper too, so even a failure there is logged as ok:false.
  ctx.waitUntil(logged('refreshFx', () => env.MNP.get(env.MNP.idFromName('main')).refreshFx()));
}
