# Changelog

## 0.5.6 - 2026-12-18 (PAY-FIX-1: scheduled game notices and credit sweep, key product binding, key tenant rule; NOT deployed)
Plain words: the "game is paid" notice to the console was never sent by a scheduler, and nothing ran the IT Services credit sweep on a timer. This version adds one 5-minute cron trigger that runs both. Two key rules are also tightened.
- C1, `src/worker.js` `scheduled()` and `src/scheduled.js` `runScheduledWork`: every 5 minutes the outbox drain (sends the due events, including the `game.paid` notice) and the same admin sweep the admin route runs, for every tenant. Each notice is sent once; a second run sends nothing. A failed send stays pending and is tried again after back-off. Runs are queued inside the Durable Object so two runs never overlap.
- C2, `src/scheduled.js` `callItsCreditSweep`: the same cron asks IT Services to deliver captured credit payments it has not delivered yet (`POST /api/pay/credit-outbox-run` on IT Services, header `x-reconcile-key`). Only a 200 answer with `ok: true` counts as success. Without `ITS_BASE_URL` and `RECONCILE_KEY` on this Worker, the call does nothing and the log says `not_configured`.
- Invoice e-mail delivery is NOT started by the cron: `scheduled()` no longer calls `deliverInvoices()`. The admin route still does it.
- M1, `src/api.js` and `src/auth.js`: a key bound to a product is refused with 403 `product_mismatch` when a request names another product (body `product`, or query `product` on GET routes). Names that resolve to the same product (aliases in `src/invoice/products.js`) are the same product. Unbound keys are not checked, as before. No data migration is needed; a key bound to a name the product table does not know is compared as typed.
- M2, `src/api.js` `issue_key`: without `tenant_id`, a key is issued only when there is exactly one tenant; with more than one tenant the answer is 400 `tenant_required`. A single-tenant deploy behaves as before.
- C4 (server side, no code change): a retried `game_pay/start` reuses the pending purchase order, so a retry does not open a second credit order (test C4-1). The console wording fix is in `corporate-console`.
- Contract: `contract/v1/openapi.json` regenerated (adds error codes `product_mismatch`, `tenant_required`).
- Owner action needed before the IT Services half works: set secret `RECONCILE_KEY` on the Worker `moneypenny` to the same value as on IT Services (value not written here). UNVERIFIED: whether it is set.
- Tests: `test/payfix1-scheduled.test.js` (C1-1 to C1-5, C2-1 to C2-4), `test/payfix1-keys.test.js` (M1-1 to M1-4, M2-1 to M2-3), `test/payfix1-retry.test.js` (C4-1). On the 0.5.5 code: M1-1, M1-2 and M2-1 fail; `payfix1-scheduled.test.js` does not load at all (module missing), so it fails as a whole, not test by test; M1-3, M1-4, M2-2, M2-3 and C4-1 pass on 0.5.5 as controls.
- Failing on master before this change and not changed here: `test/rupee.test.js` (RS3) and the secret-scan test in `test/convert-widget.test.js`, both because `docs/TESTING-HISTORY.md` contains a rupee amount in the form this test forbids, and a long hex string.
- Not covered: the Worker `scheduled()` entry point runs only on Cloudflare (not run here); no live check that the trigger fires; whether the IT Services side has any other scheduler; the Hub off-switch is not applied to the cron work; no deploy; no payment call.

## 0.5.5 - 2026-12-08 (game_pay/start refuses an unsupported currency; audit defect D4; NOT deployed)
`POST /v1/game_pay/start` with a currency other than INR or USD answered 200, parked the game in `review` and emitted `game_pay.needs_review`. It now answers the same 400 `bad_currency` as `game_pay/quote`, before any account, game, order or event is written.
- `src/gamepay.js` `gameStart` only. Unchanged: INR, USD, no currency (or null) = base currency; lower case was never accepted (before: parked in review; now: 400); asking again about an already paid game still returns it.
- Tests: `test/start-currency.test.js` (SC1-SC4; SC1, SC2 and the last check of SC4 fail on 0.5.4).

