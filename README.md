# Corporate Moneypenny

A small ledger that keeps **credits** for people: what they have, what they spent, what they earned.
The currency name, unit word and symbol are tenant settings (default name "Credits", label "credits", symbol = the built-in coin icon; a tenant that already stores other values keeps them). 100 credits = US$1 (also a setting). One balance on screen. Phase 0: runs on this laptop only. Nothing is live.

**Status:** local build. Not deployed. No payments, no cash-out, no real accounts.
`product_name` is stored per tenant, but no payer output reads it. The code name is MNP.

## What it does, in plain words

- **One balance, three piles underneath.** *Bought* (paid for with real money), *bonus* (given, not paid for; small, capped), *commission* (earned from real paid sales). The piles never merge, so bought credit can never become cash.
- **Spending order:** bonus first, then commission, then bought.
- **Bonus is gentle:** it pays at most half of one order, only after the person's first real paid purchase, and only up to a lifetime limit (about US$8).
- **Holds:** when an order starts, credits are set aside for about 15 minutes. Payment done: *capture*. Payment fails: *release*.
- **Refunds:** real money only for unspent *bought* credits, and only as a note to IT Services (this system never moves money). A cancelled paid order gives credits back to the pile they came from.
- **Earning rules** are settings in the database, per tenant. A plain site visit never earns credit.
- **Safe by design:** every write has an idempotency key; every call is signed and cannot be replayed; the ledger is append-only and hash-chained; every setting change is in an audit log.
- **Cash conversion is OFF.** A skeleton engine can calculate and record a request (hold, minimum, approval, TDS). Real money stays behind a payment-rail adapter; the only one shipped is a stub that moves nothing.
- **Complete register:** each entry records its kind, the exchange rate at that moment, real-money value, TDS/GST fields, status and the outside payment id. `npm run reconcile` shows the credits still owed.
- **The single gate.** Products price and spend only in credits and call only this service. A price list (catalogue) holds each item's price in credits; `reserve_item` takes the credits all-or-nothing (no cash part). To buy credits a product calls `buy_credits`; this service asks the payment rail (IT Services) for an order through an adapter, and credits arrive only when the rail confirms the payment. Rail calls wait in an outbox, retry with back-off, and become dead letters a person can requeue. `/health` shows db, rail, rates and queue counts. If the database cannot read lots, a recently seen balance is still served, marked `degraded`.
- **Daily exchange rates.** An append-only `fx_rate` table (rate per US$, fixed for each UTC day, margin per tenant, no approval gate; only a missing, zero, negative or non-number rate is rejected, a rate outside ₹10 to ₹500 per US$ or moving more than 50% in a day is also refused, the last good rate is kept and an alert is raised; last-good fallback with a maximum age). An order keeps the rate it was made at. Payment is only in INR or USD; other currencies are display-only. No network is used here: the rate source is a stub (`npm run fx -- refresh`).
- **Stands alone.** It knows only tenants, accounts, credits, buckets, rules and holds. Games and other products are just API clients; there is no end-user login or page.

## Try it (Node 22.5 or newer; one light process)

```bash
npm test          # runs all tests in memory, a few seconds
npm run seed      # makes .data/dev.sqlite and a 'demo' tenant; prints keys once
npm run reconcile # credits still owed, by bucket and tenant
npm run dev       # then open http://localhost:8787/admin and paste the admin key
```

## Folder map

| Path | What |
|---|---|
| `src/wallet.js` | balance, expiry, buying credit, earning events |
| `src/spend.js` | reserve / capture / release, refunds, chargeback |
| `src/gate.js`, `src/fx.js` | price list, buy credits, rail outbox, quotes; daily rates |
| `src/convert.js`, `src/rail.js` | conversion engine skeleton and the payment-rail stub |
| `src/reconcile.js` | credits-owed views |
| `src/ledger.js` | append-only hash-chained entries and integrity checks |
| `src/api.js`, `src/auth.js` | the signed HTTP surface |
| `src/admin.js`, `src/settings.js` | tenant settings, rules, audit |
| `packages/widget` | balance widget (one number, one optional line, skinnable) |
| `migrations/` | database schema (SQLite / D1) |
| `test/` | all tests |

Docs: [API.md](API.md), [RULES.md](RULES.md), [OWNER-DECISIONS.md](OWNER-DECISIONS.md).
Test history: [docs/TESTING-HISTORY.md](docs/TESTING-HISTORY.md).

## Deliberately not here yet

Live hosting, a real rail and a real rate source (adapters are stubs; rail calls run inside the database step, so a real rail must be idempotent by `order_id`), a degraded cache that survives a full database outage (signing in still needs the database), live hosting (the D1 atomic executor is a Phase 1 job, see `src/d1.js`), real payments, cash-out, e-mail verification (callers must only send verified e-mails), warning e-mails before credits end, the Partner Circle link, the IT Services link.

## Public repo note

No secrets in code. The signing master secret comes from the environment (`MNP_MASTER_SECRET`). All rules and numbers live in the database. Licence: all rights reserved (see LICENSE).

## Where the money code runs (Cloudflare)

