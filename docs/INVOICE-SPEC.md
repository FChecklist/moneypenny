# Invoice specification — ALL products, ONE engine in Credits (owner, 4 Dec 2026)

> Renamed in 0.5.8, not an owner decision of 4 Dec 2026: the currency name in this spec is now "Credits" and the layout below is the 0.5.8 receipt. The owner quotes above section 0 keep their old words.

Read this before building or changing any invoice, receipt or payment e-mail in any product.
Approved look: `invoice-design/Corporate-Tambola-Invoice-APPROVED.html` (sample figures only).

Owner orders, 4 Dec 2026 (quoted):
- "Approve format"
- "use the same format for all the products with relevant changes"
- "have a proper instructions stored how the invoice to be generated"
- "there has to be a moneypenny credit transaction ID that is specific to each game so that our internal accounting is easy"
- "keep indian and foreign currency invoices differentiated for accounting and tax purposes"
- "store and apply specs of invoice for all products: hoa, rwa, bingo, housie, projects, startup, dpdp — rather than making seperate code for all, make invoice in moneypenny credits that flows to respective product — so after payment is done the invoice flows from moneypenny credits to respective console / product / user — and emailed to respective user via that product email"

## 0. The one rule: one invoice engine, in Credits
- **Invoices are made in ONE place only: the Moneypenny service** (its currency is named Credits; repo FChecklist/moneypenny, branch master). One template, one numbering, one invoice table, one mail-out step.
- **No product writes its own invoice code.** Housie, Bingo, HOA, RWA, PROJEXA, Rajat Sir and DPDP only *receive* the finished invoice by API and show it. A product that has its own invoice/receipt maker today is to be switched to this engine, not extended.
- Products differ only by **one row in the product table** (section 2). Adding a product = adding a row, no new code.

## 1. Flow (after payment)
1. User pays in the product / console → Credits order → IT Services by Rajat Agarwal → Razorpay (unchanged money chain; games and products never call Razorpay themselves).
2. IT Services verifies the Razorpay signature and tells Moneypenny the payment is verified (existing settle call). No invoice for a started, failed or unverified payment.
3. **Moneypenny makes the invoice** once per payment (idempotent): picks the series (Indian / foreign), the next number, fills the template from the product-table row, stores it for ever.
4. **Moneypenny sends it on:**
   - to the **product / console** by API (signed webhook + a pull endpoint), so the product shows it in its billing page and the user's account;
   - to the **user by e-mail, from that product's own brand mailbox** (section 2), HTML + plain text + PDF, with a signed view/print link.
5. When credits are applied to a game / item, Moneypenny creates the **Credit transaction ID** for it (section 3; printed as "Credit transaction ID", src/invoice/render.js:112) and the product receives it with the apply result; it appears on the credit statement and in the product's billing page.
6. Refund or wrong charge → separate **credit note** pointing to the invoice; an invoice is never edited or deleted. Payer and invoice records are kept as the law requires and are never auto-deleted (owner answer A on D-15, 23 Dec 2026; the database refuses a delete, migrations/0006_invoices.sql:45-46).

Legal seller on every invoice: **IT SERVICES BY RAJAT AGARWAL** (the one payee). The product brand is "a brand owned by IT SERVICES BY RAJAT AGARWAL".

## 2. Product table (the only per-product part)
| Product | Registry code | Header on invoice | Website in footer | Sends from (brand mailbox) | Item box |
|---|---|---|---|---|---|
| Housie (Tambola) + Lucky Draw | TAM / LDR | CORPORATE TAMBOLA | home.corporatetambola.com | tia@corporatetambola.com | Game: name, game ID, product, game date |
| Bingo (USA market) | BNG | CORPORATE TAMBOLA | home.corporatetambola.com | emma@corporatetambola.com | Game: name, game ID, product, game date |
| HOA (USA) — Townhall Records | TWN (HOA market) | TOWNHALL RECORDS | hoa.townhall-records.com | lisa@townhall-records.com | Association: name, record ID, module (voter list / attendance / meetings / elections) |
| RWA / AOA (India) — Townhall Records | TWN (RWA market) | TOWNHALL RECORDS | townhall-records.com | riya@townhall-records.com | Society: name, record ID, module |
| Projects — PROJEXA | PRJ | PROJEXA | projexa-ai.com | zara@projexa-ai.com (not set up yet) | Project: name, project ID, module |
| Startup — Rajat Sir | COA | RAJAT SIR | rajatsir.com | rajat@rajatsir.com (tested both ways 4 Dec 2026) | Programme: name, booking ID, session date |
| DPDP — Veridian | DPD | VERIDIAN | veridian-aios.com | jia@ (one sending+receiving address still to be fixed) | Firm: name, engagement ID, service |
Each row also holds: logo file, tagline, default currency hint. Codes come from marketing-ledger `registry/PRODUCT-REGISTRY.md`; never put a code in place of the brand name. A mailbox not set up yet → the invoice is still made and shown in the product; e-mail waits (logged), never sent from another brand's address.

