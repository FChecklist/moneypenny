-- The invoice engine (INVOICE-SPEC.md). One seller, two number series (Indian / foreign) per Indian financial year, gapless;
-- credit-note series are reserved. Invoices are never edited or deleted. One invoice per verified payment.

-- a key or webhook address may belong to one product; then it only ever sees that product's invoices
ALTER TABLE api_key ADD COLUMN product TEXT;
ALTER TABLE webhook_endpoint ADD COLUMN product TEXT;
-- what the product told us when the order was made (product, item box, customer name): printed on the invoice
ALTER TABLE purchase_order ADD COLUMN invoice_meta TEXT;
-- what the product told us when it held credits for an item (item id, name, date): printed on the credit statement
ALTER TABLE hold ADD COLUMN apply_meta TEXT;

CREATE TABLE invoice_counter (
  tenant_id TEXT NOT NULL,
  series TEXT NOT NULL CHECK (series IN ('IN','EX','CN-IN','CN-EX')),
  fy TEXT NOT NULL,
  last_no INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, series, fy)
);

CREATE TABLE invoice (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  number TEXT NOT NULL,
  series TEXT NOT NULL CHECK (series IN ('IN','EX','CN-IN','CN-EX')),
  fy TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'invoice' CHECK (kind IN ('invoice','credit_note')),
  product TEXT NOT NULL,
  account_id TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  payment_ref TEXT NOT NULL,
  order_ref TEXT,
  currency TEXT NOT NULL,
  total_minor INTEGER NOT NULL,
  credits INTEGER NOT NULL,
  issued_at INTEGER NOT NULL,
  snapshot TEXT NOT NULL,                    -- the whole invoice as made (JSON). Never changes.
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, series, fy, seq)
);
-- one invoice per verified payment (a credit note may point at the same payment)
CREATE UNIQUE INDEX invoice_one_per_payment ON invoice (tenant_id, payment_ref) WHERE kind = 'invoice';
CREATE INDEX invoice_by_account ON invoice (tenant_id, product, buyer_email, issued_at);
CREATE INDEX invoice_by_product ON invoice (tenant_id, product, issued_at);
CREATE TRIGGER invoice_no_update BEFORE UPDATE ON invoice BEGIN SELECT RAISE(ABORT, 'an invoice is never edited'); END;
CREATE TRIGGER invoice_no_delete BEFORE DELETE ON invoice BEGIN SELECT RAISE(ABORT, 'an invoice is never deleted'); END;

-- a verified credit purchase that arrived without a product: no invoice yet, nothing is numbered; a person completes it
CREATE TABLE invoice_pending (
  tenant_id TEXT NOT NULL,
  payment_ref TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  opening_credits INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  meta TEXT,
  PRIMARY KEY (tenant_id, payment_ref)
);

-- Moneypenny credit transaction ID, one per item credits were applied to: MPC-<CODE>-<YYYYMMDD>-<NNNNNN>. Unique for ever.
CREATE TABLE mpc_counter (
  code TEXT NOT NULL,
  day TEXT NOT NULL,
  last_no INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (code, day)
);
CREATE TABLE mpc_txn (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  code TEXT NOT NULL,
  day TEXT NOT NULL,
  seq INTEGER NOT NULL,
  product TEXT NOT NULL,
  item TEXT,
  item_id TEXT,
  item_name TEXT,
  account_id TEXT NOT NULL,
  hold_id TEXT NOT NULL UNIQUE,
  invoice_id TEXT,
  credits INTEGER NOT NULL,
  value_minor INTEGER,
  currency TEXT,
  rate_cpu INTEGER,
  rate_inr INTEGER,
  meta TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (code, day, seq)
);
CREATE INDEX mpc_by_invoice ON mpc_txn (invoice_id);
CREATE INDEX mpc_by_account ON mpc_txn (tenant_id, product, account_id, created_at);
CREATE TRIGGER mpc_no_delete BEFORE DELETE ON mpc_txn BEGIN SELECT RAISE(ABORT, 'a credit transaction id is never reused or removed'); END;

-- Delivery of an invoice: to the product (signed webhook) and to the person (e-mail from the product's own mailbox).
CREATE TABLE invoice_delivery (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  product TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('webhook','email')),
  event TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','held','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  last_error TEXT,
  from_addr TEXT,
  to_addr TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE (invoice_id, channel, event, ref)
);
CREATE INDEX invoice_delivery_due ON invoice_delivery (tenant_id, status, next_at);
