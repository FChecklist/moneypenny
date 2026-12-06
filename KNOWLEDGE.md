# Knowledge: Corporate Moneypenny

For going live (the flag rule, what is open before customers, rollback, daily checks) see `docs/GO-LIVE.md`; for the exact payment wiring, secret names, deploy order and the ₹1 test see `docs/GO-LIVE-PAID-PATH.md`. For what the product is and how it is built, see README.md. For the live state and handover notes see STATE.md. For owner decisions see OWNER-DECISIONS.md.

## Version

- Live version: **0.4.1** (paid path live since 5 Dec 2026 per `STATE.md`; not re-checked against the live Worker by the 0.6.0 change).
- Prepared, not deployed: **0.6.0** (6 Dec 2026). On master: 0.4.2 (returned credits) and 0.5.0 (INR and US$). 0.6.0 adds the go-live preparation on top. `package.json` and `version.json` say 0.6.0; `version.json` has `status: "prepared, not deployed"`, `releasedAt: null` and `commit: null` until the deploy, when they are set to the deployed code SHA and time and `status` becomes `deployed`.
- Where the version lives: `version.json` at the repo root (product, version, releasedAt, releasedAtIST, commit, and a `changes` list). The Worker serves the API only, so `version.json` is not served. Version history in words: `CHANGELOG.md`.

### How to bump (mandatory for every deployed change)

1. Choose the new number: MAJOR.MINOR.PATCH. PATCH for a fix, MINOR for a new feature, MAJOR for a change that breaks existing callers of the API.
2. In the same pull request, update all of these:
   - `package.json` `version`
   - `version.json`: new `version`, `releasedAt` (UTC), `releasedAtIST`, `commit`, and a new entry at the top of `changes`
   - `CHANGELOG.md`: new entry at the top, in plain words, dated in IST
   - this Version section
3. Never deploy without the bump. Version notes live only in this repo's own git.

## Go-live knowledge (0.6.0)

- Payment chain: game -> `console.corporatetambola.com` -> Moneypenny -> IT Services (Pages + D1) -> Razorpay. One payee (IT Services), one gateway (Razorpay) in every text. Moneypenny never moves money. Exact wiring: `docs/GO-LIVE-PAID-PATH.md`.
- The Worker takes its rail from `railFromEnv` (`src/worker.js`): the real IT Services rail only when `ITS_BASE_URL`, `ITS_SITE` and `ITS_SITE_KEY` are all set, otherwise the one that refuses. A real adapter must pass `railContract` (`src/rail.js`); test G22 runs it for the IT Services adapter.
- Flags `PAY_VIA_MONEYPENNY` and `PAY_VIA_CONSOLE` live in the game and console projects, not here, and their state is not visible from this repo. No customer is sent to pay until the two gates are closed and a ₹1 test has passed on the exact live code (`docs/GO-LIVE.md` sections 3 and 6). Never turn a flag ON for everyone to run the test.
- Two known limits are gates before customer traffic, not before the owner's test: the payment-side call inside the database transaction (freezes the lock for up to 4 s per call; the admin sweep can chain 25 such calls, about 100 s; move it to the outbox after commit) and the name-only webhook address check. Nothing schedules the sweep, rate refresh, outbox run or event sending.
- Rollback for "paid, no credits": repeat `rail/confirm` (or `game_pay/payment_confirmed`) with the order id and payment id. `credit_purchase` for INR needs a current rate and answers `rate_stale` without one. A pause also refuses payment confirmations (503), so IT Services retries. Moneypenny's own brakes: no rail wired, Hub status switch, tenant `kill_switch`, key revoke, and the IT Services site row set inactive.
- Key secrets are derived from `MNP_MASTER_SECRET`: changing it kills every key. Names of secrets only, never values, in docs, tickets, chat and logs.
- Safety rules that are watched by tests: run `npm run guards` (about two minutes). It must say "None are unwatched." It covers the listed guards only, not every check in the code. **Known unwatched, on purpose:** two checks in `src/spend.js` (a refund asking for more than is left on the hold; release of a captured hold). Removing either breaks no test, but no extra money can leave because the later checks stop it.
- A forged call is refused before it reaches the single writer (`precheckSignature`, `src/auth.js`). Logs go through `redact` (`src/util.js`), best effort, first 2000 characters only.
- Open: owner-only gate and flag readings (not visible here), console permanent store and 2-minute job, scheduling, USD on IT Services, Moneypenny Chat (does not exist in this repo), owner decisions in `OWNER-DECISIONS.md`.
- Test fixtures use `example.com` addresses only for new tests; older tests use `x.com` placeholders that never leave the test run.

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
