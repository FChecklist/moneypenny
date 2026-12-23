# Invoice API: what each product (and IT Services) calls and receives

Binding spec: `docs/INVOICE-SPEC.md`. Invoices are made in **one place only: the Moneypenny service** (its currency is named Credits). A product never makes, numbers or mails an invoice. It tells Moneypenny a few plain facts, then receives and shows the finished invoice.

All calls are signed exactly like every other Moneypenny call (`x-mnp-key`, `x-mnp-timestamp`, `x-mnp-nonce`, `x-mnp-signature`, and an `Idempotency-Key` on POST). Money is whole minor units (paise / cents). `product` is one of: `housie`, `bingo`, `hoa`, `rwa`, `projects`, `startup`, `dpdp` (aliases `tambola`, `luckydraw`, `projexa`, `veridian`, ... are accepted; the table is `src/invoice/products.js`).

## 1. The flow

```
product ──buy_credits (+ product, item, payer_name)──▶ Moneypenny ──createOrder──▶ IT Services ──▶ Razorpay
                                                                                     │ pays, verifies signature
Moneypenny ◀──── POST /v1/rail/confirm (purchase key) ───────────────────────────────┘
   │  one invoice per verified payment (idempotent): series IN / EX, next number, frozen snapshot
   ├─ webhook  invoice.issued ───────────▶ the product (signed, retried)
   ├─ e-mail   from the PRODUCT's mailbox ▶ the person (a few minutes later; held if mailbox not set up)
   └─ pull     GET /v1/invoices ◀────────── the product's billing page
product ──reserve_item / capture──▶ Moneypenny ──▶ answer carries mpc_txn_id (MPC-<CODE>-<YYYYMMDD>-<NNNNNN>)
   └─ webhook  invoice.credits_applied ──▶ the product (the statement gained a line)
```

## 2. What a product must send (the only change a product makes)

### 2.1 When it starts a purchase: `POST /v1/buy_credits`
Existing fields unchanged. Add:

| Field | Required | Meaning |
|---|---|---|
| `product` | **yes** (for an invoice) | the product name above. An unknown name is refused with 400 `unknown_product` before any money moves. |
| `payer_name` | recommended | printed as "Customer" |
| `customer_ref` | optional | the product's own account / console ID, printed as "Account ID". Without it a Moneypenny short ID is printed. |
| `item` | recommended | `{ name, id, product, date, module, service }`, all short text. Which fields print depends on the product (item box): Housie/Bingo: game name, game ID, product, game date. HOA/RWA: name, record ID, module. Projects: name, project ID, module. Startup: name, booking ID, session date. DPDP: name, engagement ID, service. |

The same fields may be sent in the `invoice` object of `POST /v1/credit_purchase` (payment-key route, used when there is no order).
Without `product` the payment is still credited, but **no invoice is numbered**: it waits (`invoice_pending: true`, `GET /v1/admin/invoices/pending`) until a person names the product (`POST /v1/admin/invoices/issue`).

### 2.2 When it holds credits for an item: `POST /v1/spend/reserve_item`
Existing fields unchanged (`product` must be the same product name). Add, so the credit statement can name the item:
`item_id`, `item_name`, `item_date`, `item_module` (short text, all optional).

### 2.3 When it captures: `POST /v1/spend/capture`
The answer now also carries:
```json
{ "hold_id": "...", "status": "captured", "credit_applied": 2800, "cash_due_minor": 0,
  "mpc_txn_id": "MPC-TAM-20261204-000042",
  "mpc": { "id": "MPC-TAM-20261204-000042", "code": "TAM", "product": "housie", "item_id": "Enujzfe", "item_name": "Team party",
           "credits": 2800, "value_minor": 197565, "currency": "INR", "invoice_id": "inv_...", "invoice_number": "ITS/IN/2026-27/000007" } }
```
Store `mpc_txn_id` with the game / item. It is unique for ever. If the product name is not in the table (or a row has no confirmed registry code), `mpc_txn_id` is `null` and `mpc_note` says why: never an invented ID. A lost answer is recovered with `GET /v1/mpc_txn?hold_id=...` (or replay the same `Idempotency-Key`).

