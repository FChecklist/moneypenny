# Changelog

## 0.5.21 - 2027-01-02 (help text says "e-mail", not "work e-mail"; NOT deployed)
Plain words: the sign-in answer in the help chat said "work e-mail". Owner rule: help text says "e-mail" only. The answer now reads "their e-mail address". No other help text used "work" or "company" e-mail.
- CHG-MNP-20270102-LOGINEMAIL: `chat/kb.json` (`trouble-login`), `src/chat.gen.js` (generated), `src/api.js` and `package.json` (APP_VERSION 0.5.21), `test/chat.test.js` (CH15).
- Rollback: redeploy 0.5.20. No database change.

## 0.5.20 - 2026-12-29 (home site help chat is for organizers and hosts; NOT deployed)
Plain words: owner order. On the home site the help chat answers organizers and hosts; a player is politely asked to see the organizer or host, with "Ask a person" underneath. A question that names a role, money, the partner programme or a change is answered as usual. The console and other sites answer as before.
- CHG-MNP-20261229-HOMECHAT: `chat/kb.json` (`organizersOnly`), `chat/widget.js`, `src/chat.gen.js`, `test/chat.test.js` (CH11 to CH14).
- Rollback: redeploy 0.5.19. No database change.

## 0.5.19 - 2026-12-29 (a double charge is money back, not credits; NOT deployed)
Plain words: before this, a second payment for a game that was already paid stayed on the account as credits. The owner decided "Refund in full", which is what the Terms already say. Now such a payment buys no credits and gets no invoice, and is recorded as money due back in full. No money is moved by the service; a person refunds it in the Razorpay dashboard.
- CHG-MNP-20261229-DOUBLECHARGE: `src/gate.js`, `src/gamepay.js`, `API.md`, `test/gamepay.test.js` (GF5).
- Deploy IT Services 0.3.1.5 first, so the refund is listed for the owner.
- Rollback: redeploy the previous Moneypenny version. No database change.

## 0.5.18 - 2026-12-28 (chat Tambola claim answers follow Terms 9.2; NOT deployed)
Plain words: home.corporatetambola.com/terms 2.6.19 changed how Tambola prize places are decided. `rules-tambola` and `winners-ties` now give the section 9.2 sentences word for word, in place of "the first correct claim for a prize is the winner".
- Rollback: redeploy 0.5.17. No database change.

## Unreleased - 28 Dec 2026 (owner script; no service change)

- CHG-MNP-20261228-PAYTESTSETUP: `scripts/setup-paytest.ps1`, run once by the owner, prepares the one rupee / one US dollar payment tests (the `rs1_test` item for six products, the one rupee test pack, one key each for townhall, dpdp and startup saved into their hosting settings). `-Cleanup` undoes the pack and items. Nothing in the running service changes.

## 0.5.17 - 2026-12-28 (chat player-limit answer; NOT deployed)
Plain words: default A applied. The answer started at 100 players, so it did not say what a game of 11 to 99 people needs. It now says free up to 10, bigger games are paid, and gives the "Up to 100 participants" size. Wording from home.corporatetambola.com/terms (section 2) and /pricing.
- Rollback: redeploy 0.5.16. No database change.

## 0.5.16 - 2026-12-28 (chat refund and player-limit answers; NOT deployed)
Plain words: two published points were missing from stored answers. Wording is from home.corporatetambola.com/terms, section 2.
- `refund-policy`, `cancel-game`, `credit-for-cancel`: add "a wrong or double charge is refunded in full" (2.3).
- `player-limit`: add "A game of up to 10 people needs no payment: Free up to 10 people."
- `chat/kb-rajatsir.json` is unchanged.
- Rollback: redeploy 0.5.15 (worker 2c61e8fc-50cb-46f3-a340-bdc2b8ab9605). No database change.

## 0.5.15 - 2026-12-28 (chat winner answers match the published Game rules; NOT deployed)
Plain words: two stored answers about winners did not match Terms section 9 on home.corporatetambola.com/terms.
- `winners-ties`: the first-to-fifth places, top-ten list and draw-on-level claims are removed. It now gives the published sentences for each game (9.1 to 9.4). No Tambola tie rule is stated, because none is published.
- `rules-tambola`: now says that the first correct claim wins (9.2), not the first to complete the line.
- Rollback: redeploy 0.5.14. No database change.

