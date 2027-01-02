# Go live: the paid path (Moneypenny 0.4.1 and IT Services 0.2.2)

Chain: console -> Moneypenny -> IT Services by Rajat Agarwal -> Razorpay (Razorpay only).
This document lists NAMES only. No value of any secret is written here or in the code. Do not paste values into chat, tickets or commits.

Nothing here has been run. Moneypenny 0.4.1 is not deployed until the audit passes and the owner says go.

## 1. What each side calls

| Direction | Call | Signed with |
|---|---|---|
| Moneypenny -> IT Services | `POST {ITS_BASE_URL}/api/pay/credit-order` (open a Razorpay order for one credit pack) | site key, header `x-site-key` |
| Moneypenny -> IT Services | `POST {ITS_BASE_URL}/api/pay/credit-verify` (console confirm: did Razorpay capture it) | site key, header `x-site-key` |
| Moneypenny -> IT Services | `GET {ITS_BASE_URL}/api/pay/ping`, then an order for 0 credits that is refused after the key check (only for `/health`; nothing is created) | site key |
| IT Services -> Moneypenny | `POST {MNP_BASE_URL}/v1/game_pay/payment_confirmed` after Razorpay captured (and every 30 minutes for any it missed) | purchase key: headers `x-mnp-key`, `x-mnp-timestamp`, `x-mnp-nonce`, `x-mnp-signature`, `idempotency-key` |

Body of the order request: `{ site, payment_ref, mp_order_ref, credits, amount_minor, currency: "INR" or "USD", payer_email, game_id }` (US$ from IT Services 0.3.0).
IT Services does not trust our amount. It holds its own price list and answers 400 for credits that are not on it, or for an amount that is not that pack's price in that currency. It answers 401 for an unknown site, an inactive site or a wrong key.
The call-back body is `{ order_id (our order id), payment_ref (the Razorpay payment id), paid_minor, currency, payer_email }`. `/v1/rail/confirm` (same purchase key) also exists and accepts `paid_at`; the live IT Services does not send `paid_at` today, so an invoice is dated when Moneypenny receives the call-back (see section 9, item 3).

## 2. Secret and variable names, and which must match which

### On the Moneypenny Worker (`moneypenny`)

| Name | Kind | What it is | Must match |
|---|---|---|---|
| `MNP_MASTER_SECRET` | secret | signs and derives every Moneypenny key. 32+ characters. Already set on the live Worker; never change it (every issued key would stop working) | nothing else; keep it only here and in the owner's safe |
| `ITS_BASE_URL` | variable | IT Services address: the Pages project `itservices-rajat-agarwal` | the live Pages address of IT Services |
| `ITS_SITE` | variable | the site code Moneypenny is registered under on IT Services: `moneypenny.corporatetambola.com` (exactly) | `site.host` row in the IT Services database and `MNP_HOST` in IT Services code |
| `RECONCILE_KEY` | secret | lets the 5-minute cron ask IT Services to deliver payments it has not delivered yet; unset means that call is skipped (`not_configured`) | the `RECONCILE_KEY` on IT Services |
| `ITS_SITE_KEY` | secret | the key Moneypenny shows IT Services (`x-site-key`) | IT Services stores only its sha256 in `site.key_hash` for that host |
| `MNP_STATUS_URL` | variable | the Hub `status.json` (the global off-switch) | the Hub. Set it, and delete `MNP_STATUS_OPTIONAL` from `wrangler.toml`, before real money moves (see section 5, step 5) |
| `MNP_PUBLIC_URL` | variable | public address used in invoice view links | the Worker's own custom domain |
| `RESEND_API_KEY` | secret | sends invoice e-mails; without it invoice e-mails are held, never sent | the Resend account |

The Worker uses the real rail only when `ITS_BASE_URL`, `ITS_SITE` and `ITS_SITE_KEY` are ALL set. With any of them missing, `/health` answers `rail.ok:false` and buying credits answers 503 `rail_not_configured`. That is the safe state.

### On IT Services (Cloudflare Pages project `itservices-rajat-agarwal`)