## 0.5.4 - 2026-12-07 (code default of refund_money_enabled is now 0; live unchanged; LIVE 7 Dec 2026: Worker version `6e7d502f-af13-4870-a976-3b531c6855d8`, rollback `643d82f3-af8c-4e86-b382-ba18d988be60` = 0.5.3; commit `ab16b62`, PR 13 merge `eb7af87`)
Owner decision: money refunds are off unless the owner switches them on. The live tenant has had `refund_money_enabled` = 0 since 7 Dec 2026, so live behaviour does not change; this makes the shipped default match (a tenant created from now on starts with money refunds off).
- `src/settings.js`: `refund_money_enabled` default 1 -> 0. `RULES.md` row updated to match. Nothing else changed.
- Money refund of a purchase on a default tenant: 403 `refunds_off`. Cancelling a paid order back into credits (`type: order`) is a separate path and still works. The owner can still switch money refunds on with `PUT /v1/admin/settings`.
- Tests: `test/refund-default-off.test.js` (RF1-RF4, all red with the old default). `test/helpers.js` `setup()` switches the setting on for the existing refund tests (`refundsOn: false` keeps the shipped default).

## 0.5.3 - 2026-12-07 (wording: payers read US$, not the code USD; LIVE 7 Dec 2026 11:05 UTC: Worker version `643d82f3-af8c-4e86-b382-ba18d988be60`, rollback `8d40df9c` = 0.5.2; superseded live by 0.5.4)
Owner rule: user-facing text says `US$`. Four payer-facing messages said "pay in USD" (the stale exchange-rate and rate-source errors): `src/gamepay.js:344`, `src/gate.js:115-116`, `src/spend.js:76`. Now "pay in US$". Not changed on purpose: currency codes, API fields, the bad_currency catalogue text, the Razorpay payload, and the foreign invoice currency line (`src/invoice/render.js`, owner has not decided).
- Tests: `test/usd-wording.test.js` (2 tests, both fail on 0.5.2 source).

## 0.5.2 - 2026-12-07 (US$ orders go through the IT Services rail; bug R25; LIVE 7 Dec 2026: Worker version `8d40df9c-ee4f-4420-adfd-925666b8c4dc`, rollback `d72fc8e2` = 0.5.1; superseded live by 0.5.3)
Bug R25: `src/itservices-rail.js` `createOrder` threw `its_inr_only` for any non-INR order before calling IT Services, so every US$ payment console -> Moneypenny -> IT Services -> Razorpay failed (console showed 'Payment is not available just now'). IT Services 0.3.0 sells US$ packs (cents, no GST). The guard is removed; the check that the amount and currency IT Services echoes equal what was asked (`its_amount_mismatch`) stays.
- Tests: `test/itservices-contract.test.js` IC6 (US$ pack order accepted, cents, currency USD; wrong US$ price refused) and IC6b (echoed amount or currency differs -> failed, no payframe); `test/fake-itservices.js` now holds IT Services 0.3.0's US$ pack list.