## 0.5.14 - 2026-12-28 (chat answers match the published Terms and Privacy page; NOT deployed)
Plain words: four stored answers said something different from home.corporatetambola.com/terms and /privacy.
- `refund-policy`, `cancel-game`, `credit-for-cancel`: the credits sentence from Terms 2.3 ("at least 365 days from the day of cancellation"). "Unused credits end at the end of the 365th day." is removed: the Terms do not say it.
- `contact-seller`: privacy requests are answered within 7 days (was 30).
- `chat/kb-rajatsir.json` is unchanged: its "resolved within 30 days" is what startup.rajatsir.com/terms says.
- Rollback: redeploy 0.5.13 (worker 602cf3e0-ef0d-468f-990d-b145e2baab32). No database change.

## 0.5.13 - 2026-12-28 (PR 7 follow-ups; chat list for the coaching site; NOT deployed)
- `POST /v1/buy_credits` takes an optional `expected_amount_minor`: a different price answers 409 `price_changed` and no order is made. No existing caller has to change.
- A repeated `order_ref` answers with the rate source, rate time and hold time of when the order was made.
- Rate fetch: answers over 200,000 bytes are refused; EUR, GBP and AED have a wide sanity band; a failed fetch reports every source's reason.
- Chat: `/mpc/rajatsir/` serves the same scripts with a short help list taken from startup.rajatsir.com's own published text (default A, reversible).
- Kept as is: the fawaz address stays `@latest` (a fixed version would freeze the rate); INR stays refused while the rate source is the sample stub.
- Rollback: redeploy 0.5.12. No database change.

## 0.5.12 - 2026-12-28 (chat refund answers: every game says credits; NOT deployed)
Plain words: owner answer of 28 Dec 2026, "All say credits", replaces the 23 Dec sentence in the chat. `refund-policy`, `cancel-game` and `credit-for-cancel` now give the sentences published on luckydraw.corporatetambola.com/guide on every site. The Lucky Draw special case of 0.5.11 is removed.

## Unreleased (28 Dec 2026, not deployed)

- The payee and gateway names are kept in one place (`src/payee.js`) and are frozen on each new receipt. Receipt wording is unchanged.

## 0.5.11 - 2026-12-28 (chat refund answers on Lucky Draw; NOT deployed)
Plain words: the refund answers said a cancelled amount "stays with the game as credit". For Lucky Draw, on its own site or when the question names it, the chat now gives the sentences published on luckydraw.corporatetambola.com (/guide): the payment comes back as Moneypenny Credits, valid for 365 days. Housie and Bingo are unchanged.

## 0.5.10 - 2026-12-28 (WO-18, owner answer D-03 A: the sites load chat version 1 from Moneypenny; NOT deployed)
Plain words: `/mpc/widget.js` answered "signed headers are missing". Four public chat files are now served without a signature: `/mpc/mpc-embed.js`, `/mpc/widget.js`, `/mpc/widget.css`, `/mpc/kb.json`. Every other route stays signed.
- Source: `chat/` (copied from marketing-ledger/moneypenny-chat); `npm run chat` writes `src/chat.gen.js`.
- One tag per page, no inline script: `<script src="https://moneypenny.corporatetambola.com/mpc/mpc-embed.js" data-site="home" data-role="visitor" data-ask="/contact" defer></script>`. Roles shown: visitor, organizer, host, co-host, help desk; never a player screen.
- A site with a Content-Security-Policy adds `https://moneypenny.corporatetambola.com` to `script-src`, `style-src` and `connect-src`.
- Changed answers are word for word from the 23 Dec refund sentence or from live pages of home.corporatetambola.com (after-game-report: /, data-deletion: /privacy, tax-invoice: /terms, publish-free: /pricing). `which-games` and `same-price-games` are removed (no published sentence). Credit answers, hidden games and the recording note are left out.
- No AI call, no key, no cost, nothing recorded: the journey and AI addresses are not set.

## Docs and comments only - 2026-12-28 (MNP-05, MNP-13; no version change, nothing deployed)
- API.md names the payment call-back route IT Services uses; comments and the go-live note say INR or US$; `RECONCILE_KEY` and `ITS_SITE_KEY` are listed beside the Worker settings; STATE.md dates its "live" line.

## Unreleased - 2026-12-27 (REG-S1166: two follow-ups from pull request 7; NOT deployed)
- `price_note_en` is built from the tenant setting `rate_lock_minutes` (`src/gate.js`). With the default 120 the text is unchanged.
- Added the missing test: an INR quote works while the rate state is `fallback`.

## Unreleased - 2026-12-27 (REG-S1191: the running version can be read; NOT deployed)
- New open route `GET /version.json` answers only the name and version (`src/api.js`). No data, setting, price or payment flow changed.

