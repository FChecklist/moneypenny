# Knowledge

## Receipts: GST line, US$, currency words; IT Services 409 in_progress (23 Dec 2026, v0.5.9, NOT deployed)
- Every receipt prints exactly "GST is not applicable" once (owner answer A on D-18), after "Balance due": `GST_LINE` in src/invoice/render.js. Payer-wording scans allow that exact sentence and nothing else with GST in it (test/payer-wording.test.js).
- Receipts read "US$" for US dollars (SYMBOL in src/invoice/render.js); API, database and Razorpay codes stay "USD".
- `issueInvoice` freezes `words: { currency_name, unit_label }` from the tenant settings into the snapshot; render.js `wordsOf(view)` reads them, falling back to "Credits" / "credits" for receipts issued before 0.5.9.
- `itServicesRail` (src/itservices-rail.js): `inProgress(status, data)` = 409 with error exactly "in_progress" is NOT permanent; the rail job retries it. Any other 409 is permanent (dead letter). IT Services must keep that exact answer for its claim-held case (WO-20).
- Invoices are never deleted or rewritten: triggers invoice_no_update / invoice_no_delete (migrations/0006_invoices.sql:45-46); guard test in test/invoice.test.js (S0294).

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

## Game pay spends one currency (6 Dec 2026, v0.5.1)
- A credit is valid only in the currency it was paid in. Every game-pay path (`quote`, `start`, `link` view, settle after an order) counts and spends only lots of the game's currency (`gamepay.js` passes it to `usableCredits` / `reserveItem`). A US$ credit never covers or pays an INR game, an INR credit never a US$ game; the game then stays unpaid and the normal buy step is offered. Tests CS9-CS12.

## US$ through the IT Services rail (7 Dec 2026, v0.5.2)
- `createOrder` in src/itservices-rail.js no longer refuses non-INR: IT Services 0.3.0 sells US$ packs (cents, no GST). The echo check (`its_amount_mismatch`) stays. 0.5.2 was live as Worker 8d40df9c-ee4f-4420-adfd-925666b8c4dc (rollback d72fc8e2-bf20-4525-94e3-0111ea2ed452 = 0.5.1) on 7 Dec 2026; it has since been superseded (0.5.3 = 643d82f3-af8c-4e86-b382-ba18d988be60, now LIVE 0.5.4 = Worker version 6e7d502f-af13-4870-a976-3b531c6855d8, status corrected 7 Dec 2026). /health shows no version field, so the live version is known only from deploy records, not from outside. US$ was broken on live before 0.5.1 as well (0.5.0 and 0.5.1 carried the same throw).

## game_pay/start currency (8 Dec 2026, v0.5.5)
- `gameStart` refuses a currency other than INR or USD (400 `bad_currency`, same as quote) before any write; a replay for an already paid game of the same person and item still returns it. Tests: `test/start-currency.test.js`. Not deployed when written.