Plain D1 has no interactive transactions, so the money code does **not** run on D1. It runs inside one SQLite-backed
**Durable Object** (`src/do.js`, `src/worker.js`): one writer, its own database next to the code, and every request
is all-or-nothing (Cloudflare documents that SQL run inside `ctx.storage.transaction()` is part of that transaction and
rolls back if the closure throws). Requests are also queued one at a time by our own lock, because a rail call inside a
transaction would otherwise let another request in. Run the whole suite on this adapter with `MNP_DB=do npm test`.

**What is not tested:** the adapter is tested against a stand-in for Cloudflare's storage (`test/do-storage.js`), not the
real runtime. Still to check once, on a real deploy: that a multi-statement migration runs through `sql.exec`, that
foreign keys are enforced, and that a thrown error rolls back. One Durable Object is one writer for everyone, which is
fine for Phase 0 volume; at higher volume split it per tenant.

## Payments are noted before they are used

The payment side calls `POST /v1/payment_notice` (purchase key) with the payment id, amount and currency. A product can
then capture the cash part of an order, or earn a commission, only against a payment noted there (or one that bought
credits). Payment ids are compared without regard to letter case.

**Off-switch and deploy settings.** The Worker reads the Hub's status file (`MNP_STATUS_URL`) and keeps the last good answer, also across restarts. If it has never been read, every change is refused (looking still works). `MNP_STATUS_OPTIONAL=1` runs without a global switch, on purpose. The Hub answer must name a mode; an answer older than 6 hours counts as unknown. The deployed Worker has no payment side yet: `buy_credits` and payouts refuse (the stub is never used there). It also has no rate source: INR is refused everywhere until the owner puts a rate in with the signed `POST /v1/setup` call (`set_rate`); the same call (`create_tenant`) makes the first tenant and its keys once. Both are signed with the master secret and a time stamp (the master secret must be 32+ characters). A chargeback of commission that was already spent records a debt on the sale but does not collect it from the earner; bought credits already spent are not recovered either (the account is frozen). A flood of unsigned requests still queues on the single writer: put Cloudflare rate limiting in front. The margin on a USD-bought credit spent on an INR-priced order favours the spender by the margin (5% by default); this is the owner's choice to keep or change.

**Known limits (found by audit 4, left for a later phase):** a rail call (up to 4 s) runs inside the one-at-a-time
transaction in `buy_credits`, so a very slow rail slows everyone: move it after the commit with the outbox before real traffic.
Scheduling (0.5.7, PAY-FIX-1): `wrangler.toml` has two cron triggers, `"*/5 * * * *"` and `"0 */6 * * *"`. `scheduled()` in `src/worker.js` runs one job per cron string (`cronJob` in `src/scheduled.js`). The 5-minute job sends the game notices (`game.paid` only) and runs the admin sweep (holds, lots, rail orders, expiries, settle) for each tenant, then asks IT Services to deliver captured credit payments. The 6-hourly job runs the exchange-rate refresh (`refreshRates` in `src/fx.js`). Both jobs stop while the Hub off-switch is not "on" or cannot be read. A tenant whose kill switch is on gets no notice and no sweep from the cron; the IT Services credit sweep still runs. Not scheduled: invoice delivery (`deliverInvoices`) still runs only when called. The exact live trigger set may differ from this file: the ordered owner pre-deploy checklist (step 1 is the live trigger list) is in CHANGELOG 0.5.7, and the PR body repeats it in the same order. Failed notices back off and are dead after 10 tries (see CHANGELOG 0.5.7).

Owner pre-deploy checklist (0.5.7): the single ordered list is in CHANGELOG.md, under the heading "Owner pre-deploy checklist" in the 0.5.7 entry. This README does not repeat it.
The first-ever rate row is only checked against the technical band (₹10 to ₹500 per US$), not against a previous rate. The webhook
address check is name-based; the sender does not check the resolved IP yet (only admin-registered endpoints can receive).
Denied or failed AI calls (wrong key class, switched off, rolled back) leave only a nonce, not an audit entry. The wording rule is a deny-list plus an allow-list for the symbol; an owner-approved list of currency names would be stricter.
More known design gaps (audit 7): credits returned from a cancelled order now last to 23:59:59.999 IST on day 365 from the return (0.4.2, owner ruling 5 Dec 2026; was at least 30 days), and a rejected conversion returns a commission lot with no expiry; a chargeback for a payment nobody has noted yet returns 404 and records nothing; `rail/confirm` and `credit_purchase` do not check that a noted payer is the account being credited; and the rail `instruct` call also runs inside the transaction, so the real rail must be idempotent by `request_id` (same for `createOrder` by `order_id`).

## Manual proof runs (test workflow)
`.github/workflows/test.yml` runs on push and pull request. It also runs by hand (workflow_dispatch) with three inputs:
- `base_sha`: a full 40-character commit SHA. Used only with `base_proof`.
- `base_proof` (true or false): checks out `base_sha`, copies in test/payer-wording.test.js, and requires the test file to fail there with the forbidden-word marker in its output. One of its three tests fails with "forbidden word found"; another fails earlier, on a not-available-yet assertion (test/payer-wording.test.js:78). tools/base-proof.sh checks only that the marker appears.
- `mutation` (none, A, B or C): puts one banned thing back into the code and requires the test to catch it (tools/mutation-check.sh, tools/mutate.mjs). A is the receipt title, B a GSTIN line in the e-mail text, C the default currency name.
