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

test('CH6 answers use sentences published on the live pages', () => {
  const kb = JSON.parse(read('chat/kb.json'));
  const by = Object.fromEntries(kb.entries.map((e) => [e.id, e.answer]));
  const refund = 'If a paid game is cancelled before its start, the payment comes back as Moneypenny Credits in the same currency, valid for at least 365 days from the day of cancellation; a wrong or double charge is refunded in full.';
  for (const id of ['refund-policy', 'cancel-game', 'credit-for-cancel']) assert.equal(by[id], refund, id);
  assert.ok(by['player-limit'].startsWith('A game of up to 10 people needs no payment: Free up to 10 people.') && by['player-limit'].includes('Up to 100 participants: ₹2,399 / US$34.'));
  assert.ok(by['contact-seller'].endsWith('Requests are answered within 7 days.'));
  for (const e of kb.entries) assert.ok(!/valid for 365 days|365th day|within 30 days/.test(e.answer), e.id);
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
  const links = [];
  const node = () => ({
    children: [],
    appendChild(c) { this.children.push(c); if (c.className === 'mpc-m mpc-bot') replies.push(c.textContent); if (c.className === 'mpc-person') links.push(c.textContent); return c; },
    setAttribute() {}, addEventListener(type, fn) { if (type === 'click') this.click = fn; }, focus() {},
  });
  const body = node();
  const window = { addEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  const document = { createElement: node, body, cookie: '', addEventListener() {} };
  const ctx = vm.createContext({ window, document, navigator: {}, location: { pathname: '/' } });
  vm.runInContext(read('chat/widget.js'), ctx);
  window.MPMatcher = vm.runInContext('MPMatcher', ctx);
  const api = window.MoneypennyChat.init({ kb: JSON.parse(read('chat/kb.json')), site, features: {} });
  return { ask: (q) => { replies.length = 0; links.length = 0; api.ask(q); return replies[0]; }, links };
}

test('CH7 every game gets the same refund wording: a cancelled payment comes back as credits', () => {
  const credits = 'the payment comes back as Moneypenny Credits';
  for (const site of ['home', 'console', 'tambola', 'bingo', 'luckydraw']) {
    for (const q of ['do you give refunds', 'how do I cancel a game', 'where did my money go after cancelling']) assert.ok(chat(site).ask(q).includes(credits), `${site}: ${q}`);
  }
  assert.ok(!read('chat/kb.json').includes('stays with the game'));
});

// REG-S1021: the coaching site has its own short list, taken from that site's own published text.
test('CH8 the coaching site is served its own list and the same scripts from its own folder', async () => {
  for (const [name, type] of FILES) {
    const r = await get(`/mpc/rajatsir/${name}`);
    assert.equal(r.status, 200, name);
    assert.equal(r.headers.get('content-type'), type);
    assert.equal(await r.text(), read(`chat/${name === 'kb.json' ? 'kb-rajatsir.json' : name}`));
  }
});

test('CH9 the coaching list answers coaching questions and says nothing about games', () => {
  const kb = JSON.parse(read('chat/kb-rajatsir.json'));
  const ids = new Set(kb.entries.map((e) => e.id));
  assert.ok(kb.welcome && kb.starters.every((id) => ids.has(id)));
  for (const e of kb.entries) assert.ok(!/\b(we|our|ours)\b|\bRs\.?\s?\d|tambola|bingo|lucky draw|moneypenny/i.test(e.answer), e.id);
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(read('chat/widget.js'), ctx);
  const M = vm.runInContext('MPMatcher', ctx);
  const idx = M.build(kb, { features: {} });
  for (const e of kb.entries) for (const v of e.variants) {
    const r = M.match(idx, v);
    assert.equal(r.kind, 'answer', v);
    assert.equal(r.top[0].entry.answer, e.answer, v);
  }
});

// Terms 9.1 to 9.4 (home.corporatetambola.com/terms): no ranking, no top-ten list, and Tambola prize places follow section 9.2.
test('CH10 winner answers follow the published Game rules', () => {
  const kb = JSON.parse(read('chat/kb.json'));
  const by = Object.fromEntries(kb.entries.map((e) => [e.id, e.answer]));
  const first = 'A correct claim made in time can win the prize: it must be made before the next number is called, or within the further numbers the organizer allowed for the game. Prize places go first to the claims completed on the earliest number, not to the first press of Claim. Correct claims that complete a prize on the same number count as made together: as the organizer’s setting for the game decides, they take that prize’s open winning places one after the other in a fixed public order (the setting for a new game; anyone left when the places run out does not win it), or they share one winning place and the organizer or host decides how it is shared. Under sharing, a tie on the 90th number for a Super Bumper House with two or more places still open fills those places one by one in the same order, and all who remain share the last one.';
  assert.ok(by['rules-tambola'].includes(first));
  assert.ok(by['winners-ties'].includes(first));
  for (const e of kb.entries) assert.ok(!/first correct claim/i.test(e.answer), e.id);
  assert.ok(by['winners-ties'].includes('the software breaks the tie by a fixed public rule that nobody can change.'));
  for (const e of kb.entries) assert.ok(!/fifth|top.?ten|next measure|first to complete|how any tie was settled/i.test(e.answer), e.id);
});

// Owner, 29 Dec 2026: the home site help is for organizers and hosts only.
test('CH11 on the home site a player is asked to see the organizer; organizer and host questions are still answered', () => {
  const kb = JSON.parse(read('chat/kb.json'));
  const polite = kb.organizersOnly.answer;
  const player = ['where is my ticket', 'how do I join the game', 'I cannot join', 'how can I claim full house', 'my claim was rejected', 'did I win', 'when will I get my prize', 'I didn\u2019t receive the invite', 'I am a player, what now', 'I was invited, how does it work'];
  for (const q of player) assert.equal(chat('home').ask(q), polite, q);
  for (const e of kb.entries) for (const v of e.variants) assert.notEqual(chat('home').ask(v), polite, v);
  for (const q of ['how do I join as a partner', 'can I change the prizes', 'a player cannot join', 'how do people join my game', 'where do I get my invoice']) assert.notEqual(chat('home').ask(q), polite, q);
});

test('CH12 the console and the game sites answer as before', () => {
  for (const site of ['console', 'tambola', 'bingo', 'luckydraw']) assert.notEqual(chat(site).ask('where is my ticket'), JSON.parse(read('chat/kb.json')).organizersOnly.answer, site);
});

test('CH13 an organizer or host question is never sent away, even when it sounds like a player', () => {
  const polite = JSON.parse(read('chat/kb.json')).organizersOnly.answer;
  const asked = [
    'I was invited as a co-host, what can I do', 'I have been invited to be a host', 'I am invited as a host, how do I sign in',
    'I didn\'t get the invite to be a co-host', 'I never received the invitation e-mail for my host link',
    'I won\'t be able to host that day, can I change the date', 'I won\'t need the game, how do I cancel', 'I won\u2019t be there, what now',
    'how do I claim a refund', 'how can I claim my money back', 'when can I claim the refund', 'can I claim GST on the invoice', 'I can\'t claim my credit',
    'how do I join as an organizer', 'how do I join the partner programme', 'how can I join as your reseller',
    'where do I set my prize', 'can I change my prize after publishing', 'how long is my claim window for players', 'can I win a discount',
    'I cannot join the console as host', 'a player says my ticket is missing, what do I do',
  ];
  for (const q of asked) assert.notEqual(chat('home').ask(q), polite, q);
});

test('CH14 the reply to a player offers Ask a person', () => {
  const home = chat('home');
  assert.equal(home.ask('where is my ticket'), JSON.parse(read('chat/kb.json')).organizersOnly.answer);
  assert.deepEqual(home.links, ['Ask a person']);
});

// CH15 (0.5.21): the owner rule is that help text says "e-mail" only, never "work e-mail" or "company e-mail".
test('CH15 help text never says work or company e-mail', () => {
  for (const name of ['kb.json', 'kb-rajatsir.json']) {
    const text = read(`chat/${name}`);
    assert.ok(!/\b(work|company|office|corporate)[ -]?e-?mail\b/i.test(text), name);
  }
  assert.ok(read('src/chat.gen.js').includes('signs in with their e-mail address'));
});
