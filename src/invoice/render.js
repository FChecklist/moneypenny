// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261223-WO16 | Date: 2026-12-23 | Purpose: every receipt prints "GST is not applicable" (D-18 A), US$ not USD, the tenant's own currency name (AUD-MNP-01).
// The one invoice template (the approved look: invoice-approved.html). Same layout, colours, section order and wording for every
// product; only the product row (frozen on the invoice as `brand`) changes the words. Three outputs from one view:
//   renderHtml(view, {mode:'page'|'email', link})   the print-ready page, or the e-mail body (no inline logo: mail apps drop SVG)
//   renderText(view, {link})                         plain text for the e-mail
// No address anywhere (India only). Money is whole minor units; the symbol follows the currency (₹ for INR, US$ for USD, never a bare dollar sign).
// Tax: every receipt prints exactly the one line GST_LINE below (owner answer A on D-18, 23 Dec 2026). No other tax wording, no GSTIN.
// Currency words: the tenant's own currency name and unit word (settings currency_name and unit_label, src/settings.js) are frozen
// on the receipt when it is issued (snapshot field `words`, src/invoice/engine.js). A receipt issued before 0.5.9 has no `words`
// and keeps the old fixed words "Credits" / "credits", so an old receipt reads exactly as it did.
import { LOGOS } from './logos.js';
import { fmtDate, fmtTime } from './engine.js';
import { payeeOf } from '../payee.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SYMBOL = { INR: '₹', USD: 'US$' };
// The one tax line (owner answer A on D-18): printed once on every receipt page, e-mail and text. Exported so tests check the exact words.
export const GST_LINE = 'GST is not applicable';
/** The currency as people read it: "US$" for US dollars (never "USD"), "INR (₹)" for rupees, the code for anything else. */
const curWord = (c) => (c === 'USD' ? 'US$' : c);
/** The tenant's currency words frozen on this receipt; the old fixed words when the receipt predates 0.5.9. */
export function wordsOf(v) {
  const name = String(v?.words?.currency_name || 'Credits');
  const unit = String(v?.words?.unit_label || 'credits');
  // one of the unit: "1 credit" from "credits" (a plural that ends in s loses it; any other word is kept as is)
  return { name, unit, one: unit.replace(/s$/i, '') || unit };
}
const DASH = '—';

const group = (n, indian) => {
  const s = String(Math.abs(n));
  if (!indian || s.length <= 3) return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3);
};
/** "₹ 2,399.00" (Indian grouping for rupees). Minor units in, text out. */
export function money(minor, currency, { sign = false } = {}) {
  const neg = minor < 0;
  const sym = SYMBOL[currency] ?? currency;
  const body = `${group(Math.trunc(Math.abs(minor) / 100), currency === 'INR')}.${String(Math.abs(minor) % 100).padStart(2, '0')}`;
  return `${neg ? '−' : sign ? '+ ' : ''}${sym} ${body}`;
}
export const credits = (n, indian = false) => group(n, indian);
/** Money rate per credit with four decimals: rate_x10000 is the value of one credit in major units times 10,000. */
const rateText = (r, currency) => `${SYMBOL[currency] ?? currency} ${Math.trunc(r / 10000)}.${String(r % 10000).padStart(4, '0')}`;

const itemWord = (v) => String(v.brand.item_label || 'item').toLowerCase();
const typeText = (v) => (v.invoice_type === 'indian' ? 'Indian (INR)' : 'Foreign currency');
const currencyText = (v) => (v.payment.currency === 'USD' ? 'US$' : `${v.payment.currency} (${SYMBOL[v.payment.currency] ?? v.payment.currency})`);

/** The exchange-rate sentence of a foreign invoice. Never invented: no rate on record says so. */
export function fxLine(v) {
  if (!v.fx) return null;
  if (v.fx.flag || v.fx.inr_equiv_minor == null) return 'INR equivalent: not available. No usable exchange rate was on record when this receipt was made, so none is shown.';
  return `INR equivalent ${money(v.fx.inr_equiv_minor, 'INR')} at 1 ${curWord(v.fx.currency)} = ${rateText(v.fx.rate_x10000, 'INR')} (${v.fx.rate_source}, rate of ${fmtDate(v.fx.rate_date)}).`;
}

