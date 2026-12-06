# Knowledge: Corporate Moneypenny

For what the product is and how it is built, see README.md. For the live state and handover notes see STATE.md. For owner decisions see OWNER-DECISIONS.md.

## Version

- Live version: **0.4.1** (deployed 5 Dec 2026 IST, Worker version aacd1fab, code ead9d52). This is what `version.json` says.
- `package.json` is ahead at 0.5.0. Not yet deployed: 0.4.2 (returned credits last 365 days) and 0.5.0 (INR and US dollar pricing). `version.json` moves to the new number only in the PR that deploys it.
- Where the version lives: `version.json` at the repo root (product, version, releasedAt, releasedAtIST, commit, and a `changes` list). This product has no static site; the Worker serves the API only, so `version.json` is not served. Version history in words: `CHANGELOG.md`.

### How to bump (mandatory for every deployed change)

1. Choose the new number: MAJOR.MINOR.PATCH. PATCH for a fix, MINOR for a new feature, MAJOR for a change that breaks existing callers of the API.
2. In the same pull request, update all of these:
   - `package.json` `version`
   - `version.json`: new `version`, `releasedAt` (UTC), `releasedAtIST`, `commit`, and a new entry at the top of `changes`
   - `CHANGELOG.md`: new entry at the top, in plain words, dated in IST
   - this Version section
3. Never deploy without the bump. Version notes live only in this repo's own git.

## FX rates (27 Nov 2026, v0.2.0)
- Rate = USD/INR taken at 00:00 GMT, valid for that UTC day. Older than 24 h (from `fetched_at`) = stale: new INR orders get 503 `rate_stale`; USD still works. A rate fetched at exactly 00:00 therefore has no "fallback" window: it is fresh until midnight, then stale after 24 h.
- An order keeps its rate for `rate_lock_minutes` (120) even across midnight. A late payment is credited at the new rate. Margin 5% (`fx_margin_bps` 500).
- Sources in order: `er-api` (open.er-api.com, needs the attribution text `RATE_ATTRIBUTION` shown with prices), then `fawaz` (jsDelivr currency-api). Each source rejects a bad answer itself so the chain falls back; refreshRates still applies the INR band (10 to 500) and the 50% move guard.
- A stub rate (source `stub`) never prices INR orders: 503 `rate_source_not_configured`. Only for tests: `allowStubRate`.
- Nothing in the Worker calls `refreshRates` yet (no cron/scheduled handler exists). Rates must be fed by `node scripts/fx.js refresh` or a scheduled job added later; until then INR stays refused in production.
- Tests use fake fetch functions only (`test/fx-sources.test.js`); never the network.

## Returned credits (5 Dec 2026, v0.4.2)
- `refundOrder` (src/spend.js) sets a returned lot's end to `max(old end, endOfIstDayAfter(now, returned_expiry_days))`; `endOfIstDayAfter` (src/util.js) = 23:59:59.999 IST on the IST date of `now` plus N days. A lot with no end (null) stays null. Tests: `test/returned-expiry.test.js` (RX1-RX6).
- Lot ends are inclusive since 0.4.2: live while `expires_at >= now`, swept when `expires_at < now` (spend.js, wallet.js, convert.js, reconcile.js). So a returned lot is usable through 23:59:59.999 IST.
- Moneypenny is called live on https://moneypenny.raajat-agarwal.workers.dev (the custom domain gives server calls a Cloudflare 403). `wrangler.toml` must keep `workers_dev = true`; `test/wrangler-config.test.js` guards it.
- "Complete payment" = the hold is captured: capture refuses a hold whose cash part is not covered by a noted payment (422 `underpaid` / 402 `payment_not_verified`), so an unpaid or partly paid order can never be returned.