| Name | Kind | What it is | Must match |
|---|---|---|---|
| `MNP_BASE_URL` | secret/variable | Moneypenny server address: `https://moneypenny.raajat-agarwal.workers.dev` (not the custom domain, see section 10) | the Worker's workers.dev address |
| `MNP_KEY_ID` | secret | id of Moneypenny's `purchase` key (`x-mnp-key`) | the `key_id` returned when the purchase key was issued |
| `MNP_KEY_SECRET` | secret | the secret of that purchase key | the `secret` returned with that `key_id` (shown once) |
| `CREDIT_PACKS` | variable | the price list: credits -> amount in paise, INR. Unset = Moneypenny's eight live packs (built into IT Services). A JSON error refuses every order | Moneypenny tenant setting `inr_packs`, pack for pack, price for price |
| `RECONCILE_KEY` | secret | lets the scheduler call `/api/pay/credit-outbox-run` (header `x-reconcile-key`) | the scheduler's copy |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | secrets | Razorpay (already live for the other sites) | the Razorpay dashboard |

The three pairs that must agree, in one line each:
1. `ITS_SITE` (Moneypenny) = the `site.host` row = `moneypenny.corporatetambola.com`.
2. `ITS_SITE_KEY` (Moneypenny) hashes (sha256, lower-case hex) to `site.key_hash` (IT Services database).
3. `MNP_KEY_ID` + `MNP_KEY_SECRET` (IT Services) = one `purchase` key issued by Moneypenny.
And the price lists: `inr_packs` (Moneypenny) = `CREDIT_PACKS` (IT Services).

## 3. How IT Services registers Moneypenny as a site

Migration `migrations/0015_credit_orders.sql` in the IT Services repo already adds the row, switched off and with no key:
`INSERT OR IGNORE INTO site(host,name,webhook_url,active) VALUES('moneypenny.corporatetambola.com', ... ,NULL,0)`, the product `moneypenny_credits`, and the table `credit_outbox`. Migration `0014_game_id.sql` (game id columns on `pay_order` and `payment`) must also be present. `0015` is safe to run again; `0014` is NOT (it uses `ALTER TABLE ... ADD COLUMN`), so check the columns first.

Before anything else, check the live database (read only):
`wrangler d1 execute itservices-payments --remote --command "SELECT host, active, key_hash IS NOT NULL AS has_key FROM site WHERE host='moneypenny.corporatetambola.com'"`
that table `credit_outbox` exists, and that `pay_order` has a `game_id` column (`PRAGMA table_info(pay_order)`). Apply `0014` only if that column is missing and `0015` only if the row or the table is missing, with `d1 execute --file` (the live database has no migration records, so do not use `d1 migrations apply`).

Issue the site key (the key never goes into a file, a ticket or the chat):
1. Make a random key in your own terminal and keep it in the shell only: `KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")`.
2. Put it on the Moneypenny Worker: `printf %s "$KEY" | wrangler secret put ITS_SITE_KEY --name moneypenny`.
3. Store its sha256 and switch the site on: `HASH=$(printf %s "$KEY" | sha256sum | cut -d' ' -f1)`, then `wrangler d1 execute itservices-payments --remote --command "UPDATE site SET key_hash='$HASH', active=1 WHERE host='moneypenny.corporatetambola.com'"`.
4. Close the shell (the key is gone from your machine; to rotate, repeat all four steps).

Issue Moneypenny's purchase key (the call-back key):
1. `MNP_MASTER_SECRET=... node scripts/setup.js https://moneypenny.corporatetambola.com '{"action":"issue_key","scope":"purchase","label":"IT Services call-back"}'` (the master secret is read from your environment and is not printed).
2. The answer holds `key_id` and `secret` once. Pipe each straight into `wrangler pages secret put MNP_KEY_ID` and `MNP_KEY_SECRET --project-name itservices-rajat-agarwal`. Do not keep the answer.
3. Also set `MNP_BASE_URL` on the Pages project (`https://moneypenny.raajat-agarwal.workers.dev`, section 10).
Rotate: issue a new purchase key, set the two Pages secrets, deploy IT Services again, then revoke the old key with `{"action":"revoke_key","key_id":"..."}`.

