# Corporate Moneypenny GO-LIVE CHECKLIST (REG-S1381 evidence pass, 31 Dec 2026)

Rule: a row is ticked only with evidence named here. Nothing in this file is a pass that was not seen.
Legend: `[x]` proven by the named check on the exact head stated; `[~]` partly proven (scope stated); `[ ]` NOT CHECKED or NOT DONE (reason given); `[-]` not applicable (reason given).

## Status on 31 Dec 2026 (read this first)
- Checked: git HEAD 5eba445 on master (the default branch); CI run 52453815832 (test job) succeeded on that head; the live health endpoint was read over HTTP on 31 Dec 2026.
- Known conflict: README and CHANGELOG 0.5.20 say not deployed / nothing is live, but the live /health endpoint answers. Owner to confirm the deployed state. Not edited here.
- Not checked: the payment rail secret setting, any signed API flow, the register.
- Rows A-N follow the games' master go-live checklist (corporate-bingo/docs/GO_LIVE_CHECKLIST.md). Rows are kept here even when they do not apply, so each has a reason.

## A. Identity and lists
- [-] A1 Employee ID cleaner: NFKC, uppercase, A-Z 0-9 only, 30-character cap, empty refused in plain words
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A2 ID cleaner used on every path that takes an ID
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A3 Email cleaner: NFKC, trim, inner spaces removed, lowercase; ID cleaner never applied to an email
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A4 Duplicates that appear only after cleaning are flagged, never silently dropped
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A5 Hint text on screen: 'The system will read this as ...'
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A6 Games created before the deploy instant keep their old behaviour
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A7 Criterion choice: Employee ID or Email ID (one criterion per game)
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)
- [-] A8 Test addresses only demoN@demo-test.invalid; test games tagged TEST-RUN
  - not applicable: no ID or list screens; the service is an API with no end-user login or page (README)

## B. Organizer
- [-] B1 Step 1: date and time, occasion, time zone, how the game starts, who calls the numbers
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B2 Step 2: audience, validation, criterion, list upload or paste, optional list check
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B3 Step 3: tickets, prizes, win counts and per-game prize rules
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B4 Step 4: brand and breaks (logo, breaks, public link)
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B5 Step 5: check and publish with warning and read-back; role emails; payment; rehearsals
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B6 Game dashboard: Game ID, status pills with plain banners, share card, ready check, payment, prizes
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B7 Links back to previous screens, remembered per browser
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)
- [-] B8 Games opened in the new console behave (drafts resume, live games keep the old console)
  - not applicable: no organizer screens; the service is an API with no end-user login or page (README)

## C. Roles
- [-] C1 Host: sign-in, same game link, limit, can change like the organizer
  - not applicable: no role screens; the service is an API with no end-user login or page (README)
- [-] C2 Co-host: sign-in, limit set by organizer or Host, invites, admits only own people, no payment
  - not applicable: no role screens; the service is an API with no end-user login or page (README)
- [-] C3 Family Passes: host card, member needs no ID or passcode, approval, 15-minute cutoff
  - not applicable: no role screens; the service is an API with no end-user login or page (README)
- [-] C4 Every role screen says who approves whom; role chips
  - not applicable: no role screens; the service is an API with no end-user login or page (README)
- [-] C5 Authorization: nobody approves themselves; approver cannot act on another game; negative tests
  - not applicable: no role screens; the service is an API with no end-user login or page (README)

## D. Join and approvals
- [-] D1 Listed ID or email join: no extra information asked
  - not applicable: no join or approval screens; the service is an API with no end-user login or page (README)
- [-] D2 Open join: name, mobile, email, referral ID, cap; a duplicate returns the same ticket
  - not applicable: no join or approval screens; the service is an API with no end-user login or page (README)
- [-] D3 Not on list: approval by role; first decision wins; 30-minute limit; polite decline; re-ask
  - not applicable: no join or approval screens; the service is an API with no end-user login or page (README)
- [-] D4 Consent (version safe, stale page asks to reload), check-in, rehearsal join
  - not applicable: no join or approval screens; the service is an API with no end-user login or page (README)

## E. Before the game (participant)
- [-] E1 Landing, not-listed, waiting, ticket before start, family waiting, rehearsal, reconnect
  - not applicable: no participant screens; the service is an API with no end-user login or page (README)

## F. During the game
- [-] F1 Timer cadence, no repeats, same numbers on every device, last numbers, 'X of 90 called'
  - not applicable: no live game play; the service is an API with no end-user login or page (README)
- [-] F2 Crossing numbers, Ticket A/B switch, Retro and Modern look, phone, tablet and laptop
  - not applicable: no live game play; the service is an API with no end-user login or page (README)
- [-] F3 Claims: claim, bogey question, checking, correct, wrong, late, simultaneous claims, auto pause and resume
  - not applicable: no live game play; the service is an API with no end-user login or page (README)
