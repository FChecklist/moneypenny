// Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: the three mutations used by tools/mutation-check.sh.
// Each mutation puts one banned thing back into payer output. The file is changed in the CI runner only; nothing is committed.
import { readFileSync, writeFileSync } from 'node:fs';

const MUTATIONS = {
  // A: the product word on the receipt page
  A: ['src/invoice/render.js', '<div class="title">RECEIPT</div>', '<div class="title">RECEIPT Moneypenny</div>'],
  // B: a GSTIN line at the top of the e-mail text
  B: ['src/invoice/render.js', 'const L = [];', "const L = ['GSTIN 00AAAAA0000A1Z5'];"],
  // C: the default currency name goes back to the product word (balance, quote and widget show it)
  C: ['src/settings.js', "currency_name: { type: 'str', def: 'Credits'", "currency_name: { type: 'str', def: 'Moneypenny'"],
};

const key = process.argv[2];
const m = MUTATIONS[key];
if (!m) throw new Error(`unknown mutation: ${key}`);
const [file, from, to] = m;
const text = readFileSync(file, 'utf8');
const count = text.split(from).length - 1;
if (count !== 1) throw new Error(`mutation ${key}: anchor found ${count} times in ${file}`);
writeFileSync(file, text.split(from).join(to));
console.log(`mutation ${key} applied to ${file}`);
