# Parity map with Corporate Tambola (REG-S1381, 31 Dec 2026)

Corporate Housie (Tambola) is the reference game. Its feature list is mapped here. The games' own maps are in corporate-bingo/docs/PARITY_MAP.md and corporate-luckydraw/docs/PARITY_MAP.md. Go-live evidence is in docs/GO_LIVE_CHECKLIST.md in this repository.

Status words: ADOPTED, ADAPTED (say how), NOT APPLICABLE (say why), TODO, NOT CHECKED. Evidence was checked on 31 Dec 2026 from this repository, its CI and public pages only. Credit ledger API only; no game or player screens.

| # | Tambola feature | Status | Note and evidence |
|---|---|---|---|
| 1 | Brand kit header, footer, six-item menu, games bar | NOT APPLICABLE | game feature; this repo has no game screen |
| 2 | Footer: Version + release date (time IST) | NOT APPLICABLE | game feature; this repo has no game screen |
| 3 | Employee ID cleaner (NFKC, A-Z 0-9, 30 cap, old games unchanged) | NOT APPLICABLE | game feature; this repo has no game screen |
| 4 | Email cleaner (case-insensitive) | NOT APPLICABLE | game feature; this repo has no game screen |
| 5 | Email ID list criterion (Employee ID or Email ID, list decides) | NOT APPLICABLE | game feature; this repo has no game screen |
| 6 | Same person after cleaning flagged in list check | NOT APPLICABLE | game feature; this repo has no game screen |
| 7 | Game log kept 365 days, personal data erased within 24 h | NOT CHECKED | The ledger is append-only (README); how the game-log and 24 h rules apply is an owner decision. |
| 8 | 5 organizer steps + Game dashboard | NOT APPLICABLE | game feature; this repo has no game screen |
| 9 | Game ID always shown; status pills with plain banners | NOT APPLICABLE | game feature; this repo has no game screen |
| 10 | Host and Co-host sign-in, roles, limits | NOT APPLICABLE | game feature; this repo has no game screen |
| 11 | Family Passes | NOT APPLICABLE | game feature; this repo has no game screen |
| 12 | Open join (Name, Mobile, Email) | NOT APPLICABLE | game feature; this repo has no game screen |
| 13 | Approvals by role | NOT APPLICABLE | game feature; this repo has no game screen |
| 14 | Check-in 'I am here' | NOT APPLICABLE | game feature; this repo has no game screen |
| 15 | Links: common / personal / family / Co-host / Host | NOT APPLICABLE | game feature; this repo has no game screen |
| 16 | Payment lifecycle (Pay now / copy link, pending, paid) | NOT CHECKED | Holds (capture and release) per README; the payment-rail link not checked here. |
| 17 | Rehearsals | NOT APPLICABLE | game feature; this repo has no game screen |
| 18 | Claims, claim pause, heartbeat and claim signal | NOT APPLICABLE | game feature; this repo has no game screen |
| 19 | Prizes: tags, 1-5 wins, gift, worth | NOT APPLICABLE | game feature; this repo has no game screen |
| 20 | Full House 1st-5th, Super Bumper, A/B ticket | NOT APPLICABLE | game feature; this repo has no game screen |
| 21 | 24 h erase | NOT CHECKED | Same as row 7: needs an owner decision for an append-only ledger. |
| 22 | Thank-you and Game completed pages (Share + WhatsApp) | NOT APPLICABLE | game feature; this repo has no game screen |
| 23 | Rules row only inside the game | NOT APPLICABLE | game feature; this repo has no game screen |
| 24 | Retro / Modern minimal player look | NOT APPLICABLE | game feature; this repo has no game screen |
| 25 | Previous-screens link | NOT APPLICABLE | game feature; this repo has no game screen |
| 26 | Consent version safe | NOT APPLICABLE | game feature; this repo has no game screen |
