// Project MONEYPENNY | 28 Dec 2026 | WO-18 (owner answer D-03 A). Moneypenny Chat version 1, copied from marketing-ledger/moneypenny-chat (commit 09de2cd).
/* Embed loader. One <script> tag per page, no inline script needed (works under a strict Content-Security-Policy):
     <script src="https://moneypenny.corporatetambola.com/mpc/mpc-embed.js" data-site="home" data-role="visitor" data-ask="/contact" defer></script>
   It does nothing unless the role is one of visitor, organizer, host, co-host or help desk (never a player screen). A page whose role is only known at run time sets
   window.MPC_CONFIG = { enabled, site, role, base, askPersonHref } before this file instead. The served chat records nothing: no journey or AI address is set. */
(function () {
  "use strict";
  var s = document.currentScript, d = (s && s.dataset) || {};
  var c = window.MPC_CONFIG || (d.site ? { enabled: true, site: d.site, role: d.role, askPersonHref: d.ask, base: String(s.src).replace(/\/[^/]*$/, "") } : {});
  var ROLES = { visitor: 1, host: 1, cohost: 1, organizer: 1, helpdesk: 1 };
  if (c.enabled !== true) return;                       // flag off by default
  var role; try { role = typeof c.role === "function" ? c.role() : c.role; } catch (e) { return; } // a failing role probe must never affect the host page
  if (!ROLES[String(role || "").toLowerCase()]) return; // never a player screen
  if (window.__mpcLoaded) return; window.__mpcLoaded = 1;
  var base = String(c.base || "").replace(/\/$/, "");
  function add(tag, attrs) { var e = document.createElement(tag); for (var k in attrs) e[k] = attrs[k]; (document.head || document.documentElement).appendChild(e); return e; }
  add("link", { rel: "stylesheet", href: base + "/widget.css" });
  Promise.all([fetch(base + "/kb.json").then(function (r) { return r.json(); }), new Promise(function (ok, no) { add("script", { src: base + "/widget.js", onload: ok, onerror: no }); })])
    .then(function (a) { window.MoneypennyChat.init({ kb: a[0], site: c.site, journeyUrl: c.journeyUrl, aiUrl: c.aiUrl, askPersonHref: c.askPersonHref, consentText: c.consentText, features: c.features || {} }); })
    .catch(function () { /* chat is optional: a failure must never affect the page */ });
})();
