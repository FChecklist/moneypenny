// Writes a sample invoice page and e-mail text for every product row, from a throw-away in-memory database.
//   node scripts/invoice-sample.js <output-folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { openDb, migrate } from '../src/db.js';
import { createApp } from '../src/api.js';
import { seedDemo } from '../src/seed.js';
import { makeClient } from '../test/helpers.js';
import { PRODUCTS } from '../src/invoice/products.js';
import { renderHtml, renderText } from '../src/invoice/render.js';
import { invoiceView } from '../src/invoice/engine.js';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/invoice-sample.js <output-folder>');
mkdirSync(out, { recursive: true });
const db = openDb(); migrate(db);
const clock = { t: Date.UTC(2026, 11, 4, 12, 42, 45) };
const now = () => clock.t;
const master = 'sample-secret-sample-secret-sample-secret';
const app = createApp({ db, master, now, aiWithoutStatus: true, allowStubRate: true });
const keys = await db.tx((t) => seedDemo({ db: t, now, master }));
const api = makeClient(app, clock, keys.api), payc = makeClient(app, clock, keys.purchase), admin = makeClient(app, clock, keys.admin);
await admin.put('/v1/admin/settings', { inr_packs: { 3400: 239900 } });
await admin.put('/v1/admin/catalogue', { product: 'housie', item: 'game_standard', credits: 2800 });
for (const row of PRODUCTS) {
  const cur = ['bingo', 'hoa'].includes(row.key) ? 'USD' : 'INR';
  const item = Object.fromEntries(row.fields.map(([label, k]) => [k, k === 'name' ? 'Team party' : k === 'id' ? 'Enujzfe' : k === 'date' ? '04 Dec 2026' : k === 'product' ? 'Corporate Housie' : 'Sample']));
  const o = await api.post('/v1/buy_credits', { email: `${row.key}@example.com`, credits: 3400, currency: cur, order_ref: `s-${row.key}`, product: row.key, payer_name: 'Organizer name', item });
  const c = await payc.post('/v1/rail/confirm', { order_id: o.body.order_id, payment_ref: `pay_Q9xL2mT7vR4k${row.key}`, paid_minor: cur === 'INR' ? o.body.amount_minor : 3400, currency: cur }, { idem: `p-${row.key}` });
  if (row.key === 'housie') { const h = await api.post('/v1/spend/reserve_item', { email: 'housie@example.com', product: 'housie', item: 'game_standard', order_ref: 'use-1', item_id: 'Enujzfe', item_name: 'Team party' }); await api.post('/v1/spend/capture', { hold_id: h.body.hold_id }); }
  const inv = await db.first('SELECT * FROM invoice WHERE id = ?', c.body.invoice_id);
  const v = await invoiceView({ db, tenantId: 'demo' }, inv);
  writeFileSync(`${out}/${row.key}.html`, renderHtml(v, { mode: 'page' }));
  writeFileSync(`${out}/${row.key}.email.html`, renderHtml(v, { mode: 'email', link: 'https://example.invalid/inv/x' }));
  writeFileSync(`${out}/${row.key}.txt`, renderText(v, { link: 'https://example.invalid/inv/x' }));
  console.log(row.key, c.body.invoice_number);
}