## 3. Numbers and IDs
- **Invoice number** (one seller, two series, Indian financial year April–March, gapless):
  - Indian (INR): `ITS/IN/2026-27/000001`
  - Foreign currency: `ITS/EX/2026-27/000001`
- **Credit note:** `ITS/CN-IN/2026-27/000001`, `ITS/CN-EX/2026-27/000001`.
- **Credit transaction ID** (printed as "Credit transaction ID", src/invoice/render.js:112; the code prefix stays `MPC-`, src/invoice/engine.js:158). One per game / item, unique for ever, never reused: `MPC-<CODE>-<YYYYMMDD>-<NNNNNN>`, e.g. `MPC-TAM-20261204-000042`. Stored with product, game/item ID, account, credits, rate and value; shown on the invoice credit statement, in the product billing page and in the ledger.
- **Order ref.** = Moneypenny order id. **Razorpay transaction no.** = Razorpay payment id (`pay_...`).

## 4. Indian and foreign currency (PROPOSED in 0.5.8: owner and CA approval not yet recorded)
- Type is fixed by the **payment currency only**: INR → Indian series; any other (e.g. USD for Bingo USA, HOA USA) → foreign series.
- Foreign invoices show amounts in that currency with its symbol (US$ for US dollars, never "USD" and never a bare dollar sign; src/invoice/render.js SYMBOL), plus an **INR equivalent** and the exchange rate used (named source and date). If the rate is not available, store empty and flag it — never invent one.
- Proposed, not approved: the receipt details box says "Receipt type: Indian (INR)" or "Foreign currency" (src/invoice/render.js:105; test/invoice.test.js:140-141). Owner and CA approval of this classification is not recorded. Reports and exports list the two series separately, never mixed.
- **Tax line (owner answer A on D-18, 23 Dec 2026):** every invoice prints exactly "GST is not applicable", once, after Balance due (src/invoice/render.js GST_LINE; page, e-mail and text). No other tax wording, no GSTIN, no rate, no "Tax Invoice" title. Tests: test/invoice.test.js (the D-18 A test and the 7-product test), test/payer-wording.test.js.

## 5. Layout (same for every product)
Header (brand logo + name, RECEIPT, PAID IN FULL; src/invoice/render.js:133) → Receipt details (render.js:137) → Billed to (name, e-mail, account ID; no postal address) → Item box (per product table) → Payment received (paid on, made through Razorpay, payee IT Services by Rajat Agarwal, Razorpay transaction no., date, time IST, amount) → What was sold (qty, unit price, amount, Sub-total, Discount, Total, Amount paid, Balance due) → Credit statement · Credits (src/invoice/render.js:176; opening, purchased, applied to item with its credit transaction ID (render.js:112), closing, rate line) → "In short" sentence → Footer ("<BRAND> is a brand owned by IT SERVICES BY RAJAT AGARWAL", website, brand mailbox, India, १३९, "This receipt is issued after payment is received and is made by computer (render.js:191).").

## 6. Wording and money rules
- Standard accounting words: Receipt no., Receipt date (src/invoice/render.js:105; test/invoice.test.js:287), Billed to, Description, Qty, Unit price, Amount, Sub-total, Discount, Total, Amount paid, Balance due, Opening balance, Closing balance, Credit note.
- No postal address anywhere (India only). No "free". No tick boxes. ₹ for INR. Kind, plain words.
- Money in minor units (paise/cents) as integers. Check: purchased − applied = closing, in credits and value.
- Never change price-table numbers, refund wording or seller identity.

## 7. Tests the engine must ship
Once per verified payment, never for unverified; gapless per series; INR → IN, USD → EX; MPC ID unique and present per applied item; totals add up; all 7 product rows render with their own header/footer/mailbox and no other brand's words; product receives the invoice by webhook and pull; e-mail From = that product's mailbox; no address words. Plant breaks, show tests fail, revert.
