// THE PRODUCT TABLE. The only per-product part of the invoice engine (docs/INVOICE-SPEC.md section 2).
// Adding a product = adding one row here. No other file names a product.
//
// key        the name a product sends in `product` (also the name used in invoice and webhook answers)
// aliases    other names the same row answers to (a price-list product name, a registry code in lower case)
// codes      the registry code(s) used in the Moneypenny credit transaction ID (MPC-<CODE>-...). `default` is used when
//            the call names no variant. A code that is not confirmed would be null: no ID is made until the owner confirms it.
// header     the brand as printed in capitals on the invoice and in "<BRAND> is a brand owned by ..."
// name       the brand as it reads in a sentence
// tagline    the line under the header. null = none supplied yet (the line is left out; nothing is made up)
// logo       a key of LOGOS (logos.js)
// website    printed in the footer (no https://)
// mailbox    the brand mailbox the e-mail is sent FROM (and printed in the footer). null = not fixed yet.
// mailReady  true only when that mailbox can really send. false = the invoice is made and shown in the product,
//            the e-mail is held and logged, and it is NEVER sent from another brand's address.
// itemLabel  title of the item box ("Game", "Association", ...); fields = [printed label, key in the item object]
// usage      how the credits statement says what they are for ("games" -> "bought for use on Corporate Tambola games")
// next_use   how the credits line says what is left is for ("Credits left stay in your Moneypenny account for <next_use>.")
// thanks     the last line of the footer
// currencyHint  the usual payment currency (a hint for the product's price page; the invoice type follows the real payment)
const TAM_ITEM = { itemLabel: 'Game', fields: [['Game name', 'name'], ['Game ID', 'id'], ['Product', 'product'], ['Game date', 'date']] };

export const PRODUCTS = [
  {
    key: 'housie', aliases: ['tambola', 'luckydraw', 'lucky-draw', 'lucky_draw', 'tam', 'ldr'], codes: { default: 'TAM', tambola: 'TAM', luckydraw: 'LDR', 'lucky-draw': 'LDR', lucky_draw: 'LDR', ldr: 'LDR', tam: 'TAM' },
    header: 'CORPORATE TAMBOLA', name: 'Corporate Tambola', tagline: 'Corporate Housie (Tambola) · Bingo · Lucky Draw for teams', logo: 'corporate-tambola',
    website: 'home.corporatetambola.com', mailbox: 'tia@corporatetambola.com', mailReady: true,
    ...TAM_ITEM, usage: 'games', credit_word: 'prepaid game credits', next_use: 'your next game', thanks: 'Thank you for playing with us.', currencyHint: 'INR',
  },
  {
    key: 'bingo', aliases: ['bng'], codes: { default: 'BNG', bng: 'BNG' },
    header: 'CORPORATE TAMBOLA', name: 'Corporate Tambola', tagline: 'Corporate Housie (Tambola) · Bingo · Lucky Draw for teams', logo: 'corporate-tambola',
    website: 'home.corporatetambola.com', mailbox: 'emma@corporatetambola.com', mailReady: true,
    ...TAM_ITEM, usage: 'games', credit_word: 'prepaid game credits', next_use: 'your next game', thanks: 'Thank you for playing with us.', currencyHint: 'USD',
  },
  {
    key: 'hoa', aliases: ['hoa-usa', 'townhall-hoa'], codes: { default: 'TWN' },
    header: 'TOWNHALL RECORDS', name: 'Townhall Records', tagline: null, logo: 'townhall',
    website: 'hoa.townhall-records.com', mailbox: 'lisa@townhall-records.com', mailReady: true,
    itemLabel: 'Association', fields: [['Association name', 'name'], ['Record ID', 'id'], ['Module', 'module']], usage: 'records', credit_word: 'prepaid credits', next_use: 'later use', thanks: 'Thank you for choosing us.', currencyHint: 'USD',
  },
  {
    key: 'rwa', aliases: ['aoa', 'townhall-rwa', 'townhall'], codes: { default: 'TWN' },
    header: 'TOWNHALL RECORDS', name: 'Townhall Records', tagline: null, logo: 'townhall',
    website: 'townhall-records.com', mailbox: 'riya@townhall-records.com', mailReady: true,
    itemLabel: 'Society', fields: [['Society name', 'name'], ['Record ID', 'id'], ['Module', 'module']], usage: 'records', credit_word: 'prepaid credits', next_use: 'later use', thanks: 'Thank you for choosing us.', currencyHint: 'INR',
  },
  {
    key: 'projects', aliases: ['projexa', 'prj'], codes: { default: 'PRJ', prj: 'PRJ' },
    header: 'PROJEXA', name: 'PROJEXA', tagline: null, logo: 'projexa',
    website: 'projexa-ai.com', mailbox: 'zara@projexa-ai.com', mailReady: false, // mailbox not set up yet
    itemLabel: 'Project', fields: [['Project name', 'name'], ['Project ID', 'id'], ['Module', 'module']], usage: 'projects', credit_word: 'prepaid credits', next_use: 'later use', thanks: 'Thank you for choosing us.', currencyHint: 'INR',
  },
  {
    key: 'startup', aliases: ['rajatsir', 'rajat-sir'], codes: { default: 'COA' }, // registry code COA, from the owner's invoice spec (section 2)
    header: 'RAJAT SIR', name: 'Rajat Sir', tagline: null, logo: 'rajat-sir',
    website: 'rajatsir.com', mailbox: 'rajat@rajatsir.com', mailReady: true, // send and receive tested both ways on 4 Dec 2026, 22:20 IST
    itemLabel: 'Programme', fields: [['Programme name', 'name'], ['Booking ID', 'id'], ['Session date', 'date']], usage: 'programmes', credit_word: 'prepaid credits', next_use: 'later use', thanks: 'Thank you for choosing us.', currencyHint: 'INR',
  },
  {
    key: 'dpdp', aliases: ['veridian', 'dpd'], codes: { default: 'DPD', dpd: 'DPD' },
    header: 'VERIDIAN', name: 'Veridian', tagline: null, logo: 'veridian',
    website: 'veridian-aios.com', mailbox: null, mailReady: false, // jia@ : the one sending and receiving address is still to be fixed
    itemLabel: 'Firm', fields: [['Firm name', 'name'], ['Engagement ID', 'id'], ['Service', 'service']], usage: 'engagements', credit_word: 'prepaid credits', next_use: 'later use', thanks: 'Thank you for choosing us.', currencyHint: 'INR',
  },
];

const norm = (v) => String(v ?? '').trim().toLowerCase();

/** The row a name belongs to (key or alias), or null. */
export function productRow(name) {
  const n = norm(name);
  if (!n) return null;
  return PRODUCTS.find((p) => p.key === n || p.aliases.includes(n)) ?? null;
}

/** The registry code for a name that may carry a variant ("luckydraw" -> LDR). null when the row has no confirmed code. */
export function productCode(name) {
  const row = productRow(name);
  if (!row) return null;
  return row.codes[norm(name)] ?? row.codes.default ?? null;
}

export const productKeys = () => PRODUCTS.map((p) => p.key);
