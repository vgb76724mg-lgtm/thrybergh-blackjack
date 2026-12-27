/* Paid auto-sort coin (Gavin, 27 Dec 2026, JS47). Isolated layer.
   Small round ghosted glistening coin (card dividers + recycling arrows, "Sort") on the left under the buttons,
   from 12+ cards. Costs 10% of the entry fee (owner dials behind the PIN), paid into the pot.
   Server validates the payment; the hand is only sorted after the server confirms. Free play chips only. */
(function () {
  var WKEY = "aoa_wallet_mock_v1", WCOOKIE = "aoa_wallet_sync", PAID = "ubj.autoSortPaid.v1";
  var coin = null, busy = false, pending = null, seq = 0, hintDone = false;
  function $(id) { return document.getElementById(id); }
  function U() { return window.__ubj || null; }
  function fmt(n) { return Math.round(n).toLocaleString("en-GB"); }
  function safe(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function readW() { var w = safe(localStorage.getItem(WKEY), null) || {}; if (typeof w.chips !== "number" || !isFinite(w.chips)) w.chips = 5000; return w; }
  function chips() { return Math.max(0, Math.round(Number(readW().chips) || 0)); }
  function addChips(d) {
    var w = readW(); w.chips = Math.max(0, Math.round((Number(w.chips) || 0) + d));
    try { localStorage.setItem(WKEY, JSON.stringify(w)); } catch (e) {}
    try { var c = JSON.parse(JSON.stringify(w)); delete c.hist; document.cookie = WCOOKIE + "=" + encodeURIComponent(JSON.stringify(c)) + "; path=/; max-age=31536000; SameSite=Lax"; } catch (e) {}
    if ($("walletTag")) $("walletTag").textContent = "\uD83E\uDE99 " + fmt(w.chips);
    return w.chips;
  }
  function settings() { var u = U(), g = u && u.game; return (g && g.settings) || {}; }
  function stake() { var u = U(), g = u && u.game, l = u && u.lobby; return Math.round(Number((g && g.entryStake) || (l && l.roundStake) || (l && l.entryStake) || 500)); }
  function pct() { var p = Number(settings().autoSortPct); return isFinite(p) ? Math.max(0, Math.min(50, p)) : 10; }
  function cost() { var p = pct(); if (p === 0) return 0; return Math.max(5, Math.round(stake() * p / 100 / 5) * 5); }
  function showAt() { var n = Number(settings().autoSortAt); return isFinite(n) && n >= 6 ? n : 12; }
  function roundId() { var u = U(), g = u && u.game, l = u && u.lobby; return (g && g.roundId) || (l && l.roundId) || ""; }
  function paidHere() { var L = safe(localStorage.getItem(PAID), {}) || {}; return !!L[roundId()]; }
  function markPaid() { var L = safe(localStorage.getItem(PAID), {}) || {}; L[roundId()] = Date.now(); var k = Object.keys(L); if (k.length > 30) k.sort(function (a, b) { return L[a] - L[b]; }).slice(0, k.length - 30).forEach(function (x) { delete L[x]; }); try { localStorage.setItem(PAID, JSON.stringify(L)); } catch (e) {} }
  function handN() { var u = U(); return u && u.order ? u.order.length : 0; }

  var ICON = '<svg class="ascIco" viewBox="0 0 40 34" aria-hidden="true"><g fill="#fffaf0" stroke="#5a3a00" stroke-width="1.2"><rect x="8" y="9" width="11" height="16" rx="1.6" transform="rotate(-16 13 17)"/><rect x="14.5" y="7" width="11" height="17" rx="1.6"/><rect x="21" y="9" width="11" height="16" rx="1.6" transform="rotate(16 27 17)"/></g><path d="M6 6.5A16 16 0 0 1 33 5" fill="none" stroke="#1f6b2a" stroke-width="2.4" stroke-linecap="round"/><path d="M34.5 1.5L34 7.2L28.8 5.2Z" fill="#1f6b2a"/><path d="M34 28A16 16 0 0 1 7 29.5" fill="none" stroke="#1f6b2a" stroke-width="2.4" stroke-linecap="round"/><path d="M5.5 33L6 27.3L11.2 29.3Z" fill="#1f6b2a"/></svg><span class="ascTxt">Sort</span>';

  function ensureCoin() {
    if (coin) return coin;
    coin = document.createElement("button");
    coin.id = "autoSortCoin"; coin.type = "button"; coin.innerHTML = ICON;
    coin.addEventListener("click", onCoin);
    var ht = document.querySelector(".handTools");
    if (ht) ht.insertBefore(coin, ht.firstChild); else return coin;
    return coin;
  }
  function refresh() {
    var c = ensureCoin();
    var u = U(), g = u && u.game;
    var inPlay = g && (g.phase === "play" || g.phase === "suit");
    var on = settings().autoSortOn !== false;
    var show = !!inPlay && on && handN() >= showAt() && !paidHere();
    c.classList.toggle("show", show && !busy);
    var fee = cost();
    c.setAttribute("aria-label", fee ? "Auto sort, " + fee + " chips into the pot" : "Auto sort");
    if (show) firstHint();
  }
  // first time the coin appears on this phone: a quiet ~2s glisten on the coin itself, once only
  function firstHint() {
    if (hintDone) return;
    try { if (localStorage.getItem("ubj.autoSortHint.v1") === "1") { hintDone = true; return; } localStorage.setItem("ubj.autoSortHint.v1", "1"); } catch (e) {}
    hintDone = true; coin.classList.add("hint"); setTimeout(function () { coin.classList.remove("hint"); }, 2200);
  }
  function softText(msg) {
    var t = document.createElement("div"); t.className = "asSoft"; t.textContent = msg;
    var b = coin.getBoundingClientRect();
    t.style.left = Math.max(8, b.left) + "px"; t.style.top = (b.top - 30) + "px";
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add("gone"); }, 1600);
    setTimeout(function () { t.remove(); }, 2300);
  }
  var RANKS = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];
  var SUITS = { S: 0, H: 1, D: 2, C: 3 };
  function sortedOrder(ids) {
    var key = function (id) { return { r: RANKS.indexOf(id.slice(0, -1)), s: SUITS[id.slice(-1)] }; };
    return ids.slice().sort(function (a, b) { var x = key(a), y = key(b); return x.r - y.r || x.s - y.s; }).reverse();
  }
  function flyCoin(done) {
    var from = coin.getBoundingClientRect(), pot = $("potTag").getBoundingClientRect();
    var t = document.createElement("div");
    t.className = "asToken"; t.innerHTML = ICON;
    var sx = from.width ? from.left : 12, sy = from.width ? from.top : window.innerHeight - 260;
    t.style.left = (sx + from.width / 2 - 23 || sx) + "px";
    t.style.top = (sy + (from.height / 2 - 23 || 0)) + "px";
    document.body.appendChild(t);
    var dx = (pot.left + pot.width / 2) - (sx + (from.width / 2 || 23));
    var dy = (pot.top + pot.height / 2) - (sy + (from.height / 2 || 23));
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      t.style.transform = "translate(" + dx + "px," + dy + "px) scale(.7)";
      t.style.opacity = "0.2";
    }); });
    setTimeout(function () {
      t.remove();
      var p = $("potTag"); p.classList.add("asPotBump"); setTimeout(function () { p.classList.remove("asPotBump"); }, 900);
      if (done) done();
    }, 950);
  }
  function finish(charged) {
    var u = U();
    markPaid();
    if (charged > 0) addChips(-charged);
    u.arrangeHand(sortedOrder(u.order.slice()));
    flyCoin(function () { busy = false; refresh(); });
  }
  function onCoin() {
    if (busy) return;
    var u = U(); if (!u || !u.arrangeHand) return;
    if (paidHere()) { busy = true; coin.classList.remove("show"); finish(0); return; }
    var fee = cost();
    if (chips() < fee) { softText("Not enough chips"); return; }
    var sock = window.__asSock;
    if (!sock || sock.readyState !== 1) { softText("Not connected"); return; }
    busy = true; coin.classList.remove("show");
    var req = "as" + (++seq) + "-" + Date.now();
    pending = { req: req, fee: fee, tries: 0 };
    sock.send(JSON.stringify({ type: "autoSort", chips: chips(), req: req }));
    setTimeout(checkTimeout, 4000);
  }
  function checkTimeout() {
    if (!pending) return;
    if (pending.tries < 1 && window.__asSock && window.__asSock.readyState === 1) {
      pending.tries++;
      window.__asSock.send(JSON.stringify({ type: "autoSort", chips: chips(), req: pending.req }));
      setTimeout(checkTimeout, 4000); return;
    }
    pending = null; busy = false; softText("Try again"); refresh();
  }
  function onResult(m) {
    if (!pending || (m.req && m.req !== pending.req)) return;
    pending = null;
    if (!m.ok) { busy = false; softText(m.reason === "funds" ? "Not enough chips" : "Can't sort now"); refresh(); return; }
    finish(m.already ? 0 : Math.round(Number(m.cost) || 0));
  }
  // watch the game socket without changing game code
  var Orig = window.WebSocket;
  function Wrapped(url, protocols) {
    var ws = protocols === undefined ? new Orig(url) : new Orig(url, protocols);
    window.__asSock = ws;
    ws.addEventListener("message", function (ev) {
      try { var o = JSON.parse(ev.data); if (o && o.type === "autoSortResult") onResult(o); } catch (e) {}
      setTimeout(refresh, 0);
    });
    return ws;
  }
  Wrapped.prototype = Orig.prototype; Wrapped.CONNECTING = 0; Wrapped.OPEN = 1; Wrapped.CLOSING = 2; Wrapped.CLOSED = 3;
  try { window.WebSocket = Wrapped; } catch (e) {}

  function boot() {
    var h = $("hand"); if (!h) return setTimeout(boot, 200);
    new MutationObserver(refresh).observe(h, { childList: true });
    var old = $("sortBtn"); if (old) old.classList.add("asReplaced");
    refresh();
  }
  window.__autoSort = { sortedOrder: sortedOrder, cost: cost };
  boot();
})();