## 0.5.1 - 2026-12-06 (game-pay spends only credits of the game's own currency; UAT money fix F1; LIVE 6 Dec 2026 18:06 IST: Worker version `d72fc8e2-bf20-4525-94e3-0111ea2ed452`, rollback `2ef05323` = 0.5.0; PR 10, commit `3571c64` (status corrected 7 Dec 2026); this heading used to say not deployed)
Bug (UAT trace money-oddities-trace F1): the 0.5.0 currency rule was applied in `reserve` but not in the game-pay code, so a US$ credit covered, quoted as enough and PAID an INR game (and an INR credit a US$ game); a pay link said `nothing_due` for a game a US$ credit could not legally pay.
- `src/gamepay.js`: `usableCredits(..., cur)` in `openOrder`, `gameQuote` and `linkInfo`; `trySettle` takes `currency` and passes it to `reserveItem` (`gameStart` passes the request currency, `settleForOrder` the order currency; `settleOpen` and any other caller fall back to the game's latest paid order currency, else the base currency INR). A credit is valid only in its own currency (365 days); never converted.
- No change to prices, fx, the quote endpoint shape, ledger shapes or webhook code.
- Tests: `test/currency-spend.test.js` CS9-CS12 (CS7/CS8 already existed): US$43 credit + INR game stays unpaid with the USD lot untouched; INR credit + INR game paid; mirrors for US$. `GQ2` and `GL3` (`test/gamepay.test.js`) encoded the bug and now expect a US$ credit NOT to cover an INR game (and the INR credit to); the other game-pay tests buy INR credits (`buyInr`) for their INR games.

## 0.5.0 - 2026-12-06 (INR and US$ from one price table; LIVE 6 Dec 2026 01:19 IST: Worker version `2ef05323`, rollback `d4cfe90a` = 0.4.2; PR 8 head `be79316` (status corrected 7 Dec 2026); this heading used to say not deployed)
Owner decisions 6 Dec 2026: Bingo, Housie and Lucky Draw are priced in INR (India) and US$ (rest of world); the one price list is housie common.js `TB.PACKS`; no fx for amounts; refunds return in the currency paid.
- `USD_PACKS` (src/settings.js): the fixed US$ price in cents of the eight table packs (3,400 credits = US$34 ... 42,100 = US$421). `priceMinor` uses it for USD, so a US$ pack is never priced from the exchange rate and a USD order works while the rate is stale. A USD pack order is stored with `fixed_price = 1`.
- `GET /v1/game_pay/quote` reads `currency` (INR or USD, else 400 `bad_currency`); `to_buy` is priced in that currency.
- Credits keep the currency they were paid in: a returned (reinstated) lot and its ledger entry carry the source lot's currency; `returned_lots[].currency` in the refund answer.
- `GET /v1/balance` adds `by_currency` (credits per currency; a paid lot with no currency counts as INR; currency-free bonus under `none`).
- Pay links keep the host's currency (BOSS ruling 6 Dec 2026): `POST /v1/game_pay/link` takes `currency` (INR/USD, else 400), stored on the link; `GET /v1/game_pay/link` uses it when no `currency` is asked. Migration 0007_paylink_currency.sql (one nullable column); lot.currency and entry.currency already existed.
- Tests: `test/currency.test.js` (C1-C5).
Fix round 1 (audit 0.5.0-B FAIL steps 3 and 8 on 1643157):
- Credits pay only an order in their own currency: `reserve` uses only lots whose currency equals the order currency (INR or USD); a paid lot (bought, commission) with no currency is legacy and counts as INR; a bonus lot with no currency was never paid in any currency and stays usable for either (within the bonus share, as before). Short of that currency = the usual cash-due answer; never the other currency, never converted. `reserve_item` takes an optional `currency` and then uses only that currency's credits (402 `insufficient_credits` if short); without it a price-list spend stays credit-only as before. Returned credits keep the source lot's currency and the 365-day end.
- Tests: `test/currency-spend.test.js` (CS1-CS7), each seen red with its filter removed. `test/fx.test.js` hold-rate test now buys INR credits for its INR order (it had paid an INR order from US$ credits).
Fix round 2 (audit 0.5.0-A2 FAIL M1 on cd4d442): `POST /v1/game_pay/link/start` opens the order in the pay link's stored currency, so the order matches the amount the payee was shown; a different `currency` in the request is refused (400 `bad_currency`), on start and on `GET /v1/game_pay/link`; a legacy link (no stored currency) keeps the old INR base behaviour. Test C6.

## 0.4.2 - 2026-12-05 (returned credits last 365 days to the end of the day, India time; LIVE 5 Dec 2026: Worker version `d4cfe90a`, rollback `aacd1fab`, branch mnp-returned-credit-365 commit `393e466` (status corrected 7 Dec 2026); this heading used to say not deployed)
Owner ruling 5 Dec 2026 (quoted): "the refund is also in moneypenny games credits valid for 365 days and will expire at the end of the 365th day"; "365 days is from the cancellation date only if complete payment was done"; "no refund applicable if payment not done".
- `POST /v1/refund` `type:"order"`: credits given back for a cancelled, fully paid order are now valid to 23:59:59.999 IST (UTC+5:30) on day 365 counted from the India-time date of the return (the cancellation date). Was: the old end, or at least 30 days from the return. A returned lot is never made shorter than the lot it came from (the later end wins; no end stays no end).
- New setting `returned_expiry_days` (365, 1 to 3650). `reinstate_min_days` is no longer read (kept in the schema, marked superseded, so a tenant that stored it is not refused).
- Unchanged and now tested: an order whose hold was not captured (never captured, or cash part only partly paid) gets 409 `hold_not_captured` and nothing back; a second return gets 409 `nothing_to_return`; a replay with the same Idempotency-Key gives the first answer.
- Contract: `/v1/refund` description and the `hold_not_captured` error code (regenerated `contract/v1/openapi.json`). RULES.md, API.md, OWNER-DECISIONS.md, KNOWLEDGE.md, GO-LIVE-PAID-PATH.md section 9.
- No migration. Bought, bonus and commission lot ends are not changed (they still end at the exact moment, not the end of the day; open for the owner).
- Tests: 7 new (`test/returned-expiry.test.js`, RX1 x3, RX2-RX5).
Fix round 1 (audits 0.4.2-A PASS, 0.4.2-B FAIL on 2df3c7b):
- H1: `wrangler.toml` now says `workers_dev = true` (was false). The console and IT Services call the live workers.dev address (the custom domain answers server calls with a 403); a `wrangler deploy` with false would have switched that address off, and a version rollback does not switch it back. Guard test `test/wrangler-config.test.js` (WR1, WR2). Deploy steps rewritten (docs/GO-LIVE-PAID-PATH.md section 10).
- L1: the `/v1/refund` order answer adds `expires_at` (earliest end among the lots given back, inclusive; null if none ends) and `returned_lots` (`lot_id, bucket, credits, expires_at`), so the console can store the per-game valid-until date. New contract example `refund_order`; contract test checks it.
- A-L1: a lot is now usable through its `expires_at` millisecond (inclusive) everywhere: reads use `expires_at >= now`, the sweep ends lots with `expires_at < now`. So returned credits really are usable at 23:59:59.999 IST. Test RX6. (Bought, bonus and commission lots move by the same 1 ms.)
- Stale docs fixed: OWNER-DECISIONS (30-day line), README (30-day line), STATE (0.4.1 live, 0.4.2 line), the 0.4.1 release record (steps 9 and 10 done 5 Dec, ₹1 test PASS).
- Fixed: the 0.4.1 release record (f5b33ea) wrote the letters-before-a-number form for the ₹1 test, which failed the rupee guard RS3; now the rupee sign. Whole suite 405 on node and on the Durable Object adapter.

## 0.4.1 - 2026-12-04 (paid path fix round 2; deployed 5 Dec 2026: Worker version `a635e129`, rollback `8893855d`, commit `7936165`)
Release record (added 5 Dec 2026):
- Audits: OnePlus mnp2-A PASS and mnp2-B PASS on 7936165 (earlier round: mnp-A FAIL, mnp-B PASS on fac93b8; invoice engine mnpinv-A/B FAIL on e14a87c, fixed in 1a1cec7). Reports kept in ops-register audit-reports/2026-12-05/.
- Deployed dark 5 Dec (go-live steps 1-5): Worker version a635e129 with the Hub off-switch (511142a); rollback 8893855d.
- Rail on 5 Dec about 09:00 IST (steps 6-8): IT Services call-back purchase key mk_ef5c5a1fbb9743bdbe; IT Services redeployed as f692dde1 (rollback 681d0fae); site key set; ITS_BASE_URL and ITS_SITE in ead9d52; Worker version aacd1fab (rollback a635e129). /health: rail ok true.
- Steps 9 (scheduler) and 10 (owner ₹1 test) done 5 Dec 2026; the ₹1 test PASS about 10:00 IST (ops-register NOW.md, dossier moneypenny-credits.md). The workers.dev address was switched on outside the repo the same day.

- Every amount a payer or the owner can read now uses the rupee sign with Indian grouping (`₹2,39,900`), never a letter abbreviation before a number: the game pay quote and pay link (`amount_text`), the quote's `display_text`, the settings table, the docs, STATE, README and the contract. One formatter, `fmtInr` in `src/settings.js`, needs no locale data. A test (`test/rupee.test.js`) reads every shipped file and fails if the old text comes back.
- The owner's ₹1 test now works as documented: a new setting `inr_test_pack` (null by default) takes exactly one pack priced exactly 100 paise, for example `{"100":100}`. It sits next to the real list only while set, a real pack of the same size wins, and `inr_packs` still refuses a price below 40 paise a credit. The real price table is not changed. `scripts/call.js` and `docs/GO-LIVE-PAID-PATH.md` section 7 use it, with the matching `CREDIT_PACKS` `{"100":100}` on IT Services.
- `wrangler.toml` comment no longer names a plan; the README line, the API summary and the code comment about the hand-given bonus no longer use that word either.
- Guards for what the audits found unguarded: the IT Services ping in `/health` (a ping that answers badly now fails a test even if the key would be accepted, IC25), and the invoice lookup on a second confirmation (the same invoice id and number come back, IC26).
- RULES.md: `fx_max_age_hours` shows 24, as the code has it; the new setting is listed.
- Tests: 8 new (RS1-RS4, IC24-IC26, and the rewritten IC22); whole suite 398.

## 0.4.0 - 2026-12-04 (the paid path: game pay chain merged with the invoice engine; not deployed on its own, its code is live inside the 0.4.1 deploy `a635e129` of 5 Dec 2026 (status corrected 7 Dec 2026))
- Merged branch `game-pay-chain` (IT Services rail adapter, per-game pay chain: quote, start, confirm, signed `payment_confirmed`, status, pay link, migration `0005_game_pay.sql`, signed `game.paid` event) into the invoice-engine line (payee fixes, price-block FX, invoice engine). Both kept; conflicts explained in ../REPORT.md. The migration keeps its audited file name, so a database that already ran it (or that ran `0005_fx_max_age_24h.sql` without it) applies only what is missing.
- The Worker now picks the real IT Services rail when `ITS_BASE_URL`, `ITS_SITE` and `ITS_SITE_KEY` are all set (`railFromEnv`); with any of them missing it keeps the rail that refuses.
- Rail matches the live IT Services 0.2.2 exactly: `POST /api/pay/credit-order` with header `x-site-key` and body `{ site, payment_ref (our order id), mp_order_ref, credits, amount_minor, currency: "INR", payer_email, game_id? }`; verify through `/api/pay/credit-verify`. IT Services calls back `POST /v1/game_pay/payment_confirmed` (purchase key, `Idempotency-Key: pay:<path>:<payment id>`); `paid_at` (epoch ms) is used for the invoice date when it is sent.
- A refusal that cannot change by asking again (401 wrong key or site, 400 pack not on IT Services' price list or wrong amount, 409, USD, an answer with a different amount) fails the order at once and lists it among the dead letters. Network errors and 5xx still wait and retry.
- An order made for a game now carries the game's product and game id, so its invoice is issued at confirm instead of waiting for a person (`invoice_pending`).
- `GET /health`: `rail.ok` is true only when the rail is configured AND IT Services answers its ping AND accepts the site key (an order for 0 credits that is refused after the key check; nothing is created). The answer is remembered 30 seconds. A deployed service never reports the stub or the refusing rail as working.
- `scripts/call.js`: one signed call to a deployed Moneypenny with a key the owner holds (settings, catalogue, game start). Key read from the environment, never printed.
- `docs/GO-LIVE-PAID-PATH.md`: secret names on both sides and which must match, site registration, deploy order, rollback, the ₹1 test.
- Tests: 23 new (`test/itservices-contract.test.js`) against a stand-in built from the live IT Services rules (`test/fake-itservices.js`); whole suite 391 on node and on the Durable Object adapter.

## 0.3.1 - 2026-12-04 (invoice engine fix round 2, not deployed on its own; its code is in the 0.4.1 line that is live (status corrected 7 Dec 2026))
- Signed invoice view link now expires: the expiry (default 30 days) is inside the signed data and in the URL (`/inv/<id>?e=<seconds>&s=<sig>`). An expired link, a changed or missing expiry and an old-style link all get the same 404 as a bad signature. Every pull answer, webhook and e-mail carries a fresh link.
- Rajat Sir (`startup`) now has registry code COA, so its applied items get `MPC-COA-YYYYMMDD-NNNNNN`. Its mailbox rajat@rajatsir.com is ready (tested both ways 4 Dec 2026): its e-mail is sent. PROJEXA (zara@) and Veridian stay held.
- Invoice and MPC reads are refused (403 `key_not_bound`) for any non-admin key that is not bound to a product; a bound key reads only its own product. `product_required` is no longer returned. Each product key must be issued bound before go-live (docs/INVOICE-API.md, section 8). Contract regenerated.
- Tests: the word guard now also rejects city names, and the invoice footer lines are checked exactly.

## 0.3.0 - 2026-12-04 (invoice engine, not deployed on its own; its code is in the 0.4.1 line that is live (status corrected 7 Dec 2026))
- ONE invoice engine for all products (docs/INVOICE-SPEC.md, docs/INVOICE-API.md). Product table `src/invoice/products.js` (housie, bingo, hoa, rwa, projects, startup, dpdp): adding a product = adding a row.
- An invoice is made once per verified payment (in `creditPurchase`, reached by `rail/confirm` and `credit_purchase`), never for an unpaid or refused one. Numbers `ITS/IN|EX/YYYY-YY/NNNNNN` by Indian financial year, gapless, series by payment currency only; `CN-IN`/`CN-EX` reserved. Invoices cannot be updated or deleted (triggers).
- Foreign invoices carry the INR equivalent and the named rate from a real source; no real rate = empty and flagged, never invented.
- Moneypenny credit transaction ID `MPC-<CODE>-<YYYYMMDD>-<NNNNNN>` per applied item, returned by `capture` (`mpc_txn_id`), kept on the credit statement; none (and a stated reason) for a product with no confirmed code.
- Delivery: signed per-product webhooks (`invoice.issued`, `invoice.credits_applied`) through a retried outbox; pull routes `GET /v1/invoices`, `/v1/invoices/:id`, `/v1/mpc_txn`; signed print page `/inv/:id`; e-mail from the product's own mailbox via Resend, held (logged) when the mailbox is not set up or there is no `RESEND_API_KEY`. No PDF attachment (see docs/INVOICE-API.md).
- Keys and webhook addresses can belong to one product. New setting `invoice_mail_delay_minutes` (3). Migration 0006. Admin health shows invoices waiting for a product and failed deliveries.
- Worker: `scheduled()` and a Durable Object method send due invoices (no cron trigger added).

## 0.2.0 - 2026-11-27 (Moneypenny step 2, not deployed)
- Real exchange-rate sources: Exchange Rate API (`er-api`) with the fawaz currency API (`fawaz`) as fallback (`src/fx-sources.js`). The source name is stored in `fx_rate.source`. `RATE_ATTRIBUTION` text exported. Sanity band and the 50% move guard unchanged.
- `fx_max_age_hours` default 24 (was 72). Migration 0005 moves tenants that still hold 72 to 24; other values are kept.
- INR orders (`buy_credits`) are refused with 503 `rate_source_not_configured` while the active rate came from the stub. USD unaffected. Tests can allow the stub with `createApp({ allowStubRate: true })`.
- `GET /v1/quote` and `buy_credits` answers add `rate_source`, `rate_as_of`, `rate_attribution` (real source only), `rate_lock_minutes`, `price_note_en`. No existing field renamed.
- `scripts/fx.js refresh` uses the real chain (set `MNP_FX_SOURCE=stub` for the offline stub).

## 0.1.0
- Phase 0 build (local, audited deploy 19 Nov 2026).
