# Testing history: moneypenny

Last updated 17 Dec 2026.

Repo: `FChecklist/moneypenny` (Corporate Moneypenny credits service), default branch `master`. Local clone HEAD at collation: `256b26b18` (12 Dec 2026, merge of PR #18, docs/status-2026-12-12-1520gmt).
Product: P04 Moneypenny credits, with IT Services and the Razorpay payment chain (see master note section 5). Payment reference IDs are deliberately not copied here; they are in the registry rows named below.

## 1. Scope and sources

- **Window:** 18 Oct 2026 to 17 Dec 2026. Registry dates are as written in `tests.csv`. CI dates are UTC.
- **Master note (source of truth for the collation):** https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md (sections 5, 15, 19, 20).
- **Registry rows used:** `tests.csv` rows 9, 10, 27, 28, 29, 41, 85 and 130 (the CI "latest run" row). The file is `C:/ct/ops-reg-testing/tests.csv` on the collation machine; row numbers are file line numbers.
- **CI source:** per-repository run data collected on 17 Dec 2026 with `gh run list`. 175 runs, all in window. No test suite was re-run for this document.
- **Layers:** unit, integration, e2e, browser/UI, API, security, performance, independent audit, live smoke check. `unverified` means the source does not give that value.

## 2. Dated test and check runs

| Date | Layer | What | Count or result | Commit | Source |
|---|---|---|---|---|---|
| 20 Nov 2026 | independent audit | Auditor falsifiability run: single-change mutations, then restore | 323 tests; pass | ea2469c | tests.csv row 10 |
| 27 Nov 2026 | CI (npm test, consistent with CI) | Credits service test suite | 304 of 304 pass | cd3218b | tests.csv row 9 |
| 5 Dec 2026 | live smoke check | Credits worker after the dark deploy (four read-only and gate checks) | PASS, 4 checks. Rail check off by design | 7936165 and 511142a | tests.csv row 27 |
| 5 Dec 2026 | live smoke check | Checks after go-live steps 6 to 8 (health, database, rail, IT Services ping, auth gates) | PASS, 5 checks. One check (the step-6 outbox check with the reconcile key) NOT RUN, because the key was not on the laptop | ead9d52 | tests.csv row 28 |
| 5 Dec 2026 | real money (owner live test) | One live payment of Rs 1 through the payment chain, with IT Services invoice and credit outbox | PASS after 2 fixes. One real-money test in the window. Payment and order references are in tests.csv row 29, not copied here | ead9d52 and IT Services commit a3c1464 | tests.csv row 29 |
| 10 Dec 2026 | unit | Credits service suite on the test-only branch test/skip-claude-worktrees (PR #16, not merged) | 408 of 408 pass | 297ab2a | tests.csv row 41; audit-reports/2026-12-10/steps/P4-moneypenny-itservices-razorpay-100.csv |
| 12 Dec 2026 | unit and integration (wiring) | Runtime FX refresh and cron job, with provider fetch stubbed (5 runtime checks FX-R1 to FX-R5); wiring checks FX1 to FX4 | 5 runtime and 4 wiring pass. FX-R3: both providers fail, nothing stored, alert queued. FX-R4: failed refresh logged, invoice delivery not called | 6e49c4841 | tests.csv row 85; CI run 48975125031 (as cited); projects/P04/CURRENT_STATUS.md |
| 12 Dec 2026 | CI | "tests" workflow, latest run on master | success | 256b26b18e3eee38910e389021de0456df7f822a | tests.csv row 130; https://github.com/FChecklist/moneypenny/actions/runs/48990696710 |

Audits: the independent audit above is the only audit row in the registry that names this repo that was read. Master note section 16 names no moneypenny audit; `audits.csv` was not checked row by row for this repo, so further audit coverage is `unverified`.

Security, performance, e2e and browser/UI: no run row is in the registry for this repo in the window. These results are `unverified` (none recorded).

## 3. CI run counts per workflow in window (18 Oct to 17 Dec 2026)

Source: per-repository run data, 17 Dec 2026.

| Workflow | Runs | Success | Failure | Cancelled or skipped | Oldest to newest (UTC) |
|---|---|---|---|---|---|
| tests | 175 | 155 | 20 | 0 | 17 Nov to 12 Dec 2026 |

Total: 175 runs in window. Red-run counts are not test-case counts.

## 4. Latest run per workflow

| Workflow | Date and time (UTC) | Commit | Branch | Conclusion | Run URL |
|---|---|---|---|---|---|
| tests | 12 Dec 2026 15:19 | 256b26b18e3eee38910e389021de0456df7f822a | master | success | https://github.com/FChecklist/moneypenny/actions/runs/48990696710 |

## 5. Known failures and flaky results

**Owner-named (master note section 15):** none for this repo.

**Failed runs (from the run data and master note section 5):**
- Two "tests" runs failed on 12 Dec 2026, on SHA e38a50211 and a0ac6dadd. Their commit titles are about the exchange-rate refresh, which the registry marks "not deployed" (v0.5.6). The failing job was not read, so the cause is `unverified`.
- 20 of 175 runs failed in the window in total. Their causes are `unverified` beyond the two above.

**Faults found during the 5 Dec 2026 live payment test (tests.csv row 29):**
- The Razorpay webhook signature check failed on IT Services from about 21 Nov 2026 (the row records 108 bad and 2 good signatures). The payment was filed by reconcile instead.
- A Cloudflare zone rule blocked the custom domain for the IT Services call (bare 403). The route was switched to a workers.dev address. The row says this was fixed by the switch.
- A small fault: the invoice payment reference was stored in lower case.

**Flaky results:** none recorded in the registry. Whether any red run was later green on the same code is `unverified`.

## 6. How to run each suite

These are the commands in `package.json` and the README "Try it" section. They were not run for this document.

From `package.json` scripts:
- `npm test` (`node --test "test/*.test.js"`; the README says it runs all tests in memory in a few seconds)
- `npm run seed` (`node scripts/seed-demo.js`; writes a local demo database and prints keys once)
- `npm run dev` (`node scripts/dev-server.js`; local admin on port 8787)
- `npm run reconcile` (`node scripts/reconcile.js`; credits still owed, read-only report)
- `npm run scan` (`node scripts/scan-words.js`)
- `npm run rules-doc` (`node scripts/gen-rules.js`; regenerates the rules document)
- `npm run fx` (`node scripts/fx.js`)

The README says Node 22.5 or newer is needed.

## 7. Gaps and open owner steps

**Gaps (never tested, or not recorded):**
- No repeat real-money test. The one Rs 1 test (5 Dec 2026) is the only real-money test in the window (master note section 5 and 20).
- One live check from 5 Dec (the step-6 outbox check with the reconcile key) was not run.
- The registry lists the payment switches as all OFF in `checklists/CL-MONEYPENNY-PAYMENTS.csv`. The "VERSIONS.csv" wording says "live end to end". This conflict is recorded in `checklists/DISCREPANCIES.md` in the registry (master note section 5). It is a registry question, not resolved here.
- No security, performance or e2e record in the registry.

**Owner steps still open that concern this repo:**
- **M1.** Real-money tests: credit pack price, cancel-to-credit and credit reuse. Master note section 19 lists it under the commercial line and does not name the repo; it is listed here because it tests the credits flow. Status: open.
- **M2 to M7** (legal wording, payee sentence, retention periods, per-product pricing, payee rule and go-live per product). Master note section 19 lists them as open without naming a repo. Status: open.

## 8. Master note

Full collation for all products, with the audit verdict table, known failures and gaps:
https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md
