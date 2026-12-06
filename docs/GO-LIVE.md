# Go-live: Moneypenny (Priority 1)

Plain words. Written for the owner (Rajat Agarwal) and for whoever carries out the steps.
Version of this plan: Moneypenny 0.6.0 (prepared, not deployed). Nothing in this file has been done by this change: no deploy, no merge, no real payment, no flag touched.

**Read this with `docs/GO-LIVE-PAID-PATH.md`.** That file has the exact wiring of the payment chain (which call is signed with which key, every secret and variable name, how IT Services registers Moneypenny as a site, the deploy order, the ₹1 test steps, how to deploy a later version). This file does not repeat it. This file adds: the flags and the one rule for them, what is still open before customers, rollback, daily checks, and what the go-live safety work in this change added.

## 1. Facts you must know first

- **The chain.** Game -> `console.corporatetambola.com` -> Moneypenny -> IT Services (Cloudflare Pages + D1) -> Razorpay.
  - One payee: **IT Services**. One payment gateway: **Razorpay**. No other payee or gateway appears in any customer text.
  - Moneypenny never holds or moves money. It only keeps the count of credits.
- **What `STATE.md` records as done (I cannot see the live systems, so I only repeat it):** Moneypenny 0.4.1 is live since 5 Dec 2026; the payment side (IT Services) was switched on about 09:00 IST that day; the owner's own ₹1 test passed about 10:00 IST; the Hub off-switch address is set and `MNP_STATUS_OPTIONAL` is removed. Not live yet: 0.4.2, 0.5.0 and this 0.6.0.
- **I do not know what the two flags say.** `PAY_VIA_MONEYPENNY` and `PAY_VIA_CONSOLE` live in the game and console projects. I searched this repo and found neither name, and I cannot see those projects. Section 3 says what to do about that.
- **Two known limits still block opening payments to customers** (section 6, items 1 and 2): Moneypenny calls IT Services inside its one-at-a-time database transaction (up to 4 seconds of everything frozen for each call; the admin sweep can make up to 25 such calls in one transaction), and the webhook address check looks at names only.
- **Release rule for every step marked "code":** one writer per repo, one push, two independent audits on the exact SHA, deploy only after two `AUDIT: PASS`. The version is bumped in the same PR (see `KNOWLEDGE.md`).

## 2. How one purchase travels (so you can check each hop)

