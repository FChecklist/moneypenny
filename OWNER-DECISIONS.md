# Open decisions (section 11 of the assessment) and what Phase 0 assumed

Nothing here is final. Every default is a setting and can change without code.

| # | Decision | Default used in Phase 0 | Where to change |
|---|---|---|---|
| 1 | Name and code | The `product_name` setting is not shown, and no payer output reads it. Receipts show each product's own brand name (src/invoice/render.js:132; src/invoice/products.js:27-57). The receipt link carries the host `moneypenny.corporatetambola.com` (default at src/api.js:144; the link is printed at src/invoice/render.js:220) (default Corporate Credits, src/settings.js:9). Code MNP. No trademark check done. Home `Moneypenny.corporatetambola.com` is not set up. Whether IT Services gets code KSH or MNP is open. | `product_name` |
| 2 | Public repo | Not created. Code is written to be public: no secrets, rules in the database, all-rights-reserved LICENSE. | owner |
| 3 | Real price plus credit balance (no "was/now" price) | Yes: the API only ever deals in the real order amount and the credit applied. | product copy |
| 4a | Welcome bonus | **Once only** per person | rule `mode: once` |
| 4b | Lifetime bonus cap per person | **800 credits (US$8)** (assessment said about US$7 to US$10) | `bonus_lifetime_cap` |
| 4c | Bonus pays at most | **50%** of one order | `bonus_max_order_pct` |
| 4d | Bonus spendable | only after the first real paid purchase | `bonus_needs_paid` |
| 5 | Commission base | **Cash received only.** A fully credit-paid order earns none. Orders paid from *bought* credits are still open: the calling product decides whether to send the event and with what `cash_minor`. | rule `pct_cash_bps` |
| 6 | Partner Circle as the commission engine | Not connected. A demo commission rule exists (10%, placeholder). | rule |
| 7 | Conversion policy | **OFF.** If switched on: 7-day spend hold, 7-day convert hold, minimum 1,500 credits (US$15), tax rate must be set first. No payout code exists. | `conversion_*`, `tds_rate_bps` |
| 8 | Start Phase 0 | Done (this build). The CA letter is not sent by this build. | owner |

Design rules from the owner (17 Nov): Moneypenny is a separate product, linked to games and other products by API only, with no end-user login or page. It is the complete credit register (rates locked per entry, real-money value, TDS/GST fields, outside payment id). Conversion is a calculating skeleton behind a stub payment rail, off by default. Payments reach it only through IT Services' `purchase` key.

Added 17 Nov (gate and rates), all settings:
- Currency name default "Credits" (src/settings.js:10; tenant setting; no $ sign as the unit). A tenant that already stores "Moneypenny" keeps it, and payers see it on the balance, widget, quote and convert line. The trademark check applies to any name shown to users.
- Daily rate: fixed per UTC day. **No approval gate on jumps** (owner ruling 17 Nov): a big but valid move is accepted and only noted. A rate that is missing, zero, negative or not a number is rejected, yesterday's rate is kept and an alert (`fx.rate_rejected`) is raised. The last good rate is used up to 24 hours (`fx_max_age_hours`; owner decision 27 Nov 2026, was 72), then new INR orders pause (USD still works). Rate = USD/INR at 00:00 GMT for the UTC day; an order keeps its rate 120 minutes; margin 5%; a late payment is credited at the then-current rate. Real sources: Exchange Rate API (`er-api`), then fawaz currency-api (`fawaz`) as fallback. INR orders are refused (503 `rate_source_not_configured`) while the active rate came from the stub.
- FX margin default **5%** (`fx_margin_bps` 500, a tenant setting). INR prices round up to the whole rupee.
- Order lock: **120 minutes** (`rate_lock_minutes`). Inside it an order keeps its rate and credits. After it an unpaid order is marked failed, but a payment that still arrives is credited, re-priced at the then-current rate (money is never kept without credits).
- Commission needs the sale's payment id, pays once per sale, and has caps: `commission_max_per_event` (50,000 credits = US$500) and `commission_daily_cap` (500,000 = US$5,000 a day per tenant).
- Not done: chargeback of a payment that paid an order's cash part; money refunds for credits returned to a lot after an order cancel.

Other numbers I had to pick (please confirm or change):
- INR rate: 7,000 paise per US$1 (₹70). The real rate is unknown. (`inr_paise_per_usd`)
- Bought credit lasts 365 days; bonus 365 days; commission never ends; returned credits last to 23:59:59.999 IST on day 365 from the day they are given back (owner ruling 5 Dec 2026, below; was "at least 30 days").
- Hold: 15 minutes, plus 5 minutes of grace for a late payment.
- Smallest cash left to pay after credits: ₹1 (100 paise). USD: none.
- Demo welcome rules: account 100, first game created 200, first game paid 200, first game completed 200 (700 in all, under the 800 cap).

Open risks that need a person, not code: the CA questions in section 7 of the assessment, Razorpay's view on selling credits, the trademark check on the name, tax on bonus credits.
- Bonus unlocks once a person has real paid value of US$1 (100 credits) on record, net of refunds and chargebacks. (`bonus_unlock_min_credits`)
- Conversion calculates in INR by default, needs a person's approval, and TDS is rounded up.

- Recorded 23 Dec 2026 (owner answer A on D-18, decision pack): every invoice prints exactly "GST is not applicable" (src/invoice/render.js GST_LINE, 0.5.9, not deployed). Invoices are kept as the law requires and never auto-deleted (D-15 answer A). Receipts read US$, never "USD".
- Not recorded (0.5.8): owner and CA approval of the Receipt classification (docs/INVOICE-SPEC.md section 4 is a proposal). Nothing in this repo or the PR approves it.
- Open for 0.5.8 (payer wording, not deployed): the INR convert line shows a rupee amount for a tenant with conversion on and TDS set. Owner and counsel must approve that line (the terms setting calls credits "an artificial in-product currency", src/settings.js:13). The Receipt relabel also needs the owner or CA to approve the document type (numbering and stored kind are unchanged: src/invoice/engine.js:40-44, migrations/0006_invoices.sql:27).
- FX: no approval gate on rate jumps (owner ruling holds). Only a technical sanity check: the rupee rate must be ₹10 to ₹500 per US$ and within 50% of the last good rate, otherwise the feed is treated as bad, the last good rate is kept and an alert is raised. A person can fix a bad day with `node scripts/fx.js override <code> <rate> "reason"` (for the rupee: code "INR", rate 70.5) (history is kept).

## Owner ruling 5 Dec 2026: returned credits (0.4.2)

Quoted: "the refund is also in moneypenny games credits valid for 365 days and will expire at the end of the 365th day"; "365 days is from the cancellation date only if complete payment was done"; "no refund applicable if payment not done".

- A cancelled game's credits come back through `POST /v1/refund` `type:"order"` (the console calls it right after it sees the cancel, so the day of the return is the cancellation date).
- They are valid to 23:59:59.999 India time (IST, UTC+5:30) on day 365 counted from that date. Setting `returned_expiry_days` (365). It replaces `reinstate_min_days` (30), which is no longer read.
- A returned lot is never made shorter: if the credits it came from would have lasted longer, the later end is kept; a lot with no end keeps no end.
- Only a completed order (hold captured, cash part fully paid) gets anything back. Not captured, or cash only partly paid: 409 `hold_not_captured`, nothing returned.
- Open for the owner: bought, bonus and commission lots still end at the exact moment `*_expiry_days` after they were made (for example a purchase at 10:00 IST ends at 10:00 IST a year later), not at the end of the day. Not changed here.
