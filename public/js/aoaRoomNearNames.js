// Room code close to the friends' names, with both parties' initials beside it (item 3, 31 Dec 2026, JS47).
// Isolated layer: reads the page only (room code, player pills, window.__ubj), never sends anything.
// Same idea as the Seaside Bingo tablet (tvTabletQr.js): host initial + first friend's initial, locked per room.
(function () {
  "use strict";
  if (window.__aoaRoomNearNames) return;
  var KEY = "bj.partyInitials.";
  function ubj() { try { return window.__ubj || null; } catch (e) { return null; } }
  function initialOf(n) { var m = String(n || "").trim().match(/[A-Za-z0-9]/); return m ? m[0].toUpperCase() : ""; }
  function info() {
    var u = ubj(); var lb = u && u.lobby;
    if (!lb || !lb.code) return null;
    var humans = (lb.players || []).filter(function (p) { return !p.isBot; });
    if (humans.length < 1) return null;
    // Only friend rooms: a table of house bots alone has no friends' names to sit beside.
    var friendRoom = humans.length > 1 || !(lb.players || []).some(function (p) { return p.isBot; });
    if (!friendRoom) return null;
    var host = (lb.players || []).filter(function (p) { return p.id === lb.hostId; })[0] || humans[0];
    var me = (lb.players || []).filter(function (p) { return p.id === lb.you; })[0];
    var a = host, b = humans.filter(function (p) { return p.id !== host.id; })[0];
    if (!b && me && me.id !== host.id) b = me;
    var locked = "";
    try { locked = sessionStorage.getItem(KEY + lb.code) || ""; } catch (e) {}
    if (!locked && b) { locked = initialOf(a.name) + initialOf(b.name); try { sessionStorage.setItem(KEY + lb.code, locked); } catch (e) {} }
    return { code: String(lb.code).toUpperCase(), initials: locked || (initialOf(a.name) + "·") };
  }
  function css() {
    if (document.getElementById("aoaRoomNearNamesCSS")) return;
    var s = document.createElement("style"); s.id = "aoaRoomNearNamesCSS";
    s.textContent = ".rnnRow{display:flex;align-items:center;justify-content:flex-start;gap:8px;margin:4px 0 6px 10px}" +
      ".rnnRow .rnnCode{font:900 20px/1 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;letter-spacing:.18em;color:#d8feff;padding:6px 10px 6px 13px;border-radius:10px;background:rgba(45,243,255,.12);border:1.5px solid rgba(45,243,255,.35)}" +
      ".rnnRow .rnnIni{display:inline-flex;align-items:center;justify-content:center;min-width:46px;min-height:32px;padding:2px 9px;border-radius:10px;background:#fff4c2;color:#3a2208;border:2px solid #c9a227;font:900 19px/1 'Arial Black',Arial,sans-serif;letter-spacing:.08em}" +
      "#roomPanel .rnnRow .rnnCode{display:none}" +
      "#roomPanel .rnnIni{min-height:40px;font-size:24px}" +
      "#roomPanel .roomCodeWrap{display:flex;align-items:center;justify-content:center;gap:12px}" +
      "#table.rnnOn #roomTag{visibility:hidden}";
    document.head.appendChild(s);
  }
  function chip(row, d, withCode) {
    row.innerHTML = "";
    if (withCode) { var c = document.createElement("span"); c.className = "rnnCode"; c.textContent = "ROOM " + d.code; row.appendChild(c); }
    var i = document.createElement("span"); i.className = "rnnIni"; i.textContent = d.initials;
    i.title = d.initials.indexOf("·") >= 0 ? "Your initial — friend's initial appears when they join" : "Initials of both parties";
    i.setAttribute("aria-label", i.title + ": " + d.initials);
    row.appendChild(i);
  }
  function paint() {
    css();
    var d = info();
    // 1) Create Room panel: initials beside the big room code.
    var rc = document.getElementById("roomCode");
    if (rc) {
      var wrap = rc.parentElement;
      if (wrap && !wrap.classList.contains("roomCodeWrap")) {
        var w = document.createElement("div"); w.className = "roomCodeWrap";
        rc.before(w); w.appendChild(rc); wrap = w;
      }
      var li = wrap && wrap.querySelector(".rnnIni");
      if (d && wrap) {
        if (!li) { li = document.createElement("span"); li.className = "rnnIni"; li.dataset.testid = "party-initials"; wrap.appendChild(li); }
        if (li.textContent !== d.initials) li.textContent = d.initials;
      } else if (li) li.remove();
    }
    // 2) Table: room code + initials just above the opponents' names.
    var opp = document.getElementById("opponents");
    var table = document.getElementById("table");
    var row = document.getElementById("rnnTableRow");
    var tableShown = table && !table.classList.contains("hidden");
    if (opp && d && tableShown) {
      if (!row) { row = document.createElement("div"); row.id = "rnnTableRow"; row.className = "rnnRow"; row.dataset.testid = "room-near-names"; opp.before(row); }
      var want = d.code + "|" + d.initials;
      if (row.dataset.k !== want) { chip(row, d, true); row.dataset.k = want; }
      row.hidden = false;
      table.classList.add("rnnOn");
    } else { if (row) row.hidden = true; if (table) table.classList.remove("rnnOn"); }
  }
  setInterval(paint, 700);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint); else paint();
  window.__aoaRoomNearNames = { paint: paint, info: info };
})();