## 3. What a product receives

### 3.1 Webhook (push)
An admin registers the product's address: `POST /v1/admin/webhooks { "url": "https://...", "product": "hoa" }`. The answer shows the signing secret once. **An address with a `product` receives only that product's invoices.**

Delivery: `POST <url>`, JSON body, headers `x-mnp-event-id` (use it to ignore repeats), `x-mnp-timestamp`, `x-mnp-signature` = HMAC-SHA256(secret, `<timestamp>.<raw body>`) in hex. Reply 2xx to accept; anything else is retried with back-off (up to 10 tries, then `failed`, visible in `GET /v1/admin/health` as `invoice_deliveries_failed`).

```json
{ "id": "dlv_...", "type": "invoice.issued", "created_at": 1796377365000,
  "data": { "invoice": { ...full invoice, see 3.2... }, "summary": { ... }, "view_url": "https://moneypenny.../inv/inv_...?e=<expiry>&s=<signature>" } }
```
Types: `invoice.issued` (once per invoice), `invoice.credits_applied` (an item was applied to this invoice's credits; `data.mpc_txn_id` names it, `data.invoice.statement` is the new statement).

### 3.2 Pull
| Call | Answer |
|---|---|
| `GET /v1/invoices?product=hoa&email=a@b.com&limit=50&before=<issued_at_ms>` | `{ invoices: [ { id, number, series, fy, kind, invoice_type, product, email, currency, total_minor, credits, issued_at, payment_ref, order_ref, inr_equiv_minor, fx_flag, view_url } ] }`, newest first. `email` optional. The key must be made for one product (see below); an admin key may name any product. |
| `GET /v1/invoices/{id}` | `{ invoice, view_url }`: the whole invoice as data (see below) |
| `GET /v1/mpc_txn?hold_id=...` or `?product=&email=` | `{ transactions: [ { id, code, product, item_id, item_name, credits, value_minor, currency, invoice_number } ] }` |

**Each product key must be issued bound to its product** (setup `issue_key` with `product`) before go-live. A bound key sees only that product's invoices and MPC IDs (403 `wrong_product` for another product). A key that is **not** bound to a product is refused on all three routes (403 `key_not_bound`), with or without `product=`: only an admin key may read across products. See "Deploy notes" below.

`invoice` fields: `number`, `series` (`IN`/`EX`), `fy`, `invoice_type` (`indian`/`foreign`), `product`, `brand` (header, name, website, mailbox, item label and fields: all from the product row), `issued_at`, `order_ref`, `buyer` {name, email, account_ref}, `item`, `payment` {rzp_payment_id, paid_at, currency, amount_minor}, `lines`, `subtotal_minor`, `discount_minor`, `total_minor`, `paid_minor`, `due_minor`, `fx` (foreign only: `inr_equiv_minor`, `rate_x10000`, `rate_source`, `rate_date`, `flag`; `flag: "rate_not_available"` and null amounts when no real rate was on record), and `statement` {opening_credits, purchased_credits, applied[] (each with `mpc_txn_id`), applied_credits, closing_credits, and the same four in value}. Check that always holds: `opening + purchased − applied = closing`, in credits and in value.

### 3.3 Show page (print / save as PDF)
`view_url` (from every answer above) opens the print-ready A4 receipt. No login: the signature in the link is the key, so treat the link like the invoice itself. **The link expires 30 days after it was issued**: the expiry (`e`, whole seconds since 1970) is part of the signed data and of the URL, so changing it breaks the signature. A wrong signature, a changed or missing expiry, an expired link and an unknown invoice all answer the same 404. Every pull answer (`GET /v1/invoices`, `/v1/invoices/{id}`) and every webhook carries a **fresh** link, so a product should ask for the invoice again rather than store the link. The link in an e-mail is good for 30 days from sending. `&f=text` gives the plain-text version. **A product should show the invoice by linking to this page**, not by drawing its own.

A PDF file is **not** attached to the e-mail: Moneypenny runs on Cloudflare Workers without a PDF maker, and a hand-made PDF would not match the approved look. The page is built for printing (A4, print style), so "Print → Save as PDF" gives the exact invoice. A PDF attachment can be added later behind the same outbox without changing anything a product does.

## 4. E-mail to the person
Sent by Moneypenny, **from that product's own brand mailbox** (`<Brand name> <mailbox>`, from the product row; never another brand's). HTML + plain text, with the signed link. Sent `invoice_mail_delay_minutes` (default 3) after the payment, so an item bought in the same step is already on the statement the mail carries. Provider: Resend (`api.resend.com/emails`, the same as IT Services), key in the secret `RESEND_API_KEY`.

