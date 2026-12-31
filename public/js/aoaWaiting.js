// Waiting screen (item 8, JS47). Isolated Blackjack layer.
// A friend who joins while a hand is under way sees a clear waiting page with the friends at the table by name,
// and is seated automatically when the game ends. Owner PIN 4444 can switch back to taking a seat straight away.
(function () {
  "use strict";
  if (window.__aoaWaiting) return;
  var sock = null, waiting = null, lobby = null;
  var NativeWS = window.WebSocket;
  function Wrapped(url, protocols) {
    var ws = protocols === undefined ? new NativeWS(url) : new NativeWS(url, protocols);
    if (String(url).indexOf("/ws") >= 0) {
      sock = ws;
      ws.addEventListener("message", function (e) {
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.type === "aoaWaiting") { waiting = m; paint(); }
        if (m.type === "joined") { waiting = null; paint(); }
        if (m.type === "state") { lobby = m.lobby; ownerBox(); }
        if (m.type === "midJoinWaitResult") { var n = document.querySelector(".aoaWaitOwner .wNote"); if (n) n.textContent = m.wait ? "Mid-game joiners now see the waiting screen" : "Mid-game joiners now sit straight down"; }
      });
    }
    return ws;
  }
  Wrapped.prototype = NativeWS.prototype;
  Wrapped.CONNECTING = 0; Wrapped.OPEN = 1; Wrapped.CLOSING = 2; Wrapped.CLOSED = 3;
  window.WebSocket = Wrapped;
  function css() {
    if (document.getElementById("aoaWaitingCSS")) return;
    var s = document.createElement("style"); s.id = "aoaWaitingCSS";
    s.textContent = "#aoaWaiting{position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:radial-gradient(circle at 50% 20%,#1d4a2e,#0b0918 70%);color:#fff;font:700 18px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:center}" +
      "#aoaWaiting .wCard{width:min(520px,100%);max-height:calc(100dvh - 32px);overflow:auto;padding:22px 18px;border-radius:24px;border:3px solid #ffd54f;background:rgba(255,255,255,.05);box-sizing:border-box}" +
      "#aoaWaiting h2{margin:0 0 8px;font-size:clamp(26px,7vw,38px);color:#ffd54f}" +
      "#aoaWaiting .wFriends{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:14px 0}" +
      "#aoaWaiting .wFriend{min-width:92px;padding:10px 8px;border-radius:16px;background:rgba(255,255,255,.08);border:2px solid rgba(124,200,255,.6)}" +
      "#aoaWaiting .wFace{font-size:38px;line-height:1}" +
      "#aoaWaiting .wName{font-weight:900;margin-top:4px;word-break:break-word}" +
      "#aoaWaiting .wSmall{font-size:15px;opacity:.85}" +
      ".aoaWaitOwner{margin:10px 0;padding:10px;border-radius:14px;border:1.5px solid rgba(255,213,79,.5);color:#fff}" +
      ".aoaWaitOwner button{min-height:44px;margin:4px;padding:6px 12px;border-radius:12px;border:2px solid #ffd54f;background:#1d1246;color:#fff;font-weight:900}" +
      ".aoaWaitOwner button.on{background:#ffd54f;color:#1a1200}";
    document.head.appendChild(s);
  }
  function esc(t) { return String(t || "").replace(/[<>&]/g, ""); }
  function paint() {
    css();
    var el = document.getElementById("aoaWaiting");
    if (!waiting) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "aoaWaiting"; el.setAttribute("data-testid", "waiting-screen"); el.setAttribute("role", "status"); document.body.appendChild(el); }
    var html = '<div class="wCard"><h2>Just waiting for this game to end</h2><p>Your friends are mid-game. You\u2019ll sit down at the table automatically when this game finishes.</p><p class="wSmall">Friends at the table:</p><div class="wFriends">';
    (waiting.players || []).forEach(function (q) {
      html += '<div class="wFriend"><div class="wFace">' + (q.isBot ? "\ud83e\udd16" : "\ud83d\ude42") + '</div><div class="wName">' + esc(q.name) + (q.isBot ? " <small>(house)</small>" : "") + "</div></div>";
    });
    html += '</div><p class="wSmall">Room ' + esc(waiting.code) + "</p></div>";
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  function ownerBox() {
    var host = document.querySelector("#settings .setCard") || document.getElementById("settings");
    if (!host || host.querySelector(".aoaWaitOwner")) return;
    css();
    var d = document.createElement("details"); d.className = "aoaWaitOwner";
    d.innerHTML = '<summary>Owner: mid-game joiners (PIN)</summary><input type="password" inputmode="numeric" maxlength="4" placeholder="PIN" aria-label="Owner PIN" style="width:80px;min-height:40px"> <button type="button" data-wait="1">Waiting screen</button><button type="button" data-wait="0">Sit straight down</button><div class="wNote"></div>';
    d.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-wait]"); if (!b) return;
      if (sock && sock.readyState === 1) sock.send(JSON.stringify({ type: "midJoinWait", pin: d.querySelector("input").value, wait: b.dataset.wait === "1" }));
    });
    host.appendChild(d);
  }
  setInterval(ownerBox, 1500);
  window.__aoaWaiting = {};
})();

// Name @ Venue on the waiting screen (JS47)
(function () {
  if (window.__aoaVenueWait) return; window.__aoaVenueWait = true;
  var venues = {};
  var Native = window.WebSocket;
  function onMsg(e) { try { var m = JSON.parse(e.data); if ((m.t || m.type) === "aoaVenues") { (m.players || []).forEach(function (p) { if (p && p.name && p.venue) venues[p.name] = p.venue; }); } } catch (x) {} }
  var W = function (u, pr) { var ws = pr === undefined ? new Native(u) : new Native(u, pr); ws.addEventListener("message", onMsg); return ws; };
  W.prototype = Native.prototype; W.OPEN = 1; W.CLOSED = 3; W.CONNECTING = 0; W.CLOSING = 2; window.WebSocket = W;
  setInterval(function () {
    document.querySelectorAll("#aoaWaiting .wName").forEach(function (el) {
      var base = el.getAttribute("data-aoa-base") || el.textContent.trim();
      if (!el.getAttribute("data-aoa-base")) el.setAttribute("data-aoa-base", base);
      var v = venues[base];
      if (v && !el.querySelector(".aoaVn")) { el.innerHTML = ""; var a = document.createElement("span"); a.textContent = base; var b = document.createElement("span"); b.className = "aoaVn"; b.style.cssText = "display:block;font-size:.75em;color:#ffe27a"; b.textContent = "@ " + v; el.appendChild(a); el.appendChild(b); }
    });
  }, 1000);
})();
