// Project MONEYPENNY | 28 Dec 2026 | WO-18 (owner answer D-03 A). Moneypenny Chat version 1, copied from marketing-ledger/moneypenny-chat (commit 09de2cd).
/* Moneypenny Chat matcher: keyword + fuzzy, no network. Works in browser (globalThis.MPMatcher) and Node/Worker (module.exports). */
(function (root) {
  var STOP = "a an the i me my we our you your is are am was be to of in on at for and or do does did can could should would will it this that with by from as how what when where who which there any some please about into than then so if have has had get".split(" ");
  var STOPSET = {}; STOP.forEach(function (w) { STOPSET[w] = 1; });
  var SYN = {
    purchase: "buy", paying: "pay", payment: "pay", paid: "pay", charge: "price", cost: "price", fee: "price", fees: "price", pricing: "price", rate: "price", amount: "price", expensive: "price",
    cohost: "cohost", "co-host": "cohost", helper: "helpdesk", guest: "player", guests: "player", people: "player", participant: "player", participants: "player", attendee: "player", colleague: "player", colleagues: "player", employee: "player", employees: "player",
    organiser: "organizer", admin: "organizer", owner: "organizer", url: "link", invite: "invite", invitation: "invite", share: "invite", reimburse: "refund", reimbursement: "refund", "money-back": "refund",
    tambola: "tambola", housie: "tambola", ttt: "tictactoe", snake: "snakes", ladder: "snakes", ladders: "snakes", cancelled: "cancel", canceling: "cancel", cancelling: "cancel", postpone: "reschedule", delay: "reschedule", move: "reschedule",
    broken: "error", bug: "error", failed: "error", fail: "error", crash: "error", problem: "error", issue: "error", wrong: "error", stuck: "error",
    support: "person", human: "person", agent: "person", team: "person", representative: "person", login: "signin", log: "signin", signin: "signin", sign: "signin",
    minutes: "duration", long: "duration", time: "duration", lasts: "duration", expire: "expiry", expires: "expiry", lapse: "expiry", lapses: "expiry", valid: "expiry", validity: "expiry",
    payee:"pay", receipt:"invoice", encash:"refund", withdraw:"refund", cash:"refund", cashout:"refund", revoke:"retire", remove:"retire", delete:"retire", disable:"retire", retire:"retire", fixed:"fair", announcement:"announce", edit:"change", modify:"change", shift:"reschedule", launch:"create", build:"create", make:"create", begin:"create", organise:"create", start:"create", cap:"limit", max:"limit", maximum:"limit", upper:"limit", unlimited:"limit", arrive:"join", late:"join", enter:"join", length:"duration", rights:"right", permission:"right", permissions:"right", access:"right", allowed:"right", wizard:"setup", set:"setup", "set-up":"setup", stages:"step", stage:"step", steps:"step", tracking:"privacy", track:"privacy", record:"privacy", recorded:"privacy", saved:"privacy", save:"privacy", store:"privacy", keep:"privacy", data:"privacy", 
    random: "fair", rigged: "fair", cheat: "fair", unfair: "fair", fairness: "fair", discount: "discount", coupon: "discount", offer: "discount", offers: "discount", promo: "discount", cheaper: "discount"
  };
  var TAGWORDS = { tambola: "tambola", bingo: "bingo", tictactoe: "tictactoe", snakes: "snakes", luckydraw: "luckydraw", luck: "luck" };

  function stem(w) {
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 5 && /ing$/.test(w)) return w.slice(0, -3);
    if (w.length > 4 && /ed$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  function tokens(text) {
    var t = String(text || "").toLowerCase().replace(/co-host/g, "cohost").replace(/tic[\s-]*tac[\s-]*toe/g, "tictactoe").replace(/lucky[\s-]*draw/g, "luckydraw").replace(/luck by chance/g, "luckbychance").replace(/help[\s-]*desk/g, "helpdesk").replace(/sign[\s-]?in/g, "signin").replace(/log[\s-]?in/g, "signin").replace(/[^a-z0-9\s]/g, " ");
    var out = [];
    t.split(/\s+/).forEach(function (w) {
      if (!w || STOPSET[w]) return;
      if (SYN[w]) w = SYN[w];
      w = stem(w);
      if (SYN[w]) w = SYN[w];
      if (w === "luckbychance") w = "luck";
      if (w && !STOPSET[w]) out.push(w);
    });
    return out;
  }
  function ed1(a, b) { // true when edit distance <= 1
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, d = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (la > lb) i++; else if (lb > la) j++; else { i++; j++; }
    }
    return d + (la - i) + (lb - j) <= 1;
  }
  function tokEq(q, v) { return q === v || (q.length >= 6 && v.length >= 6 && ed1(q, v)); }

  function build(kb, opts) {
    opts = opts || {};
    var feats = opts.features || {};
    var entries = kb.entries.filter(function (e) { return !e.requires || feats[e.requires]; });
    var df = {}, N = 0, vocab = {};
    entries.forEach(function (e) {
      e._v = e.variants.map(function (v) { return tokens(v); });
      var seen = {};
      e._v.forEach(function (ts) { ts.forEach(function (t) { seen[t] = 1; vocab[t] = 1; }); });
      Object.keys(seen).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
      N++;
    });
    function idf(t) { return Math.log(1 + N / (1 + (df[t] || 0))) + 0.2; }
    return { entries: entries, idf: idf, vocab: vocab, N: N };
  }

  function scoreEntry(idx, q, e) {
    var best = 0;
    var qset = q;
    var qw = 0; qset.forEach(function (t) { qw += idx.idf(t); });
    if (!qw) return 0;
    e._v.forEach(function (vt) {
      if (!vt.length) return;
      var vw = 0, hit = 0, hitq = 0;
      vt.forEach(function (t) { vw += idx.idf(t); });
      var used = {};
      qset.forEach(function (qt) {
        for (var k = 0; k < vt.length; k++) {
          if (!used[k] && tokEq(qt, vt[k])) { used[k] = 1; hit += idx.idf(vt[k]); hitq += idx.idf(qt); return; }
        }
      });
      var rec = hit / vw, prec = hitq / qw;       // coverage of the variant, coverage of the question
      var s = Math.pow(rec, 0.4) * Math.pow(prec, 0.6);
      if (s > best) best = s;
    });
    return best;
  }

  function match(idx, text, opts) {
    opts = opts || {};
    var q = tokens(text);
    var game = null;
    q.forEach(function (t) { if (TAGWORDS[t]) game = TAGWORDS[t]; });
    var res = idx.entries.map(function (e) {
      var s = scoreEntry(idx, q, e);
      if (game && e.tag === game && s > 0) s = Math.min(1, s * 1.25 + 0.05);
      if (game && /^(tambola|bingo|tictactoe|snakes|luckydraw|luck)$/.test(e.tag) && e.tag !== game) s *= 0.6;
      return { id: e.id, score: s, entry: e };
    }).sort(function (a, b) { return b.score - a.score; });
    var HIGH = opts.high || 0.70, LOW = opts.low || 0.40;
    var top = res[0] || { score: 0 };
    var kind = !q.length || top.score < LOW ? "none" : top.score >= HIGH ? "answer" : "suggest";
    return { kind: kind, top: res.slice(0, 3), score: top.score, tokens: q };
  }

  var api = { tokens: tokens, build: build, match: match, tokEq: tokEq };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MPMatcher = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

/* Moneypenny Chat widget: vanilla JS, mobile first. Layer 1 needs no API. Uses window.MPMatcher (src/matcher.js). */
(function () {
  "use strict";
  var LS = { vid: "mpc_v", consent: "mpc_c", exit: "mpc_x", token: "mpc_t" };
  function ls(op, k, v) { try { if (op === "get") return window.localStorage.getItem(k); if (op === "set") window.localStorage.setItem(k, v); else window.localStorage.removeItem(k); } catch (e) { return null; } return null; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function privacyOn() { var n = navigator; return n.globalPrivacyControl === true || (n.doNotTrack === "1" || n.doNotTrack === "yes") || window.doNotTrack === "1" || n.msDoNotTrack === "1"; }
  var SEG = { console: 1, host: 1, team: 1, game: 1, games: 1, pricing: 1, "how-it-works": 1, organizers: 1, partner: 1, about: 1, contact: 1, privacy: 1, "refund-policy": 1, subprocessors: 1, pay: 1, publish: 1, setup: 1, create: 1, help: 1, credits: 1, moneypenny: 1, report: 1, players: 1, prizes: 1, run: 1, join: 1, tambola: 1, bingo: 1, "tic-tac-toe": 1, "snakes-and-ladders": 1, "luck-by-chance": 1, "lucky-draw": 1, "index.html": 1 };
  function cleanPath(p) { // same allowlist as the Worker: unknown segments (could be names or ids) become :x before anything leaves the device or is kept locally
    return String(p || "/").split("?")[0].split("#")[0].split("/").map(function (s) { var k = s.toLowerCase(); return s === "" || SEG[k] === 1 ? k : ":x"; }).join("/").slice(0, 120);
  }
  function rid() { var a = new Uint8Array(12); (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.floor(Math.random() * 256); }); return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }

  function init(cfg) {
    if (!window.MPMatcher || !cfg || !cfg.kb) return null;
    var feats = cfg.features || {};
    var idx = MPMatcher.build(JSON.parse(JSON.stringify(cfg.kb)), { features: feats });
    var byId = {}; idx.entries.forEach(function (e) { byId[e.id] = e; });
    var SITES = { home: 1, console: 1, tambola: 1, bingo: 1, ttt: 1, snakes: 1, luckydraw: 1, luck: 1 };
    var site = SITES[cfg.site] ? cfg.site : "home";
    // Some sites (the list is in kb.json) give help to organizers and hosts only; a player's question is sent to the organizer.
    var only = cfg.kb.organizersOnly && cfg.kb.organizersOnly.sites.indexOf(cfg.site) >= 0 ? cfg.kb.organizersOnly : null;
    function res(list) { return (list || []).map(function (p) { return new RegExp(p, "i"); }); }
    var playerRe = only ? res(only.participantPatterns) : [];
    var normalRe = only ? res(only.answerNormallyPatterns) : []; // a question that may be an organizer's or host's is answered as usual
    var priv = false; 
    function ck(n) { var m = document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)")); return m ? m[1] : null; }
    var choice = function () { var c = ck("cg_c"); return c === "1" || c === "0" ? c : ls("get", LS.consent); }; // the site banner decision (cookie cg_c) wins, so a visitor is asked once
    var recording = function () { return !privacyOn() && choice() === "1" && !!cfg.journeyUrl && !!ls("get", LS.token); }; // needs the server receipt too
    var consentUrl = cfg.consentUrl || (function (u) { return u.slice(-2) === "/j" ? u.slice(0, -2) + "/c" : u; })(cfg.journeyUrl || "");
    function ymNow() { return new Date().toISOString().slice(0, 7); }
    function tokenFresh() { var t = ls("get", LS.token) || ""; return !!t && (t.slice(0, 7) === ymNow()); }
    function getReceipt(done) { if (privacyOn() || tokenFresh() || !cfg.journeyUrl) return done(); try { fetch(consentUrl, { method: "POST", body: JSON.stringify({ vid: vid() }), headers: { "content-type": "text/plain" }, credentials: "omit" }).then(function (r) { return r.status === 200 ? r.json() : null; }).then(function (j) { if (j && j.token) ls("set", LS.token, j.token); done(); }).catch(done); } catch (e) { done(); } }
    var queue = [];

    function send(ev) {
      if (!recording()) return;
      ev.ts = Date.now(); ev.site = site; ev.path = ev.path || cleanPath(location.pathname); queue.push(ev); flush(false);
    }
    function flush(beacon) {
      if (!queue.length || !recording()) return;
      var body = JSON.stringify({ vid: vid(), ct: ls("get", LS.token), events: queue.splice(0, queue.length) });
      try {
        if (beacon && navigator.sendBeacon) navigator.sendBeacon(cfg.journeyUrl, new Blob([body], { type: "text/plain" }));
        else fetch(cfg.journeyUrl, { method: "POST", body: body, headers: { "content-type": "text/plain" }, keepalive: true, credentials: "omit" }).catch(function () {});
      } catch (e) {}
    }
    function vid() { var cv = ck("cg_v"); if (choice() === "1" && cv && /^[0-9a-f]{24}$/.test(cv)) return cv; var v = ls("get", LS.vid); if (!v) { v = rid(); ls("set", LS.vid, v); } return v; }

    // ---- UI ----
    var root = el("div", "mpc"); root.setAttribute("data-mpc", "1");
    var fab = el("button", "mpc-fab", "Help"); fab.type = "button"; fab.setAttribute("aria-label", "Open Moneypenny help"); fab.setAttribute("aria-expanded", "false");
    var panel = el("section", "mpc-panel"); panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Moneypenny help guide");
    var head = el("header", "mpc-head"); head.appendChild(el("strong", "", "Moneypenny help"));
    var close = el("button", "mpc-x", "×"); close.type = "button"; close.setAttribute("aria-label", "Close help"); head.appendChild(close);
    var log = el("div", "mpc-log"); log.setAttribute("role", "log"); log.setAttribute("aria-live", "polite");
    var consent = el("div", "mpc-consent");
    var form = el("form", "mpc-form");
    var input = el("input", "mpc-in"); input.type = "text"; input.maxLength = 200; input.placeholder = "Type your question"; input.setAttribute("aria-label", "Your question"); input.autocomplete = "off";
    var go = el("button", "mpc-go", "Ask"); go.type = "submit";
    form.appendChild(input); form.appendChild(go);
    panel.appendChild(head); panel.appendChild(log); panel.appendChild(consent); panel.appendChild(form);
    root.appendChild(panel); root.appendChild(fab); document.body.appendChild(root);

    function bot(text) { var m = el("div", "mpc-m mpc-bot", text); log.appendChild(m); log.scrollTop = log.scrollHeight; return m; }
    function me(text) { log.appendChild(el("div", "mpc-m mpc-me", text)); }
    function chips(list) {
      var w = el("div", "mpc-chips");
      list.forEach(function (e) { var b = el("button", "mpc-chip", e.variants[0].charAt(0).toUpperCase() + e.variants[0].slice(1) + "?"); b.type = "button"; b.addEventListener("click", function () { me(e.variants[0]); show(e, true); }); w.appendChild(b); });
      log.appendChild(w); log.scrollTop = log.scrollHeight;
    }
    function person() {
      var href = cfg.askPersonHref || "#ask-person";
      var a = el("a", "mpc-person", "Ask a person"); a.href = href; a.rel = "noopener";
      a.addEventListener("click", function () { send({ kind: "person" }); }); log.appendChild(a); log.scrollTop = log.scrollHeight;
    }
    function show(e, related) {
      bot(e.answer); send({ kind: "ask", qid: e.id });
      if (related) { var o = idx.entries.filter(function (x) { return x.tag === e.tag && x.id !== e.id; }).slice(0, 2); if (o.length) chips(o); }
    }
    function scrubWords(text) { // only words that exist in the KB vocabulary leave the browser; digits and addresses are dropped
      return MPMatcher.tokens(text.replace(/\S*@\S*/g, " ").replace(/\d+/g, " ")).filter(function (t) { return idx.vocab[t]; }).slice(0, 8).join(" ");
    }
    function ask(text) {
      text = String(text || "").trim().slice(0, 200); if (!text) return;
      me(text); var plain = text.replace(/\u2019/g, "'").replace(/\s+/g, " ");
      var has = function (re) { return re.test(plain); };
      if (playerRe.some(has) && !normalRe.some(has)) { bot(only.answer); send({ kind: "ask", qid: "participant" }); person(); return; }
      var r = MPMatcher.match(idx, text);
      if (r.kind === "answer") { show(r.top[0].entry, false); var rest = r.top.slice(1).filter(function (t) { return t.score > 0.3; }).map(function (t) { return t.entry; }); if (rest.length) { bot("Related:"); chips(rest); } }
      else if (r.kind === "suggest") { bot("Did you mean one of these?"); chips(r.top.map(function (t) { return t.entry; })); send({ kind: "ask", qid: "suggest:" + r.top[0].id }); person(); }
      else {
        bot("I am not sure about this one. Here are the closest questions, or a person can help."); var near = r.top.filter(function (t) { return t.score > 0.12; }).map(function (t) { return t.entry; }); if (near.length) chips(near);
        send({ kind: "nomatch", words: scrubWords(text) }); person();
        if (feats.ai && cfg.aiUrl) { var b = el("button", "mpc-chip mpc-ai", "Try the AI helper (test)"); b.type = "button"; b.addEventListener("click", function () { b.disabled = true; aiAsk(text); }); log.appendChild(b); }
      }
    }
    function aiAsk(text) {
      var w = bot("One moment...");
      fetch(cfg.aiUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: text, site: site, vid: recording() ? vid() : undefined }), credentials: "omit" })
        .then(function (r) { return r.json(); }).then(function (j) { w.textContent = (j && j.answer) || "I am not sure. A person can help."; if (!j || j.sure === false) person(); })
        .catch(function () { w.textContent = "I am not sure. A person can help."; person(); });
    }

    function renderConsent() {
      consent.textContent = ""; var c = choice();
      if (privacyOn() || c === "1" || c === "0" || !cfg.journeyUrl) { consent.hidden = true; return; }
      consent.hidden = false;
      consent.appendChild(el("span", "", cfg.consentText || "Moneypenny may note which page you used and when, so help can find you faster. Your typed words stay with you."));
      var ok = el("button", "mpc-ok", "OK"); ok.type = "button"; var no = el("button", "mpc-no", "No thanks"); no.type = "button";
      ok.addEventListener("click", function () { ls("set", LS.consent, "1"); renderConsent(); getReceipt(function () { send({ kind: "open" }); }); });
      no.addEventListener("click", function () { ls("set", LS.consent, "0"); ls("set", LS.token, ""); renderConsent(); });
      consent.appendChild(ok); consent.appendChild(no);
    }

    var opened = false;
    function open() {
      panel.hidden = false; fab.setAttribute("aria-expanded", "true"); fab.hidden = true;
      if (!opened) {
        opened = true; bot((only && only.welcome) || cfg.kb.welcome || "Welcome! Ask anything about creating a game, paying, roles or game rules.");
        var starters = (cfg.kb.starters || ["game-price", "create-game", "invite-players", "refund-policy", "role-host"]).map(function (i) { return byId[i]; }).filter(Boolean).slice(0, 4); chips(starters);
      }
      renderConsent(); if (recording()) send({ kind: "open" }); input.focus();
    }
    function shut() { panel.hidden = true; fab.hidden = false; fab.setAttribute("aria-expanded", "false"); fab.focus(); }
    fab.addEventListener("click", open); close.addEventListener("click", shut);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) shut(); });
    form.addEventListener("submit", function (e) { e.preventDefault(); var t = input.value; input.value = ""; ask(t); });

    // ---- exit and return ----
    if (recording()) {
      var last = null; try { last = JSON.parse(ls("get", LS.exit) || "null"); } catch (e) {}
      if (last && last.ts) { ls("del", LS.exit); send({ kind: "return", gap_s: Math.max(0, Math.round((Date.now() - last.ts) / 1000)) }); }
    }
    function leave() {
      if (!recording()) return;
      var p = cleanPath(location.pathname); ls("set", LS.exit, JSON.stringify({ ts: Date.now(), path: p }));
      queue.push({ kind: "exit", ts: Date.now(), site: site, path: p }); flush(true);
    }
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") leave(); });
    if (choice() === "1") getReceipt(function () {}); // consent already given on the site banner: fetch the receipt once
    window.addEventListener("pagehide", leave);
    return { ask: ask, open: open, _idx: idx };
  }
  window.MoneypennyChat = { init: init, _cleanPath: cleanPath };
})();
