// Project MONEYPENNY | 28 Dec 2026 | WO-18. The chat files are open to browsers; the signed routes are not; the loader shows nothing on a player screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createApp } from '../src/api.js';
import { FILES, generate } from '../scripts/gen-chat.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = createApp({ db: {}, master: 'x'.repeat(32) });
const get = (path, method = 'GET') => app.fetch(new Request(`https://example.test${path}`, { method }));

test('CH1 each chat file answers 200 without signed headers, with its type and CORS', async () => {
  for (const [name, type] of FILES) {
    const r = await get(`/mpc/${name}`);
    assert.equal(r.status, 200, name);
    assert.equal(r.headers.get('content-type'), type);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal(await r.text(), read(`chat/${name}`));
  }
});

test('CH2 nothing else under /mpc is opened', async () => {
  for (const [path, method] of [['/mpc/other.js', 'GET'], ['/mpc/', 'GET'], ['/mpc/widget.js', 'POST']]) {
    const r = await get(path, method);
    assert.notEqual(r.status, 200, `${method} ${path}`);
  }
});

test('CH3 src/chat.gen.js matches chat/ (run npm run chat)', () => {
  assert.equal(read('src/chat.gen.js'), generate());
});

test('CH4 the served scripts parse and the widget builds an index from the knowledge list', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  new vm.Script(read('chat/mpc-embed.js'));
  vm.runInContext(read('chat/widget.js'), ctx);
  const kb = JSON.parse(read('chat/kb.json'));
  const idx = ctx.MPMatcher.build(kb, { features: {} });
  assert.ok(idx.entries.length > 40);
  assert.ok(!kb.entries.some((e) => e.requires || e.id.startsWith('credits-')), 'no credit answers in the public list');
});

function load(dataset, config) {
  const added = [];
  const head = { appendChild: (e) => added.push(e) };
  const document = {
    currentScript: { src: 'https://moneypenny.example.test/mpc/mpc-embed.js', dataset },
    createElement: (tag) => ({ tag }),
    head,
  };
  const window = config ? { MPC_CONFIG: config } : {};
  vm.runInNewContext(read('chat/mpc-embed.js'), { window, document, fetch: () => new Promise(() => {}), Promise });
  return added.map((e) => e.href || e.src);
}

test('CH5 visitor and organizer pages load the chat from the script address; player pages and a bare tag do not', () => {
  const base = 'https://moneypenny.example.test/mpc';
  for (const role of ['visitor', 'organizer']) assert.deepEqual(load({ site: 'home', role }), [`${base}/widget.css`, `${base}/widget.js`]);
  assert.deepEqual(load({ site: 'home', role: 'player' }), []);
  assert.deepEqual(load({ site: 'home' }), []);
  assert.deepEqual(load({}), []);
  assert.deepEqual(load({ site: 'home', role: 'visitor' }, { enabled: false }), []);
});

test('CH6 answers use the fixed refund sentence and sentences published on home.corporatetambola.com', () => {
  const kb = JSON.parse(read('chat/kb.json'));
  const by = Object.fromEntries(kb.entries.map((e) => [e.id, e.answer]));
  const refund = 'A cancelled or unused amount stays with the game as credit for 365 days; a wrong or double charge is refunded in full.';
  for (const id of ['refund-policy', 'cancel-game', 'credit-for-cancel']) assert.ok(by[id].includes(refund), id);
  assert.ok(by['tax-invoice'].includes('GST is not applicable'));
  assert.equal(by['publish-free'], 'A game of up to 10 people needs no payment: Free up to 10 people.');
  assert.equal(by['tax-invoice'], 'An invoice is issued for each payment. GST is not applicable.');
  for (const id of ['after-game-report', 'data-deletion']) assert.ok(by[id].endsWith('except the details a winner confirms for a prize, which are kept longer.'), id);
  assert.ok(!by['which-games'] && !by['same-price-games']);
  assert.ok(!/tic.?tac|snakes|luck by chance/i.test(JSON.stringify(kb)));
  assert.ok(by['game-price'].includes('100 players ₹2,399') && by['game-price'].includes('10,000 players ₹29,499'));
  for (const e of kb.entries) assert.ok(!/\b(we|our|ours)\b|\bRs\.?\s?\d|Tic Tac Toe|Snakes|Luck by Chance/i.test(e.answer), e.id);
});

// A stand-in page, just enough for the widget to run and for its replies to be read back.
function chat(site) {
  const replies = [];
  const node = () => ({
    children: [],
    appendChild(c) { this.children.push(c); if (c.className === 'mpc-m mpc-bot') replies.push(c.textContent); return c; },
    setAttribute() {}, addEventListener(type, fn) { if (type === 'click') this.click = fn; }, focus() {},
  });
  const body = node();
  const window = { addEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  const document = { createElement: node, body, cookie: '', addEventListener() {} };
  const ctx = vm.createContext({ window, document, navigator: {}, location: { pathname: '/' } });
  vm.runInContext(read('chat/widget.js'), ctx);
  window.MPMatcher = vm.runInContext('MPMatcher', ctx);
  const api = window.MoneypennyChat.init({ kb: JSON.parse(read('chat/kb.json')), site, features: {} });
  return { ask: (q) => { replies.length = 0; api.ask(q); return replies[0]; } };
}

test('CH7 Lucky Draw gets its own published refund wording; other games keep the 23 Dec sentence', () => {
  const lucky = 'If you cancel a paid game before it starts, your payment comes back as Moneypenny Credits, valid for 365 days. Unused credits end at the end of the 365th day.';
  const other = 'stays with the game as credit';
  for (const q of ['do you give refunds', 'how do I cancel a game', 'where did my money go after cancelling']) {
    assert.equal(chat('luckydraw').ask(q), lucky, q);
    for (const site of ['home', 'tambola', 'bingo']) assert.ok(chat(site).ask(q).includes(other), `${site}: ${q}`);
  }
  const home = chat('home');
  assert.ok(!String(home.ask('do you give refunds for lucky draw')).includes(other));
  assert.ok(home.ask('do you give refunds').includes(other), 'the next question decides again');
});