- [-] F4 Super Bumper and Super Ticket; game ends when all prizes are claimed
  - not applicable: no live game play; the service is an API with no end-user login or page (README)

## G. After the game
- [-] G1 Thank-you page (share), you won, game completed, 30-minute message, completed report email, delete
  - not applicable: no after-game pages; the service is an API with no end-user login or page (README)

## H. Messages and language
- [~] H1 Plain English; 'the system' not 'we'; 'close group' never 'private'; guide entry for every refusal; no raw error codes
  - evidence (partly): CI test job succeeded on the head 5eba445 (run 52453815832); its steps are npm test and npm run scan, and test/payer-wording.test.js is in the repo. Scope: payer output wording only.

## I. Look and feel
- [-] I1 Same look as the approved mock; brand header and footer; version and release date/time (IST) on every page
  - not applicable: no pages or screens; the look and version-stamp rules apply to web pages
- [-] I2 Side-by-side comparison against the mock for every screen; gap report
  - not applicable: no pages or screens; the look and version-stamp rules apply to web pages

## J. Payment and data
- [ ] J1 Payee and payment rules; TEST games take no live payment; pay-later link works
  - NOT CHECKED: The rail connects only when the ITS_* settings are set (wrangler.toml). Whether the secret is set, and the test-game rule, were not checked. No secret value was read.
- [ ] J2 Personal data erased within 24 h; game log kept 365 days; consent, privacy, terms and DPA pages truthful
  - NOT CHECKED: README says the ledger is append-only and hash-chained. How the 24-hour erasure row applies to an append-only ledger needs an owner decision. Not checked.

## K. Tests (every release)
- [x] K1 Unit, logic, wire and smoke tests
  - evidence: CI test job succeeded on the head 5eba445 (run 52453815832): npm test, MNP_DB=do npm test, npm run scan.
- [~] K2 Regression of all earlier features
  - evidence (partly): The same suite ran on 5eba445. Regression of earlier features was not reviewed separately.
- [-] K3 Streamed scenario matrix of at least 1,000,000 distinct scenarios
  - not applicable: the 1,000,000-scenario matrix is a game-play matrix; this service has no game play (owner to confirm the equivalent)
- [ ] K4 One deliberate break per new rule (red, then green)
  - NOT CHECKED: The mutation and base-proof jobs were skipped on run 52453815832, so the break check is not proven for this head.
- [ ] K5 Full suites on the cloud (results branch read)
  - NOT CHECKED: No cloud suite run is recorded for this head.
- [ ] K6 Typecheck: 0 errors
  - NOT CHECKED: test.yml has no typecheck step. Not run here.
- [-] K7 One-browser check at 360, 768 and 1280 px, light and dark
  - not applicable: no browser UI in this repo
- [ ] K8 Skeptic audit with no open confirmed problem
  - NOT CHECKED: Skeptic audit not run in this check.
- [-] K9 Live-game gate: 0 live games and no campaign window
  - not applicable: no live game runs from this repo
- [ ] K10 Deploy with rollback id noted
  - NOT CHECKED: CHANGELOG 0.5.20 says NOT deployed. No deploy or rollback id is recorded in the repo.
- [~] K11 Live smoke test on the real site
  - evidence (partly): HTTP check on 31 Dec 2026: GET https://moneypenny.corporatetambola.com/health returned 200 with ok true, db true, rail ok true, fx fresh. The README says 'Not deployed. Nothing is live.' This conflicts with the live answer and is not resolved here.
- [ ] K12 version.json equals the deployed commit
  - NOT CHECKED: No version or commit stamp was checked; the health answer shows none.
- [ ] K13 Register row and checklist updated
  - NOT CHECKED: Register rows were not checked from this repo.

## L. Master console
- [-] L1 Same look as the games; games bar; per-game rows from the game configuration
  - not applicable: master console rows belong to corporate-console
- [-] L2 Sign-in: code valid 30 minutes; stays signed in until sign-out; case-insensitive email
  - not applicable: master console rows belong to corporate-console
- [-] L3 'Data deletion' claim true per game, or softened; Lucky Draw 'coming soon' until built
  - not applicable: master console rows belong to corporate-console
- [-] L4 Billing per game; bridge to games only after keys are set (owner step)
  - not applicable: master console rows belong to corporate-console

## M. Campaign (Tambola, then each game)
- [-] M1 Layer A: 1,000 games x 10 players
  - not applicable: campaign runs belong to the game repos
- [-] M2 Layer B: 100 use cases in local Chromium
  - not applicable: campaign runs belong to the game repos
- [-] M3 Layer C: 25 cases on the real site, then cleanup of TEST-RUN games
  - not applicable: campaign runs belong to the game repos

## N. Lucky Draw
- [-] N1 Lucky Draw: own site, rules, lifecycle, payment, roles, claims, prizes, console row, and all of A-K
  - not applicable: Lucky Draw rows belong to corporate-luckydraw