## 4. What must be true before the first real payment

1. IT Services 0.2.2 is live (it is: Pages `itservices-rajat-agarwal`). Its Razorpay secrets are set.
2. Moneypenny 0.4.1 passed audit (two independent PASS on the exact code) and the owner said go.
3. Moneypenny settings (tenant admin key, `node scripts/call.js ... PUT /v1/admin/settings`):
   - `inr_packs` = the same list as IT Services (default there: `3400:239900, 5100:349900, 6700:469900, 8400:589900, 10100:709900, 16900:1179900, 25300:1769900, 42100:2949900`).
   - the price list entry for each game (`PUT /v1/admin/catalogue`), in credits.
   - a real exchange rate source (already coded: `scripts/fx.js refresh`), so `/health` shows `fx.state` fresh.
4. A webhook endpoint for `game.paid` registered for the game server (`POST /v1/admin/webhooks`).
5. The product keys are issued bound to their product (invoice rules, `docs/INVOICE-API.md`).

## 5. Deploy order

IT Services 0.2.2 is already live. The Moneypenny Worker that is live today has no payment side (`/health` shows `rail.ok:false`). The order below switches the chain on with the smallest blast radius. Each step can be undone by the rollback in section 6.

1. Read the current ids right before you start and write them in `STATE.md`: Moneypenny `wrangler versions list --name moneypenny` (current version id) and IT Services Pages (current deployment id). These are the rollback ids.
2. Check IT Services is healthy and still dark: `GET {IT Services}/api/pay/ping` answers `ok:true`; the Moneypenny site row is `active=0` with no key; `credit-order` without a key answers 401.
3. Deploy Moneypenny 0.4.1: `node scripts/gen-migrations.js` (already in the commit), then `wrangler deploy` (if the routes step fails with a token error, promote with `wrangler versions deploy <new>@100% --name moneypenny`). No Vercel. Migrations apply on the first request: `0005_game_pay.sql` and `0006_invoices.sql` add tables and columns only. Nothing is paid yet: `GET /health` answers `rail.ok:false` (no `ITS_*`), which is correct at this point.
4. Check Moneypenny is healthy and still dark: `/health` has `db:true`, `rail.ok:false`.
5. Before connecting the rail: set `MNP_STATUS_URL` (the Hub status file) as a Worker variable and delete the `MNP_STATUS_OPTIONAL = "1"` line from `wrangler.toml` (its own comment says to do this before a rail is connected), then deploy again. Without a switch configured, changes stay shut (fail closed), so do not skip this.
6. Issue the Moneypenny purchase key and set `MNP_BASE_URL`, `MNP_KEY_ID`, `MNP_KEY_SECRET` on IT Services (section 3; the address is in section 10), then redeploy IT Services so the Pages secrets apply. Check: `credit-outbox-run` with the reconcile key answers 200, not 503.
7. Set `inr_packs`, the price list and the rate on Moneypenny (section 4).
8. Issue the site key and set `ITS_BASE_URL`, `ITS_SITE`, `ITS_SITE_KEY` on the Worker (section 3, step 2), then `wrangler deploy` again (secrets and variables apply on the next version). Check `/health`: `rail.ok:true` only if IT Services answered its ping AND accepted the key.
9. Hook the scheduler to `POST {IT Services}/api/pay/credit-outbox-run` every 30 minutes with `x-reconcile-key`, and to `POST /v1/admin/sweep` on Moneypenny (admin key) every few minutes (retries orders IT Services could not take yet and pays games whose credits arrived). Watch for the 503 `credit_push_dead` alert.
10. The ₹1 test (section 7). Only then the console flag `PAY_VIA_MONEYPENNY` goes to 1.

Stop at the first check that fails. The chain stays dark until step 8, because the Worker uses the refusing rail until all three `ITS_*` are set and IT Services refuses every order until the site row is active with a key.

## 6. Rollback