/** What the "In short" sentence says, as plain parts (shared by HTML and text). */
function shortParts(v) {
  const c = v.payment.currency, ind = c === 'INR', st = v.statement, w = wordsOf(v);
  const paid = money(v.paid_minor, c), pe = payeeOf(v);
  const bought = credits(st.purchased_credits, ind);
  const sold = `you paid ${paid} through ${pe.gateway} to ${pe.name} and received ${bought} ${w.unit}.`;
  let used;
  if (!st.applied.length) used = `No ${w.unit} have been used yet.`;
  else if (st.applied.length === 1) {
    const a = st.applied[0];
    used = `${credits(a.credits, ind)} ${w.unit} (${money(a.value_minor, c)}) were used for ${itemWord(v)} ${a.item_id ?? a.mpc_txn_id}`;
  } else used = `${credits(st.applied_credits, ind)} ${w.unit} (${money(st.applied_value_minor, c)}) were used for ${st.applied.length} ${itemWord(v)}s`;
  const left = st.applied.length ? `, and ${credits(st.closing_credits, ind)} ${w.unit} are kept safely for you.` : ` ${credits(st.closing_credits, ind)} ${w.unit} are kept safely for you.`;
  return { sold, used, left };
}

const CSS = `
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Arial, Helvetica, sans-serif; color: #1A1440; font-size: 12.5px; line-height: 1.45; background: #f3f1ec; }
  .sheet { width: 210mm; max-width: 100%; margin: 0 auto; background: #fff; padding: 14mm 15mm 12mm; }
  @media print { body { background: #fff; } .sheet { width: auto; padding: 0; } .noprint { display: none; } }
  table { width: 100%; border-collapse: collapse; }
  .headt { border-bottom: 3px solid #E23E57; }
  .headt td { padding: 0 0 10px; vertical-align: middle; }
  .logo { width: 68px; }
  .logo svg { width: 56px; height: 56px; display: block; }
  .brand h1 { margin: 0; font-size: 24px; letter-spacing: 2px; color: #7A1022; font-weight: 800; }
  .brand .tag { font-size: 11px; color: #6b6585; letter-spacing: .5px; }
  .doc { text-align: right; }
  .doc .title { font-size: 20px; font-weight: 800; letter-spacing: 3px; color: #1A1440; }
  .paid { display: inline-block; margin-top: 4px; padding: 3px 12px; border: 2px solid #1B7F5C; color: #1B7F5C; border-radius: 4px; font-weight: 800; letter-spacing: 2px; font-size: 12px; }
  .grid { border-collapse: separate; border-spacing: 10px 0; margin: 14px -10px 6px; width: calc(100% + 20px); }
  .grid td { width: 33.33%; vertical-align: top; }
  .box { border: 1px solid #e6e1d6; border-radius: 6px; padding: 8px 10px; background: #FFFCF4; }
  .box h3 { margin: 0 0 5px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 1px; color: #7A1022; }
  .kv td { padding: 1px 0; font-size: 12.5px; }
  .kv td:first-child { color: #6b6585; white-space: nowrap; padding-right: 8px; }
  .kv td:last-child { font-weight: 600; text-align: right; word-break: break-word; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 1.2px; color: #7A1022; margin: 16px 0 6px; }
  h2 .ic { display: inline-block; min-width: 18px; padding: 0 3px; height: 18px; border-radius: 9px; background: #E23E57; color: #fff; font-size: 11px; line-height: 18px; text-align: center; margin-right: 6px; }
  th { background: #1A1440; color: #fff; text-align: left; font-size: 11px; letter-spacing: .5px; padding: 7px 8px; }
  td { padding: 7px 8px; border-bottom: 1px solid #eee8db; vertical-align: top; }
  .r { text-align: right; white-space: nowrap; }
  .muted { color: #6b6585; font-size: 11px; }
  .totals { width: 52%; margin-left: auto; margin-top: 6px; }
  .totals td { border: none; padding: 4px 8px; }
  .totals .grand td { border-top: 2px solid #1A1440; font-size: 15px; font-weight: 800; padding-top: 7px; }
  .totals .due td { color: #1B7F5C; font-weight: 700; }
  .ledger td:first-child { width: 58%; }
  .ledger .bal td { background: #FFF3D6; font-weight: 800; }
  .note { margin-top: 12px; padding: 8px 10px; border-left: 4px solid #FFC93C; background: #FFFBEF; font-size: 11.5px; }
  .foot { margin-top: 18px; border-top: 3px solid #E23E57; padding-top: 10px; text-align: center; }
  .foot .own { font-size: 12.5px; font-weight: 700; letter-spacing: .5px; }
  .foot .web { font-size: 12px; color: #7A1022; margin-top: 2px; }
  .foot .small { font-size: 10.5px; color: #6b6585; margin-top: 6px; }
  .mark { font-size: 13px; color: #7A1022; margin-top: 4px; }
  .viewbar { text-align: center; margin: 0 0 10px; font-size: 11px; color: #6b6585; }
`;