## Docs only - 2026-12-26 (AUD-MNP-03, AUD-MNP-04; no version change, nothing deployed)
- Correction to the round 7 test record below: CI on commit 27eeccd ran 491 tests, 491 pass, 0 fail, in both modes (runs 50616616928 and 50497594959). The "489 pass, 2 fail" line is kept as the local measurement of 19 Dec 2026.
- docs/GO-LIVE-PAID-PATH.md: `MNP_BASE_URL` now names the workers.dev address (as section 10 and wrangler.toml already say), and two out-of-date statements in section 9 (off-switch setting, cron triggers) now match the code. No code, setting, price or payment flow changed.

## 0.5.9 - 2026-12-23 (WO-16: GST line, US$, tenant currency words, IT Services 409 in_progress; NOT deployed)
Plain words: every receipt now says "GST is not applicable" once, US dollar amounts read "US$", a receipt uses the tenant's own name for its credits, and a busy answer from IT Services no longer fails a payment order. Change ID CHG-MNP-20261223-WO16. Point IDs: AUD-MNP-01, AUD-XCH-01, REG-S0236, REG-S0500, REG-S0533, REG-S1215, REG-S1725, REG-S0294. Owner answers A on D-02, D-15 and D-18 (23 Dec 2026). Not deployed; no switch, price, payment flow or secret changed.
- GST line (D-18 A; REG-S0236, S0500, S0533, S1215, S1725): src/invoice/render.js prints exactly "GST is not applicable" (GST_LINE) once on the receipt page, the e-mail HTML and the text, after "Balance due". No other GST wording. docs/INVOICE-SPEC.md section 4 and docs/INVOICE-API.md say so; OWNER-DECISIONS.md records the answer. Receipts already issued get the line too when they are next viewed (they are rendered from the stored row on each request); the stored rows are not changed.
- US$ (AN-CUR rule, note on WO-16): the receipt shows "Currency: US$" (was "USD ($)"), amounts "US$ 34.00" (was "$ 34.00") and the rate line "1 US$ = ₹ ..." (was "1 USD"). Currency codes in the API, the database and Razorpay stay "USD".
- Currency words (AUD-MNP-01): a new receipt freezes the tenant's currency_name and unit_label (src/settings.js) in its snapshot (`words`, src/invoice/engine.js) and prints them where it printed the fixed "Credits" / "credits" (src/invoice/render.js). The default tenant reads exactly as before. A receipt issued before 0.5.9 has no `words` and keeps "Credits". The line `description` of a new receipt is the currency name too. Live tenant rows are not checked: a live tenant that stores an old name such as "Moneypenny" would print it on new receipts, as its balance already does (see the owner question in the PR).
- IT Services 409 "in_progress" (AUD-XCH-01): src/itservices-rail.js treats a 409 whose body is exactly {"error":"in_progress"} as a wait (not permanent), so the order is retried by the rail job instead of going to the dead letters. Every other 409 stays permanent. This matches IT Services' credit-order.js (its claim loop answers 409 in_progress while another call opens the same order); the IT Services side is WO-20 in itservices-site, a separate pull request.
- Invoices never auto-deleted (REG-S0294): already true. The database refuses any update or delete of an invoice row (migrations/0006_invoices.sql:45-46; test/invoice.test.js:149). A new guard test scans src/ and migrations/ for a delete, drop or snapshot rewrite of the invoice table and checks the cron code does not touch it.
- Tests: test/invoice.test.js (GST line, US$, tenant words, default words, S0294 guard), test/payer-wording.test.js (the exact GST sentence is the one allowed GST text), test/itservices-contract.test.js IC8b and IC8c. The test commit was pushed before the fix so CI shows the failures first (see the PR body for the run links).

## 0.5.8 - 2026-12-20 (payer wording; NOT deployed)
Plain words: the receipt page and e-mails say "Credits" and "Receipt". The convert line gives the gross amount in the payout currency, before deductions. Some old wording still shows; it is listed below.
- DEPLOY GATE (owner approval needed before deploy):
  - Every invoice already issued shows as a Receipt once deployed. Receipt pages are rendered from the stored row on each request (src/invoice/routes.js:118-123). The stored row is not changed; it keeps kind 'invoice' (migrations/0006_invoices.sql:27).
  - Document type (proposed, not approved): the owner and CA approval of the Receipt classification is not recorded anywhere in the repo or this PR. Numbering stays ITS/<series>/<fy>/<seq> (src/invoice/engine.js:40-44), the stored kind stays 'invoice', and the export still lists invoices (src/invoice/routes.js:84-94).
  - Rupee line (wording and figure): owner and counsel approval is not recorded. For a tenant with conversion_enabled on and tds_rate_bps set, the default INR payout changes the convert line from "You can convert 2,000 Moneypenny = US$20.00" (base src/wallet.js:87) to "You can convert 2,000 Credits = ₹1,400 at the rate of 02 Dec 2026, before deductions" (the test rate of ₹70 per US$1 and test date, test/convert-widget.test.js). The terms setting calls the credits "an artificial in-product currency" (src/settings.js:13). Conversion is off by default (src/settings.js:45).
  - Stored invoices written before this release keep "Moneypenny Credits" in their snapshot (src/invoice/engine.js:116 writes new snapshots only). GET /v1/invoices/{id} returns it (src/api.js:163; src/invoice/routes.js:43-47), and product billing pages read it from there.
  - Stored tenant rows (below): the owner confirms each live tenant. This is not checked against live data.
  - Receipt e-mails already sent keep the word "Invoice" in payers' mailboxes. Nothing here resends them.