1. Customer taps pay in the game. The game sends them to the console.
2. The console asks Moneypenny for the price and starts the payment (`GET /v1/game_pay/quote`, `POST /v1/game_pay/start`; for plain credit packs `GET /v1/quote` and `POST /v1/buy_credits`). Moneypenny saves the order and the amount in paise.
3. Moneypenny asks IT Services to open the order (the "rail" call, repeated safely by order id). IT Services opens the Razorpay order and returns what the payment window needs.
4. Customer pays in the Razorpay window. IT Services checks Razorpay's signature itself.
5. IT Services (and the console's confirm) tell Moneypenny the payment arrived (`POST /v1/game_pay/payment_confirmed` or `POST /v1/rail/confirm`, key class `purchase`) with order id, payment id, amount and currency.
6. Moneypenny checks amount, currency and payer match the order, then adds the credits once. The payment id is the repeat-protection key, so a second call adds nothing.
7. The credits are reserved and captured for the game. If the game cannot be paid, the credits stay and the game goes to `review`.

## 3. The flags: the one rule

- Names: `PAY_VIA_MONEYPENNY`, `PAY_VIA_CONSOLE`. Owner: the game and console projects. They are all-or-nothing switches.
- **Rule: no customer is sent to pay until the gates in section 6 (items 1 and 2) are closed AND a ₹1 test has passed on the exact code that is live.** The owner's ₹1 test of 5 Dec passed on 0.4.1. Every later version that touches the payment path (0.4.2 refunds and returned credits, 0.5.0 two currencies, 0.6.0 this change) needs the test repeated after its deploy, because the earlier test says nothing about the later code.
- The test runs through the owner-only way described in `docs/GO-LIVE-PAID-PATH.md` section 7 (`inr_test_pack`, the `rs1_test` item, the owner's own e-mail, a payer other than the order's e-mail is refused). If any customer can reach the flag while the test pack is set, a customer can buy 100 credits for ₹1. So: **never turn a flag ON for everyone to run the test**. If no gate in front of the flag exists, the test does not run through the flag; use the spend-key call in section 7 of `GO-LIVE-PAID-PATH.md` instead.
- Proof of the readings: before each phase, open the setting in each project and write the two readings (name, value, date) in the release note. A screenshot of the setting page is fine as long as it shows no secret. Until that is written down, treat both flags as unknown.
- Moneypenny has its own brakes that do not depend on those flags (use any of them to stop money at once, see section 5):
  - No payment side wired (any of the three `ITS_*` settings missing) = orders refuse (`rail_not_configured`).
  - Hub status switch: any `mode` other than `on` stops all changes, and an unreadable or unset switch also stops changes (fail closed).
  - Tenant `kill_switch` setting (admin key): everything stops except admin.
  - Revoking a key (owner setup call `revoke_key`) works even while everything else is off.
  - A pause also refuses payment confirmations (section 5, step 2). A customer who already paid is then not credited until the pause ends.

## 4. Secrets and settings: names only, never values

The full table, with "must match" columns, is in `docs/GO-LIVE-PAID-PATH.md` section 2. Never paste a value into chat, a ticket, a screenshot, a commit or a log. A person types each value into the secret box of the right project.

- Moneypenny Worker: `MNP_MASTER_SECRET` (secret), `ITS_SITE_KEY` (secret), `RESEND_API_KEY` (secret); variables `MNP_STATUS_URL`, `ITS_BASE_URL`, `ITS_SITE`, `MNP_PUBLIC_URL`.
- IT Services (Pages): `MNP_BASE_URL`, `MNP_KEY_ID`, `MNP_KEY_SECRET` (a Moneypenny `purchase` key), `CREDIT_PACKS`, `RECONCILE_KEY`, and the three Razorpay secrets.
- Console: a Moneypenny `api` key (quote, buy, reserve, capture, refund). Game or widget: a `read` key. Owner only: the `admin` key.
- Key secrets are **not stored**: they are worked out from `MNP_MASTER_SECRET` and the key id. Changing the master secret **kills every key at once** and the owner setup call. Do not change it unless it leaked. If it leaked: change it, then issue every key again (`scripts/setup.js`, which needs `MNP_MASTER_SECRET` in the environment of that one shell; close the shell afterwards).

## 5. Rollback (fastest first)

1. **Both flags OFF.** Seconds. Customers stop reaching any payment.
2. **Close the chain without a deploy:** on IT Services set the Moneypenny site row inactive (`GO-LIVE-PAID-PATH.md` section 6). Orders then fail at once with 401 and nothing new is charged.
3. **Moneypenny stops changes:** set the Hub status `mode` to anything but `on`, or set `kill_switch` to `1` with the admin key. The admin read-only view keeps working.
   - **A pause also refuses payment confirmations.** `rail/confirm`, `credit_purchase`, `payment_notice` and `game_pay/payment_confirmed` answer 503 (`paused` for the kill switch, `paused_global` when the Hub is off, `status_unknown` when the Hub file cannot be read). A customer who already paid in Razorpay gets no credits until the switch is back on.
   - IT Services keeps retrying and must not give up. After any pause, check the section 8 count (Razorpay = IT Services D1 = Moneypenny) and fix any gap by repeating the confirm call (step 6).
4. **Cut a caller:** owner setup call `revoke_key` for the console `api` key or the IT Services `purchase` key. Works even while switched off.
5. **Roll the code back:** `npx wrangler@3 versions deploy <previous version id>@100% --name moneypenny -y`, and then check `GET https://moneypenny.raajat-agarwal.workers.dev/health` (the address the console and IT Services really call; it must never be switched off, `wrangler.toml` keeps `workers_dev = true`). The previous version id is written down right before each deploy (`GO-LIVE-PAID-PATH.md` section 10, step 2). The database stays as it is: migrations are forward-only and additive, so older code keeps running on it.
6. **Money already moved (customer paid, credits wrong):** the ledger cannot be edited (append-only and hash-chained, by design). Fix by a new entry:
   - Credits missing: repeat `POST /v1/rail/confirm` (or `game_pay/payment_confirmed`) with the order id and the same payment id (credits once; a repeat adds nothing). Do not use `credit_purchase` for an INR payment: it needs a current INR rate and answers 503 `rate_stale` without one.
   - Credits that should not exist: `refund` (type `purchase` or `chargeback`) with the purchase key. This returns credits to a "money due" note. **This system never pays money.** The cash refund is made by IT Services in Razorpay.
7. **Unpaid orders stuck:** `GET /v1/admin/dead_letters`, fix the cause, then `POST /v1/admin/dead_letters/requeue`.
8. After any rollback: run `GET /v1/admin/health`; chain and balances must be `ok` before flags go back.

What cannot be rolled back: ledger entries (by design) and Razorpay payments (refund them in Razorpay, `IT Services docs/REFUNDS.md`).

## 6. Open items (not done in this change)

1. **GATE before customers: the call to IT Services runs inside the database transaction.** `buyCredits` calls `processRail` inside `db.tx` (`src/gate.js`, `src/api.js`), and every request waits behind that one lock (`src/do.js`).
   - **Risk:** a slow IT Services holds the lock for up to the 4-second limit **per call**. The admin sweep (`POST /v1/admin/sweep`, `POST /v1/admin/rail/process`) runs up to 25 waiting rail calls one after another inside one transaction, so the worst case there is about 100 seconds. For that time every other call waits: confirmations for people who already paid, spending, balances. Anyone who can create orders can repeat this, because each new order reference is a new order. It is harmless for the owner's own test (only the owner is online), which is why the test may run with it open.
   - **Fix:** move the call after the commit with the outbox that already exists (save the order, end the transaction, then call IT Services, retry on failure), and add a test that fails if any rail call (`createOrder`, `instruct`, sweep, `rail/process`) is made inside the transaction. Until then, customer traffic waits. A stop-gap if the owner insists on earlier traffic: a Cloudflare rate limit in front of `buy_credits` and `game_pay/start`; it reduces but does not remove the risk.
2. **GATE before customers: the webhook address check is name-based** (`src/outbox.js`). The real event sender, when built, must also check the address the name resolves to, so a name cannot point at an internal address. No real sender exists yet, so nothing is exposed today.
3. **Nothing schedules Moneypenny's housekeeping.** No cron trigger is in `wrangler.toml`. `POST /v1/admin/sweep` (lapsed holds, unpaid orders, waiting rail calls, games whose credits arrived), the exchange-rate refresh (`node scripts/fx.js refresh`), the IT Services outbox run (`POST /api/pay/credit-outbox-run` every 30 minutes) and event sending are all by hand or by a scheduler the owner sets up (`GO-LIVE-PAID-PATH.md` section 5, step 9). Alerts (`rail.dead_letter`, `payment.overpaid`, `refund.money_due`) reach nobody until a sender exists. Money safety does not depend on it: a late payment is still credited and holds also lapse when the next reserve runs.
4. **The flags and any owner-only gate in front of them are not visible from this repo.** See section 3. The ₹1 test steps do not need them.
5. **Console permanent store and the 2-minute job** (`packages/console-wallet/index.js`: `storeContract`, `retryStuck`) are not built here. `createWallet` ships with an in-memory store for tests only. Whether the console that is live already has them, I cannot see.
6. **Moneypenny Chat: not wired.** There is no chat code, route or document for it in this repo (searched). `STATE.md` lists "the Moneypenny assistant" as a separate module in its own session, ask-only AI key. Open.
7. **Owner decisions still open** (`OWNER-DECISIONS.md`): Razorpay's view on selling credits, terms page (`terms_url`), CA questions, tax on bonus credits, name check. Settle before real customers.
8. **USD:** since 0.5.0 USD packs are priced from the fixed table, but IT Services refuses USD (`GO-LIVE-PAID-PATH.md` section 9, item 2), so a US$ game order cannot be paid through this rail yet. Needs a USD price list on IT Services first.
9. **Idempotency records are kept 30 days.** After that, a repeated request with the same key is treated as new. Payments stay safe because the payment id is unique forever **within one tenant** (the same payment id would be accepted in a second tenant; only one tenant is live, so there is no effect now); other writes are protected by the signature time window (5 minutes) and the nonce.
10. **One Durable Object is one writer** for everyone. Fine at start; split per tenant later.
11. **Rate-based prices use floating-point arithmetic once** (`src/fx.js`, `src/settings.js`) and round to a whole number. Fixed packs (INR packs, the ₹1 test pack, US$ packs) skip it. So "whole numbers only" is true for what is stored and checked, not for every step of working out a rate-based price. Old code, unchanged here.
12. **Display text uses `toFixed`** in four places (`src/gate.js` twice, `src/settings.js`, `src/gamepay.js`) plus one note in `src/fx.js`. They only build text. Test G8 pins the count so a new one is noticed.

## 7. Ordered steps from here

1. **Read both flags** and write the readings down (section 3). Both OFF unless the owner has decided otherwise in writing.
2. **Audits on the exact SHA.** Two independent `AUDIT: PASS` on the final SHA of this change, and (as `STATE.md` says) on 0.4.2 and 0.5.0 if they are deployed together. Deploy nothing before that.
3. **Deploy** with `GO-LIVE-PAID-PATH.md` section 10 (upload a version, write down the old id, send traffic, check both addresses). Migration 0007 (0.5.0) is additive: one nullable column.
4. **Dark smoke test** (reads only, no money): `GET /health` shows `ok: true`, `db: true`, `rail.ok: true`, `fx` not stale; `GET /v1/admin/health` shows ledger chain and audit chain `ok`, no mismatch; with the Hub file set to anything but `on` a write is refused (`paused_global`), then set it back to `on`. Write down entries count and credits owed from `GET /v1/admin/reconcile`.
5. **Repeat the owner's ₹1 test** on the deployed code (`GO-LIVE-PAID-PATH.md` section 7), then check all of these. Any "no" means stop and go to section 5:
   1. Razorpay dashboard: exactly one payment of ₹1.00, captured, on the IT Services account.
   2. IT Services D1: one order, status paid, same payment id; the `credit_outbox` row is `sent` or absent.
   3. Moneypenny `GET /v1/history?email=<owner e-mail>`: one `purchase` entry of 100 credits with that payment id.
   4. Balance is 100 before spending; credits owed in reconcile went up by exactly 100.
   5. The call-back pressed a second time (`?requeue=1`): still one credit lot, one invoice.
   6. Spending the credits on `rs1_test` gives `hold -100`, `capture`; the game gets `game.paid` once.
   7. `GET /v1/admin/health`: chain `ok`, no mismatch.
   8. No customer text names any payee other than IT Services or any gateway other than Razorpay.
   9. Worker logs for the test window show no e-mail, no key, no signature (the code redacts, but look).
   10. A payer other than the order's e-mail is refused, and no other order exists except the owner's.
   11. Also start a payment and close the window without paying: an unpaid order and no credits.
6. **Restore** (`GO-LIVE-PAID-PATH.md` section 7, step 8): `inr_test_pack` back to null, `CREDIT_PACKS` back to the live packs, `rs1_test` made inactive. If the test is abandoned at any point after the test pack was set, do this restore anyway. Do not leave a ₹1 pack set tenant-wide.
7. Write the result in `STATE.md` (date, SHA, which checks passed). Never write a payment id in full.
8. **Customers:** only when section 6 items 1 and 2 are closed (each its own audited change). Then turn on **one** flag, wait 24 hours, check section 8 every day, then the other. The owner approves each flip.

## 8. Daily checks for the first week

- After any pause (section 5, step 3): confirm that every payment made during the pause was credited once IT Services retried.
- `GET /health` on both addresses: `ok: true`, `rail.ok: true`.
- `GET /v1/admin/health`: chain `ok`, audit `ok`, no mismatch.
- `GET /v1/admin/reconcile`: credits owed equals what you expect.
- `GET /v1/admin/dead_letters`: empty. On IT Services, the credit outbox run does not answer 503 `credit_push_dead`.
- Console: count of orders in `needs_review`: zero, or each one looked at by the owner the same day.
- Razorpay: payments captured equals paid orders in IT Services D1 equals `purchase` entries in Moneypenny (same count, same total in paise).
- Any customer report of a wrong amount or a missing grant: stop the flags first, then investigate.

## 9. What this change added to the code

All of it is dark: no behaviour change for a valid call.

- A forged or unsigned call is refused before it can queue on the single writer (`precheckSignature`, `src/auth.js`), so it does not wait behind real payments. It still costs a little work inside the same Durable Object, so put Cloudflare rate limiting in front for a flood (`README.md`). A valid, captured request replayed within its 5-minute window still queues once before the repeat is caught. A forged call never used a real key's per-minute budget, before or after this change.
- Internal-error logs go through `redact` (`src/util.js`): it removes e-mail addresses, hex of 24 or more characters and token-like text of 32 or more characters, drops line breaks, and looks at the first 2000 characters only. Best effort: it does not catch a short hex string, a JWT with short parts, a secret with punctuation, or a card number. The 500 answer to the caller is always the same generic text.
- Open `/health` asks the payment rail at most once every 30 seconds, whichever rail is in use (the IT Services adapter also caches its own answer).
- `railContract` (`src/rail.js`): a check every real payment rail must pass. Test G22 runs the real IT Services adapter through it against the stand-in (no real call), so a change to the adapter that breaks "same order id gives the same order" fails a test.
- `npm run guards` (about two minutes): removes each safety guard one at a time in a throw-away copy and demands that a test fails. The listed guards are watched; it proves those only, not every check in the code. They cover: idempotency of money writes, whole numbers only, hash-chained append-only ledger, replay window and nonce, per-key rate limit, off-switches, console wallet price and key checks, log redaction, rail not configured, expiry on `reserve_item`, the money-refund off-switch.
- **Known unwatched (two guards):** `src/spend.js`, the check that a refund cannot ask for more than is left on the hold, and the check that a captured hold cannot be released (the exact lines are in `scripts/guard-check.js`, "known unwatched"). If either is removed, no test fails. No extra money can leave: the later checks stop it (the `refunded + give <= amount` update, and the `status = 'held'` update). The first could let `hold.refunded_credits` end above `credits`, a bookkeeping error only. They are not on the listed guards.
- New tests: `test/golive.test.js` (G1 to G22), `test/rs1-chain.test.js` (the ₹1 chain, rehearsed on the stand-in).
- Moneypenny Chat: not wired (section 6, item 6).
- 0.6.0 (this round): master moved on a lot (invoice engine, the real IT Services rail, 0.4.1 live, 0.4.2, 0.5.0 two currencies), so the go-live branch was joined with it and renumbered 0.6.0; the numbers 0.2.x and 0.3.0 that this branch used earlier were never released and are not used again. This file was rewritten because its old claims (no payment side, adapter not built, ₹1 test not run) are no longer true on master. Code changes in this round: `railContract` accepts the order to test with; test G16 now checks `railFromEnv`; test G22 added.
