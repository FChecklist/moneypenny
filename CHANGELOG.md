# Changelog

## 0.3.1 - 2026-12-04 (invoice engine fix round 2, not deployed)
- Signed invoice view link now expires: the expiry (default 30 days) is inside the signed data and in the URL (`/inv/<id>?e=<seconds>&s=<sig>`). An expired link, a changed or missing expiry and an old-style link all get the same 404 as a bad signature. Every pull answer, webhook and e-mail carries a fresh link.
- Rajat Sir (`startup`) now has registry code COA, so its applied items get `MPC-COA-YYYYMMDD-NNNNNN`. Its mailbox rajat@rajatsir.com is ready (tested both ways 4 Dec 2026): its e-mail is sent. PROJEXA (zara@) and Veridian stay held.
- Invoice and MPC reads are refused (403 `key_not_bound`) for any non-admin key that is not bound to a product; a bound key reads only its own product. `product_required` is no longer returned. Each product key must be issued bound before go-live (docs/INVOICE-API.md, section 8). Contract regenerated.
- Tests: the word guard now also rejects city names, and the invoice footer lines are checked exactly.

## 0.3.0 - 2026-12-04 (invoice engine, not deployed)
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