- Rupee line is shown only while the daily rate is fresh (fx_state 'fresh', src/wallet.js:77), and it carries the rate's date: "at the rate of <date>" with the date from fx_as_of (src/settings.js:88), formatted in IST by fmtDate (src/invoice/engine.js:24). It is hidden in fallback (src/fx.js:109) and for a row from the stub source (src/gate.js:115 refuses stub INR orders too).
- Stored tenant rows are not rewritten. createTenant writes every default as a row (src/admin.js:19-23; seedDefaults in src/settings.js:198-202). The missing-row fallback (src/settings.js:83-84) therefore reaches almost no existing tenant; that is not checked against live data. A live tenant that stores the old name "Moneypenny" keeps it on the balance label (src/wallet.js:86), the widget, the quote (src/gate.js:81) and the convert line. A live tenant that stores the old default unit_label "moneypenny" keeps it in the quote credits_text (src/gate.js:80) and the balance unit (src/wallet.js:91).
- Defaults: currency name `Credits`, unit `credits`, product name `Corporate Credits` (src/settings.js:9-11). No payer output reads the product name (src/settings.js:9). Receipts show each product's own brand name from the product table (src/invoice/render.js:132), which is not the product_name setting.
- Receipt e-mails already sent keep the word "Invoice" in payers' mailboxes. Nothing here resends them.
- Receipt sentence for a missing rate (src/invoice/render.js:37) now reads "No usable exchange rate was on record". The old "No exchange rate was on record" was untrue for a stale row or a stub row (src/invoice/engine.js:74-75).
- Receipt title, "Receipt no." and "Receipt date" (src/invoice/render.js:105, :124, :133). Credit labels read "Credits" (src/invoice/render.js:109, :161, :176). Transaction IDs are printed as "Credit transaction ID" (src/invoice/render.js:112) and still start with MPC- (src/invoice/engine.js:158).
- US$ convert line: formatted from the gross (calculate(), src/convert.js:20; fmtUsdMinor, src/settings.js). At 3 credits per US$1 and 2,000 credits it shows US$666.66, the figure the request records. Before this change it could show US$666.67 (test/convert-widget.test.js).
- Rate: the rupee figure uses the day's table value, raw and without margin (src/settings.js:86-92), read by getSettings in each convert request (src/convert.js:32). The table value is the day's rate: fresh until the end of its UTC day (src/fx.js:109), so up to about 24 hours old. After that the rupee line is hidden. A row past its day but within fx_max_age_hours (src/settings.js:19, default 24, min 1, max 720) is a fallback. Beyond that it is stale, and INR conversions are refused (src/convert.js:38).
- Request side: an INR conversion request is refused while the row is from the stub source (src/convert.js:37, 503 conversion_no_rate_source, a code of its own: contract/v1/openapi.json lists it), as the INR payment side is (src/gate.js:115).
- The displayed figure and the recorded gross are two calculations: the balance reads the rate at the call (src/wallet.js:76) and the request reads it again (src/convert.js:32, :48). If the row changes between them (an owner override via scripts/fx.js, or a new day's row) they differ. The recorded gross equals the line only while the rate is unchanged. Disclosed, not changed.
- "Before deductions": TDS is deducted from the gross (src/convert.js:21), rounded up with Math.ceil, which is against the person. The gross is floored (src/convert.js:20). No fees are modelled. The answer says "Recorded only. No payout is made by this system." (src/convert.js:69). The docstring at src/convert.js:17 ("no rounding in the person's disfavour on net") predates this change and does not match the ceil and floor.
- Conversion messages: "Conversion is not available yet." (src/convert.js:28). The base message at src/convert.js:27 was "Conversion needs its tax setting first.". "Nothing would be left to pay out." (src/convert.js:49).
- Successful conversion answers return tds_minor and gst_minor (src/convert.js:69); gst_minor is always 0 (src/convert.js:22). Not covered by the scan.
- product_binding_enforced: the schema doc (src/settings.js:53) and RULES.md:54 say that invoice reads (GET /v1/invoices, GET /v1/invoices/{id}) check the key's product whatever the setting (src/invoice/routes.js:15-24, :46). RULES.md row regenerated (scripts/gen-rules.js; test/rules-doc.test.js).
- Still shown: the receipt e-mail link carries the host moneypenny.corporatetambola.com. The host is the default at src/api.js:144; the link is printed at src/invoice/render.js:220. The scan removes that host only (test/payer-wording.test.js:52-54).
- Still shown: the word "invoice" in API answers (src/invoice/routes.js:24, :45, :71; src/gate.js:119). It is not in the scan's word list.
- Still shown: contract descriptions say "Moneypenny": contract/v1/openapi.json:921, :969, :2095, generated from src/contract.js:16, :17, :34 (test/ai.test.js:248-249 checks the file matches the source). Not changed. contract/v1/examples.json:16 keeps the symbol "MC" (the default is "coin", src/settings.js:12).
- Still shown: other docs with the old product word. Counts per file are in the PR body (Known limits). They were not reviewed line by line. RULES.md:96 and docs/GO-LIVE-PAID-PATH.md:147 are historical rulings of 5 Dec 2026.
- Still shown, disclosed: the balance JSON carries two US$ figures. display.text and display.usd round with toFixed (src/settings.js:228-229): 2,000 credits at 3 per US$1 give US$666.67. The convert line floors (src/wallet.js:78): US$666.66. The widget renders display.amount, not display.text (packages/widget/index.js:24).
- Still shown, disclosed: receipts print "Credits" (src/invoice/render.js:161, :176; src/invoice/engine.js:116), while the balance, widget and quote use the tenant's currency_name (src/wallet.js:86; src/gate.js:81). For a renamed tenant they differ.
- Version: PATCH chosen by the PM. The owner may change it; the rupee line could be read as a feature (MINOR under CLAUDE.md section 2).
- Test scope: test/payer-wording.test.js:12 forbids money penny, gst, tax and "tax invoice". It does not cover TDS, MPC or "invoice". test/invoice.test.js:281-287 checks each product row for GST, address words, place names, "free", tick boxes and receipt wording. The scanned receipts are the housie product only (one USD and one INR order).
- Base proof: test/payer-wording.test.js on base 27eeccd has 3 tests. One fails with the forbidden-word marker (the USD receipt page). Another fails earlier, on the not-available-yet assertion (test/payer-wording.test.js:78), because the base message is the tax one (base src/convert.js:27). tools/base-proof.sh checks only that the marker appears in the output.
- Evidence (code head 355c0e2; this commit changes only this file). Runs on feat/mnp-w2-payer-wording:
  - Test job, push run 50661353882: `npm test` 501 tests, 501 pass, 0 fail; `MNP_DB=do npm test` 501 pass, 0 fail; "Word scan clean."
  - PR run 50661356510 (pull_request): the same test job counts.
  - Base proof, run 50661380211: 3 tests, 1 pass, 2 fail; "BASE PROOF OK". One of the failing tests carries "forbidden word found"; the other fails earlier, on a not-available-yet assertion.
  - Mutations, runs 50661386863 (A), 50661395629 (B), 50661402032 (C): "MUTATION A CAUGHT", "MUTATION B CAUGHT", "MUTATION C CAUGHT" (each 1 of 3 payer-wording tests fails).
  - Head 4fb2d9e (run 50660419881) failed 1 test: contract/v1/openapi.json did not list the new error code. Fixed in 355c0e2 with the code conversion_no_rate_source.
- scripts/scan-words.js checks seven words (scripts/scan-words.js:6). It is not wording evidence.

## 0.5.7 - 2026-12-19 (PAY-FIX-1 rounds 2 to 7; NOT deployed)
Plain words: the cron honours the off-switch and each tenant's kill switch, sends only the game notice, counts a notice as delivered only on an explicit ack (HTTP 200 with ok:true), never repeats a delivery to an endpoint that acked it, and a failing notice can no longer hold back a newer one. It also runs the daily exchange-rate refresh on its own 6-hourly cron string, with the rate provider called outside the database transaction (as the 12 Dec 2026 deploy did). The product check is OFF until the owner switches it on. The version is 0.5.7 because 0.5.6 is recorded as already deployed.

### Round 7 (PAY1-A6 and PAY1-B6 findings, 19 Dec 2026)
- MP-M1 (Major): the header of `src/worker.js` said this Worker is the live `moneypenny` Worker. That was not true: 0.5.7 is not deployed. The header now says "Status: version 0.5.7 is NOT deployed" and that the live Worker is UNVERIFIED. `test/payfix6-round6.test.js` checks the new text.
- MP-M2 and MP-M3 (Major): owner checklist step 5 gave a procedure that cannot work. The console uses one key for every game, so a key bound to one game would refuse the others. The step also claimed that `issue_key` and `revoke_key` were the only key writes, but `create_tenant` writes five keys (`src/admin.js:28-32`). The procedure and the switch-on step are removed. Product binding stays OFF in this release (step 5).
- MP-m2: the heading said "rounds 2 to 5". It now says "rounds 2 to 7".
- MP-m1 (provenance): the 12 Dec 2026 deploy is now stated as what ops-register records, with the live Worker still UNVERIFIED (`src/scheduled.js` comment too).
- The checklist is the same text in this CHANGELOG and in the PR body (copied, not retyped).

### Round 5 (PAY1-A4 and PAY1-B4 findings, 19 Dec 2026)
- M-MP-1, notices (`src/outbox.js` drain): the batch takes untried events first, newest first, then events that failed, least-tried first. So a backlog of events that keep failing cannot fill the batch and hold back a fresh notice. Measured by tests R5-1 (500 failing events already tried: the fresh notice is sent in the first run) and R5-2 (500 never tried: the fresh notice is also sent in the first run). Trade-off: an older untried event waits behind newer untried ones; with N untried events it can wait up to N/50 runs (5 minutes each).
- M-MP-1, retry state: a failed event backs off (2, 4, 8 ... minutes, capped at 6 hours). After the 10th failed try it is dead (`status = 'failed'`, not retried) and one log line `{"job":"outbox","event":"dead"}` is written (no payload). The first try to the dead state takes about 14.5 hours in total. No migration: the outbox table already has `attempts`, `next_at` and the `failed` status.
- M-MP-2, FX (`src/fx.js` `refreshRates`): the provider is called before the database transaction and the transaction is opened only to write, as the 12 Dec 2026 deploy does. A rejected rate returns `error: 'rate_rejected'`. Test R5-5 fails if the provider is called inside a transaction.
- M-MP-3, provenance: the ops-register records the 12 Dec 2026 deploy as moneypenny PR 17 head **b434a07**, not d2d5fd2 (this repo does not check the live Worker). Evidence: ops-register `releases.csv` row CHG-P04-20261212-MNP-056 (\"moneypenny PR 17 head b434a07 ... wrangler deploy from a clean checkout of b434a07\"); `version-history.csv` row moneypenny 0.5.6; `portfolio/FINAL-REPORT-2026-12-13.md` (deploy d5955493, rollback cb656131 = 0.5.5); `docs/STATUS-2026-12-12-1520GMT.md` (\"Deployed from PR 17 head b434a07\"). Caveat: b434a07's own `src/worker.js` header still says the FX cron is not deployed yet, so that comment was stale at that commit. The live Worker bytes are UNVERIFIED (nothing was fetched live).
- Worker IT Services gate (`src/worker.js`): the sweep is skipped only on a global stop. Test R5-7 checks the gate in the source text; removing it fails the test (mutation check below).

### Cron (wrangler.toml [triggers] crons = ["*/5 * * * *", "0 */6 * * *"]; `scheduled()` runs one job per cron string, `cronJob` in src/scheduled.js)
- "*/5 * * * *": the game notices and the settle sweep (per tenant), then the IT Services credit sweep. Any other cron string runs nothing and logs `unknown_cron`.
- "0 */6 * * *": `runFxRefresh`, the existing `refreshRates` with the production source (er-api first, fawaz as fallback). This is the same chain as the 12 Dec 2026 deploy (b434a07, `refreshFx`). The wiring file differs (that deploy used src/cron.js; this code uses src/scheduled.js). The exact live minute is UNVERIFIED; the registry records runs at 2026-12-12T18:00:23Z and 2026-12-13T00:00:23Z (portfolio/FINAL-REPORT-2026-12-13.md line 26), which fits `0 */6 * * *`.
- The Hub off-switch: BOTH jobs read it the way the HTTP routes do (`hubStop` in src/scheduled.js). While it is not "on", or cannot be read, the job does nothing and reports `skipped`. The IT Services sweep is also skipped when the notice job is stopped by the switch.
- A tenant's kill switch: a tenant with `kill_switch` on gets no notice and no sweep from the cron (`tenants_paused` counts them). Other tenants run. The IT Services credit sweep is NOT skipped for a paused tenant (it is global and delivers money already captured). For that tenant's captured payments, the calls IT Services makes with the tenant's keys are refused by MoneyPenny's HTTP routes (src/api.js answers 503 `paused` to every call except admin keys), so IT Services keeps the row pending and retries it with back-off. IT Services gives up after 10 attempts (back-off up to 60 minutes, about five hours in total). After that the row is dead and needs a requeue on IT Services (`?requeue=1`). The only alert is that log line and the dead count; there is no owner e-mail. A kill switch left on for longer than about five hours leaves such rows dead.
- Notices (`src/outbox.js` drain): (a) an endpoint with a product gets only that product's events; an endpoint with no product gets every event; (b) only events that have an eligible active endpoint are read (the product filter is in the SQL); (c) each endpoint that acked is recorded in `outbox_delivered` (migration 0008), so an acked endpoint is never sent the same event again (test R5-4); (d) an ack is HTTP 200 AND a JSON body with `ok:true`; any other answer is tried again later with back-off, and after 10 tries the event is dead (see round 5). The console's `game.paid` receiver answers `200 {"ok":true}` on success (functions/_lib/pay-core.ts onEvent).
- The cron sends `game.paid` only (`NOTICE_TYPES`). Refunds and conversions wait for a person.
- IT Services call: only HTTP 200 with `ok:true` counts; `not_configured` when `ITS_BASE_URL` or `RECONCILE_KEY` is unset; `not_https` for a non-https address.
- Each 5-minute run writes one `sweep` audit row per tenant (about 288 rows a tenant a day). Stated, not changed in this round.

### Product binding (round 2 MJ-4, MJ-5; round 3 M-3)
- Setting `product_binding_enforced` (default 0 = OFF). With it OFF a deploy changes nothing for live keys.
- With it ON: a bound key is refused (403 `product_mismatch`) for another product named in the body or query, and for a game_pay route that names its game by `order_ref` (the game's own product is read from its record). Unbound keys are never checked.
- NOT covered, even with the setting ON: spend (reserve, reserve_item, capture, release), refund, payment_confirmed, link routes that name a token (GET link, link/start), and any route that names only a hold, order_id or payment id.
- Read-only route `GET /v1/admin/key_bindings` (admin scope): each key's id, scope, status and product. No secret.

### Owner pre-deploy checklist (ordered; the PR body carries the same text, and README.md points here; secret NAMES only, no values)
1. Live triggers (HARD STOP): list the live Worker `moneypenny` triggers (Cloudflare dashboard or the wrangler output for the live version). The live set must hold the 5-minute cron and the 6-hourly FX cron. If the live FX cron uses another string, change `wrangler.toml` and `CRON_FX` in src/scheduled.js to the live one before deploy. If the live set holds any other cron, add it to `cronJob` before deploy. UNVERIFIED until checked.
2. RECONCILE_KEY on BOTH Workers: the Worker `moneypenny` and the IT Services Pages project, same value. Without it the IT Services half does nothing (`not_configured`).
3. ITS_SITE_KEY on the Worker `moneypenny` (the rail is real only when ITS_BASE_URL, ITS_SITE and ITS_SITE_KEY are all set; `src/itservices-rail.js` railFromEnv). Without it the rail refuses every call, and the new 5-minute cron then moves pending rail orders to failed after 8 tries (`src/gate.js` MAX_ATTEMPTS), emitting `rail.dead_letter`. No money moves. Orders not yet sent to the rail (status pending_rail; they have no pay URL, so nothing can have been paid through them) are left failed. Check the secret is set before the cron runs.
4. Endpoint registration: the console's `game.paid` endpoint is registered and active (`POST /v1/admin/webhooks`, with the product if wanted), and the console has the same `MNP_WEBHOOK_SECRET`. Without it no notice is sent.
5. Product binding stays OFF in this release. Do not set `product_binding_enforced`. A key bound to one product is refused (403 `product_mismatch`) for every other product named in a request (`src/api.js:227-233`), and the console signs every game call with ONE shared key (`MNP_KEY`, corporate-console `functions/_lib/pay-core.ts`). So switching the gate on would refuse the other games' calls. A per-game console key is not supported yet (a known limit, not ticketed). `GET /v1/admin/key_bindings` (admin scope) is for inspection only: it lists each key's id, scope, status and product, with no secret.
6. FX identity: the live 6-hourly job must be `refreshRates` with the chain er-api then fawaz (as in moneypenny PR 17 head b434a07 and in `runFxRefresh` here). If the live code is different, stop and review before deploy.
7. Deploy order: IT Services first (itservices-site PR 13 is already merged; nothing to deploy from this PR), then Moneypenny 0.5.7, then corporate-console 0.4.18. The console wording goes out only after the cron is seen running (step 8).
8. After the deploy, check the Worker logs: `job: scheduled` every 5 minutes with `its_credit_sweep` ok:true, and `job: fx` every 6 hours with ok:true. Only then ship the console (step 7).
9. Rollback: redeploy the previous Worker version (recorded before this deploy). Removing `[triggers]` stops both crons without a code change. Whether a Worker version rollback also restores the earlier trigger set is UNVERIFIED (check the dashboard). Migration 0008 is additive and harmless to leave. A rollback to 0.5.5 re-sends pending events to endpoints that already acked under 0.5.7 (the old drain has no per-endpoint record): duplicate notices, not double credit, because the console is idempotent.

### Known limits (stated in round 6, not changed)
- Ordering trade-off (B5 MP-m1): untried events go newest first, so an older untried event waits behind newer ones. Under a flood of more than 50 new events per 5 minutes, an older untried event is not sent until the flood stops. Fresh notices are not held back.
- Dead events are logged, not alerted (B5 MP-m2): after the 10th failed try an event gets one log line. There is no alert, no owner e-mail, and `health()` does not list it (rail dead letters only). Recovery is through the console `/pay/check` path or the payee page.
- The gate test is text-only (B5 MP-m3): R5-7 reads `src/worker.js`. The behaviour of the gate is checked by mutation B (the gate replaced by `(false)` makes R5-7 fail), not by the test itself.
- FX fallback (B5 MP-m4): the chain goes to fawaz only on a fetch or band error. A rate that er-api returns outside the 50 % band is rejected (`rate_rejected`) without trying fawaz, so no new rate is stored for that 6-hour run.
- IT sweep overlap (A5 m-6): the sweep runs outside the Durable Object queue. If one run lasts longer than 5 minutes, two runs can overlap. Its request has a 20-second timeout. Replays are idempotent (payment route key `pay:<route>:<payment_ref>`), so no double credit.
- Rows are not pruned (A5 m-7): `outbox_delivered` (migration 0008) keeps every row. Volume is a few notices a day.
- The sweep now recurs every 5 minutes (A5 m-8): before 0.5.7 it ran only when an admin called it.
- Trigger minute and rollback behaviour are UNVERIFIED (checklist steps 1 and 9).

### Tests
- `test/payfix5-round5.test.js` (new, round 5): R5-1 to R5-7 (see the round 5 section above).
- Earlier files unchanged: `test/payfix1-scheduled.test.js`, `test/payfix1-keys.test.js`, `test/payfix1-retry.test.js`.
- Full suite on this head (this branch head, with the round 7 edits; `npm test`, measured 19 Dec 2026): 491 tests, 489 pass, 2 fail. The same two fail on master 64ddd1d (436 tests, 434 pass, 2 fail). The 2 are RS3 (`test/rupee.test.js`) and the secret-scan test in `test/convert-widget.test.js`; both also fail on master (see below). Round 5 adds 7 tests.
- Failing on master before this change and not changed here: `test/rupee.test.js` (RS3) and the secret-scan test in `test/convert-widget.test.js`, both because `docs/TESTING-HISTORY.md` has a rupee amount in the form the test forbids and a long hex string.

### Not covered (honest limits)
- The Worker `scheduled()` entry point runs only on Cloudflare; it was not run here. Each branch is checked by reading and by the functions it calls. No live check that either trigger fires.
- The sweep runs inside one transaction with its rail calls (up to 25 orders, 4 s each, every 5 minutes); money requests wait while a slow run holds the single writer. Known since round 4; not changed here.
- The sweep sub-steps are not batch-bounded (`sweepHolds`, `expireLots`, `expireOrders`, `expireApprovals`); tenants beyond 200 are not reached.
- A crash between an ack and its `outbox_delivered` record can send that event once more (the console receiver is idempotent).
- A long run (up to 50 sends x 8 s) can make queued runs pile up (no double send).
- The webhook sender does not check the resolved IP (only admin-registered endpoints can receive).
- The C4 claim (a retry reuses the order) holds only while the earlier order is pending with the same pack, currency and payer.
- Not run here: any live call, deploy, or payment.


## 0.5.6 - 2026-12-18 (PAY-FIX-1 first build; SUPERSEDED by 0.5.7, the number is recorded as already deployed on 12 Dec 2026 in the portfolio, so it is not reused)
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