- Fastest stop, no deploy: on IT Services set the site row inactive: `UPDATE site SET active=0 WHERE host='moneypenny.corporatetambola.com'`. Orders then fail at once with 401 and nothing new is charged; Moneypenny `/health` goes false within 30 seconds.
- Moneypenny code: `npx wrangler@3 versions deploy <previous version id>@100% --name moneypenny -y`. The database migrations only add tables and columns, so older code runs on the newer database; leave them.
- Remove the rail only: delete the Worker secret `ITS_SITE_KEY` (or any of the three) and deploy; the Worker falls back to the refusing rail.
- IT Services code: Cloudflare dashboard > Pages > `itservices-rajat-agarwal` > Deployments > the previous deployment > Rollback. Migration 0015 is additive; leave it.
- A customer who already paid is never lost by a rollback: the payment stays in `credit_outbox` on IT Services and is pushed when the chain is back (or a person looks at the dead rows; `?requeue=1` restarts them).
- A payment that was refunded or disputed is never pushed (IT Services marks it dead). See IT Services `docs/REFUNDS.md`.

## 7. The owner's ₹1 test

The test is 100 credits for ₹1 (100 paise). Moneypenny's real price list, `inr_packs`, refuses a pack that cheap on purpose (each credit must cost 40 to 160 paise, a typing-mistake guard), so the test has its own setting: `inr_test_pack`. It is empty (null) by default, it accepts exactly one pack priced exactly 100 paise, it only exists while you have set it, and a real pack of the same size always wins. `inr_packs` stays as it is. (Rehearsed against the stand-in in `test/itservices-contract.test.js`, tests IC22 and IC24.)

Steps. Keep the test short; restore every temporary setting at the end.

1. IT Services: set the variable `CREDIT_PACKS` to `{"100":100}` on the Pages project and redeploy. Razorpay's smallest charge is ₹1, which this is.
2. Moneypenny (tenant admin key, with `scripts/call.js`; the key comes from your environment as `MNP_API_KEY_ID` and `MNP_API_KEY_SECRET`):
   - `PUT /v1/admin/settings` `{"inr_test_pack":{"100":100}}`
   - `PUT /v1/admin/catalogue` `{"product":"tambola","item":"rs1_test","credits":100}`