export function renderHtml(v, { mode = 'page', link = null } = {}) {
  const c = v.payment.currency, ind = c === 'INR', b = v.brand, st = v.statement, w = wordsOf(v);
  const kv = (rows) => `<table class="kv">${rows.map(([k, val]) => `<tr><td>${esc(k)}</td><td>${esc(val)}</td></tr>`).join('')}</table>`;
  const itemRows = b.fields.map(([label, key]) => [label, v.item[key] ?? DASH]);
  const detailRows = [['Receipt no.', v.number], ['Receipt date', fmtDate(v.issued_at)], ['Order ref.', v.order_ref ?? DASH], ['Receipt type', typeText(v)], ['Currency', currencyText(v)]];
  if (v.fx) detailRows.push(['INR equivalent', v.fx.inr_equiv_minor == null ? 'not available' : money(v.fx.inr_equiv_minor, 'INR')]);
  const ledger = [
    `<tr><td>Opening balance</td><td class="r">${credits(st.opening_credits, ind)}</td><td class="r">${money(st.opening_value_minor, c).replace(/^[^\d−]+/, '')}</td></tr>`,
    `<tr><td>${esc(w.name)} purchased (this receipt)</td><td class="r">+ ${credits(st.purchased_credits, ind)}</td><td class="r">${money(st.purchased_value_minor, c).replace(/^[^\d−]+/, '')}</td></tr>`,
    ...st.applied.map((a) => `<tr><td>${esc(w.name)} applied to ${esc(itemWord(v))} <b>${esc(a.item_id ?? DASH)}</b>${a.item_name ? ` (${esc(a.item_name)})` : ''}
      <div class="muted">${esc(b.item_label)} cost on purchase date: ${esc(money(a.value_minor, c))} = ${credits(a.credits, ind)} ${esc(w.unit)}${a.item_date ? ` · ${esc(a.item_date)}` : ''}</div>
      <div class="muted">Credit transaction ID: <b>${esc(a.mpc_txn_id)}</b></div></td><td class="r">&minus; ${credits(a.credits, ind)}</td><td class="r">${money(a.value_minor, c).replace(/^[^\d−]+/, '')}</td></tr>`),
    `<tr class="bal"><td>Closing balance (${esc(w.unit)} left)</td><td class="r">${credits(st.closing_credits, ind)}</td><td class="r">${money(st.closing_value_minor, c).replace(/^[^\d−]+/, '')}</td></tr>`,
  ].join('\n    ');
  const sp = shortParts(v);
  const fx = fxLine(v);
  const logo = mode === 'page' ? `<td class="logo">${LOGOS[b.logo] ?? ''}</td>` : '';
  const sym = SYMBOL[c] ?? c;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipt ${esc(v.number)} · ${esc(b.name)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="sheet">
  ${link ? `<div class="viewbar noprint"><a href="${esc(link)}">Open or print this receipt online</a></div>` : ''}
  <table class="headt"><tr>
    ${logo}
    <td class="brand"><h1>${esc(b.header)}</h1>${b.tagline ? `<div class="tag">${esc(b.tagline)}</div>` : ''}</td>
    <td class="doc"><div class="title">RECEIPT</div><div class="paid">&#10003; PAID IN FULL</div></td>
  </tr></table>

  <table class="grid"><tr>
    <td><div class="box"><h3>Receipt details</h3>${kv(detailRows)}</div></td>
    <td><div class="box"><h3>Billed to</h3>${kv([['Customer', v.buyer.name ?? DASH], ['E-mail', v.buyer.email], ['Account ID', v.buyer.account_ref]])}</div></td>
    <td><div class="box"><h3>${esc(b.item_label)}</h3>${kv(itemRows)}</div></td>
  </tr></table>

  <h2><span class="ic">${esc(sym)}</span>Payment received</h2>
  <table>
    <tr><th>Paid on</th><th>Payment made through</th><th>${esc(payeeOf(v).gateway)} transaction no.</th><th>Date</th><th>Time (IST)</th><th class="r">Amount</th></tr>
    <tr>
      <td>${fmtDate(v.payment.paid_at)}</td>
      <td>${esc(payeeOf(v).gateway)}${ind ? ' (UPI / card / net banking)' : ''}<div class="muted">Payee: ${esc(payeeOf(v).name)}</div></td>
      <td>${esc(v.payment.rzp_payment_id)}</td>
      <td>${fmtDate(v.payment.paid_at)}</td>
      <td>${fmtTime(v.payment.paid_at)}</td>
      <td class="r"><b>${esc(money(v.payment.amount_minor, c))}</b></td>
    </tr>
  </table>
  ${fx ? `<div class="muted" style="margin-top:4px">${esc(fx)}</div>` : ''}

  <h2><span class="ic">&#9776;</span>What was sold</h2>
  <table>
    <tr><th style="width:4%">#</th><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr>
    ${v.lines.map((l, i) => `<tr>
      <td>${i + 1}</td>
      <td><b>${esc(w.name)} (${esc(l.credit_word)})</b>
        <div class="muted">Pack of ${credits(l.credits, ind)} ${esc(w.unit)}, bought for use on ${esc(b.name)}${b.usage === 'games' ? ' games' : ''}.</div></td>
      <td class="r">${l.qty} pack</td>
      <td class="r">${esc(money(l.unit_minor, c))}</td>
      <td class="r">${esc(money(l.amount_minor, c))}</td>
    </tr>`).join('\n    ')}
  </table>
  <table class="totals">
    <tr><td>Sub-total</td><td class="r">${esc(money(v.subtotal_minor, c))}</td></tr>
    <tr><td>Discount</td><td class="r">${esc(money(v.discount_minor, c))}</td></tr>
    <tr class="grand"><td>Total</td><td class="r">${esc(money(v.total_minor, c))}</td></tr>
    <tr><td>Amount paid</td><td class="r">${esc(money(v.paid_minor, c))}</td></tr>
    <tr class="due"><td>Balance due</td><td class="r">${esc(money(v.due_minor, c))}</td></tr>
  </table>
  <div class="muted" style="text-align:right;margin-top:2px">${esc(GST_LINE)}</div>

  <h2><span class="ic">&#9673;</span>Credit statement · ${esc(w.name)}</h2>
  <div class="muted" style="margin-bottom:5px">Values below are at the rate on the purchase date.</div>
  <table class="ledger">
    <tr><th>Particulars</th><th class="r">${esc(w.name)}</th><th class="r">Value (${esc(sym)})</th></tr>
    ${ledger}
  </table>
  <div class="muted" style="margin-top:4px">Rate on purchase date: 1 ${esc(w.one)} = ${esc(rateText(st.rate_x10000, c))} (${esc(money(v.total_minor, c))} &divide; ${credits(st.purchased_credits, ind)} ${esc(w.unit)}). ${esc(w.name)} left stay in your account for ${esc(b.next_use)}.</div>

  <div class="note">
    <b>In short:</b> ${esc(sp.sold)} ${esc(sp.used)}${esc(sp.left)}
  </div>

  <div class="foot">
    <div class="own">${esc(b.header)} is a brand owned by ${esc(payeeOf(v).name.toUpperCase())}</div>
    <div class="web">&#127760; ${esc(b.website)}${b.mailbox ? ` &nbsp;·&nbsp; &#9993; ${esc(b.mailbox)}` : ''} &nbsp;·&nbsp; India</div>
    <div class="small">This receipt is issued after payment is received and is made by computer. ${esc(b.thanks)}</div>
    <div class="mark">&#2407;&#2409;&#2415;</div>
  </div>
</div>
</body>
</html>
`;
  return html;
}

export function renderText(v, { link = null } = {}) {
  const c = v.payment.currency, ind = c === 'INR', b = v.brand, st = v.statement, sp = shortParts(v), fx = fxLine(v), w = wordsOf(v);
  const L = [];
  L.push(`${b.header}`, ...(b.tagline ? [b.tagline] : []), '', `RECEIPT · PAID IN FULL`, '');
  L.push('Receipt details', `  Receipt no.: ${v.number}`, `  Receipt date: ${fmtDate(v.issued_at)}`, `  Order ref.: ${v.order_ref ?? DASH}`, `  Receipt type: ${typeText(v)}`, `  Currency: ${currencyText(v)}`);
  if (v.fx) L.push(`  INR equivalent: ${v.fx.inr_equiv_minor == null ? 'not available' : money(v.fx.inr_equiv_minor, 'INR')}`);
  L.push('', 'Billed to', `  Customer: ${v.buyer.name ?? DASH}`, `  E-mail: ${v.buyer.email}`, `  Account ID: ${v.buyer.account_ref}`);
  L.push('', b.item_label, ...b.fields.map(([label, key]) => `  ${label}: ${v.item[key] ?? DASH}`));
  L.push('', 'Payment received', `  Paid on: ${fmtDate(v.payment.paid_at)}`, `  Payment made through: ${payeeOf(v).gateway}${ind ? ' (UPI / card / net banking)' : ''}`, `  Payee: ${payeeOf(v).name}`, `  ${payeeOf(v).gateway} transaction no.: ${v.payment.rzp_payment_id}`, `  Date: ${fmtDate(v.payment.paid_at)}`, `  Time (IST): ${fmtTime(v.payment.paid_at)}`, `  Amount: ${money(v.payment.amount_minor, c)}`);
  if (fx) L.push(`  ${fx}`);
  L.push('', 'What was sold');
  for (const [i, l] of v.lines.entries()) L.push(`  ${i + 1}. ${w.name} (${l.credit_word}) - Pack of ${credits(l.credits, ind)} ${w.unit}, bought for use on ${b.name}${b.usage === 'games' ? ' games' : ''}.`, `     Qty: ${l.qty} pack   Unit price: ${money(l.unit_minor, c)}   Amount: ${money(l.amount_minor, c)}`);
  L.push(`  Sub-total: ${money(v.subtotal_minor, c)}`, `  Discount: ${money(v.discount_minor, c)}`, `  Total: ${money(v.total_minor, c)}`, `  Amount paid: ${money(v.paid_minor, c)}`, `  Balance due: ${money(v.due_minor, c)}`, `  ${GST_LINE}`);
  L.push('', `Credit statement - ${w.name}`, 'Values below are at the rate on the purchase date.');
  L.push(`  Opening balance: ${credits(st.opening_credits, ind)} ${w.unit} = ${money(st.opening_value_minor, c)}`, `  ${w.name} purchased (this receipt): + ${credits(st.purchased_credits, ind)} ${w.unit} = ${money(st.purchased_value_minor, c)}`);
  for (const a of st.applied) L.push(`  ${w.name} applied to ${itemWord(v)} ${a.item_id ?? DASH}${a.item_name ? ` (${a.item_name})` : ''}: − ${credits(a.credits, ind)} ${w.unit} = ${money(a.value_minor, c)}`, `     Credit transaction ID: ${a.mpc_txn_id}`);
  L.push(`  Closing balance (${w.unit} left): ${credits(st.closing_credits, ind)} ${w.unit} = ${money(st.closing_value_minor, c)}`);
  L.push(`  Rate on purchase date: 1 ${w.one} = ${rateText(st.rate_x10000, c)} (${money(v.total_minor, c)} ÷ ${credits(st.purchased_credits, ind)} ${w.unit}). ${w.name} left stay in your account for ${b.next_use}.`);
  L.push('', `In short: ${sp.sold} ${sp.used}${sp.left}`);
  if (link) L.push('', `Open or print this receipt online: ${link}`);
  L.push('', '-----', `${b.header} is a brand owned by ${payeeOf(v).name.toUpperCase()}`, `${b.website}${b.mailbox ? ` · ${b.mailbox}` : ''} · India`, `This receipt is issued after payment is received and is made by computer. ${b.thanks}`, '१३९');
  return L.join('\n');
}

export const emailSubject = (v) => `Receipt ${v.number} · ${v.brand.name}`;