A product whose mailbox is not set up (`mailReady: false` in its row: today `projects` (zara@) and `dpdp` (Veridian); Rajat Sir's rajat@ was tested both ways on 4 Dec 2026 and is ready) still gets its invoice by webhook and pull; its e-mail is **held** (`invoice_delivery.status = held`, reason `mailbox_not_set_up`, audit entry `invoice.mail_held`) and goes out once the row is switched to ready. No `RESEND_API_KEY` = every e-mail is held with reason `no_mail_sender`.

## 5. What IT Services must send
`POST /v1/rail/confirm` (purchase key) as today, plus **`paid_at`** (epoch ms Razorpay captured the payment) so the invoice prints the real payment time. The Razorpay payment id in `payment_ref` is printed as the "Razorpay transaction no." exactly as written. Nothing else changes; IT Services never makes or mails an invoice. (IT Services' push path `/v1/game_pay/payment_confirmed` does not exist in Moneypenny yet; when it is built it must pass the same `product`/`item` facts through to the same `creditPurchase` step, which is where the invoice is made.)

## 6. Admin and accounting
| Call | Purpose |
|---|---|
| `GET /v1/admin/invoices/export?fy=2026-27[&series=IN]` | the series listed apart (`IN`, `EX`, reserved `CN-IN`, `CN-EX`), never mixed; foreign rows carry `inr_equiv_minor` and `fx_flag` |
| `GET /v1/admin/invoices/pending` · `POST /v1/admin/invoices/issue {payment_ref, product, item?}` | payments verified without a product |
| `POST /v1/admin/invoices/deliver {requeue?}` | send what is due now (webhooks, e-mail); `requeue` gives failed rows a fresh start. Also runs from the Worker's `scheduled()` once a cron trigger is added to `wrangler.toml` (not added: owner decision). |

## 7. Rules the engine enforces
Invoice per verified payment only, once. Number by Indian financial year (April–March), gapless per series, series by payment currency only (INR → `ITS/IN/…`, else `ITS/EX/…`). An invoice row cannot be updated or deleted (database triggers). No address anywhere, ₹ for INR, US$ for US dollars, the one tax line "GST is not applicable" (owner answer A on D-18, 23 Dec 2026), no "free", footer `<BRAND> is a brand owned by IT SERVICES BY RAJAT AGARWAL`. Credit notes (`ITS/CN-IN/…`, `ITS/CN-EX/…`) have their series reserved; issuing them is not built yet.

## 8. Deploy notes (before go-live)
- **Issue one key per product, bound to that product.** Use the setup `issue_key` call with `product` set (`housie`, `bingo`, `hoa`, `rwa`, `projects`, `startup`, `dpdp`) and give each product only its own key. Keys that were issued earlier without a product cannot read invoices or MPC IDs any more (403 `key_not_bound`): re-issue them bound, then retire the old ones. Only an admin key reads across products.
- Invoice links last 30 days and are re-issued on every pull; a product page should fetch the invoice when the person opens their billing page.
- Rajat Sir (`startup`) uses registry code COA and sends from rajat@rajatsir.com. PROJEXA (zara@) and Veridian (no mailbox yet) stay held until their mailbox is set up and the row says `mailReady: true`.