3. Check `GET /health` on Moneypenny: `rail.ok:true`.
4. Start the test game from the console (once its flag `PAY_VIA_MONEYPENNY` is on), or with the spend key: `POST /v1/game_pay/start` `{"order_ref":"TESTRS1","email":"<your e-mail>","product":"tambola","item":"rs1_test"}`. The answer has `order.payframe` with `amount: 100`, `currency: "INR"`, and `amount_text` ₹1.
5. Pay ₹1 in the payment window (it opens over the console). Use your own e-mail as the payer: the order is fixed to the e-mail it was made for and a payment by anyone else is refused.
6. Check, in this order:
   - `GET /v1/game_pay/status?order_ref=TESTRS1` answers `paid:true` (the console confirm or IT Services' call-back did it, whichever came first).
   - Moneypenny: one credit lot of 100 credits, then spent on the game; `/v1/invoices` for the product shows exactly ONE invoice for this payment.
   - IT Services: `credit_outbox` row for the payment is `sent` (or no row if the console confirm came first; the call-back after it adds nothing).
   - Razorpay dashboard: one payment of ₹1, captured.
   - The `game.paid` event reached the game server once.
7. Press the call-back a second time on purpose (`?requeue=1` on `credit-outbox-run`): still one credit, one invoice.
8. Restore: `PUT /v1/admin/settings` `{"inr_test_pack":null}`; remove `CREDIT_PACKS` (or set it back to the eight live packs) and redeploy IT Services; make the `rs1_test` catalogue item inactive. Refund the ₹1 from the Razorpay dashboard only if you want it back (see IT Services `docs/REFUNDS.md`; do not refund before the test is checked).

## 8. What is checked automatically, and what is not

Checked by tests against a stand-in built from the live IT Services rules (`test/itservices-contract.test.js`, `test/fake-itservices.js`): the order request (header, site, credits, amount, INR, our order id, payer, game id), 401 for a wrong key or an unregistered or inactive site, 400 for a pack not on the list or at another price, USD never sent, the call-back (signature, replay, wrong amount, wrong currency, wrong payer), one credit and one invoice per payment however the confirmation arrives, `/health` true only when configured and reachable and the key is accepted.

Not checked anywhere until the owner's test: the real Razorpay capture, the real deployed Pages code, the real `x-site-key` hash stored in the live database, the scheduler, and the payment window's overlay on the console.

## 9. Open items for the owner (not blockers for the code)

1. The brief of 4 Dec said IT Services calls `/v1/rail/confirm` with `paid_at`. The LIVE IT Services (`functions/_mnp.js`) calls `/v1/game_pay/payment_confirmed` and sends no `paid_at`. Moneypenny accepts both routes. Nothing needs changing for the chain to work.
2. IT Services refuses USD packs. Moneypenny sends INR only for this rail (a USD order fails at once, with a clear dead letter). If USD sales are wanted, IT Services needs a USD price list first.
3. If the owner wants the invoice dated by the Razorpay capture time, IT Services should add `paid_at` (epoch milliseconds, `payment.captured_ms`) to the call-back body in `functions/_mnp.js`. Moneypenny already uses it when it is sent.
4. `wrangler.toml` no longer has `MNP_STATUS_OPTIONAL`; `MNP_STATUS_URL` is set there. The removal in step 5 of section 5 is already done in the code.
5. `wrangler.toml` has two cron triggers: every 5 minutes (game notices, settle sweep and, when `RECONCILE_KEY` is set on the Worker, the IT Services credit sweep) and every 6 hours (exchange rate). See `src/scheduled.js`. Whether the live Worker has these triggers is not checked here.
6. Owner ruling 5 Dec 2026 (0.4.2): a cancelled, fully paid game gives its credits back as Moneypenny games credits valid to 23:59:59.999 IST on day 365 from the cancellation date (setting `returned_expiry_days`, 365). The console calls `POST /v1/refund` `{type:"order", hold_id}` with the product key right after it sees the cancel; an unpaid or partly paid order (hold not captured) gets 409 `hold_not_captured` and nothing. Bought credits still end at the exact millisecond 365 days after purchase, not at end of day: owner to decide if that should also move to end of day IST.

## 10. Deploying a later version (from 0.4.2 on)

The console (`MNP_URL`) and IT Services (`MNP_BASE_URL`) call Moneypenny on https://moneypenny.raajat-agarwal.workers.dev, because the custom domain answers server calls with a Cloudflare 403. That address must never be switched off. `wrangler.toml` says `workers_dev = true` and `test/wrangler-config.test.js` fails if it does not.

1. Whole test suite, one file at a time: `node --test --test-concurrency=1 "test/*.test.js"` (and again with `MNP_DB=do`). All must pass.
2. Write down the live version id (the rollback id): `npx wrangler@3 deployments list --name moneypenny` (the full id of the current 100% version).
3. Upload without touching addresses or routes: `npx wrangler@3 versions upload` (from the repo folder; it uploads code and `[vars]` only, secrets stay). Note the new version id it prints.
4. Send all traffic to it: `npx wrangler@3 versions deploy <new id>@100% --name moneypenny -y`.
   (Plain `npx wrangler@3 deploy` is also safe only because `workers_dev = true`; prefer steps 3-4.)
   Then apply the cron triggers: `npx wrangler@3 triggers deploy`. The two commands above do not apply `[triggers]`, so without this the 5-minute and 6-hourly jobs may be missing. Check the Worker logs for `job: scheduled` and `job: fx`.
5. Check BOTH addresses: `GET https://moneypenny.raajat-agarwal.workers.dev/health` and `GET https://moneypenny.corporatetambola.com/health` (from a browser; a server call to the custom domain may get the 403): `ok:true`, `db:true`, `rail.ok:true`.
6. Rollback: `npx wrangler@3 versions deploy <old id>@100% --name moneypenny -y`, then check the workers.dev `/health` again. No migration in 0.4.2, so the database needs nothing.
