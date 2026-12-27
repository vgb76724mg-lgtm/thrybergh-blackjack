/* ---- pickup1 (Gavin, 27 Dec 2026): "pick up" glowing text on the DRAW deck. Isolated layer (JS47).
 * Reads the deck's own state classes set by play.js (pickReady = your turn and the deck can be tapped, pickStuck = no legal card, pickPen2 / pickPenBlack = must pick up a stack).
 * Shows "pick up" on the deck ~1.2 s after the player lands in that spot, fades out after ~4 s,
 * and once more at the stall nudge time (~10 s) if they still haven't picked up. Never blocks tapping. */
(function () {
  if (typeof window === "undefined" || window.BjPickupNudge) return;
  var SHOW_MS = 4200, FIRST_MS = 1200, AGAIN_MS = 10000;
  var key = null, timers = [], el = null, log = [];
  function deck() { return document.getElementById("drawPile"); }
  function state() {
    var d = deck(); if (!d) return null;
    if (d.classList.contains("pickPenBlack")) return "penBlack";
    if (d.classList.contains("pickPen2")) return "pen2";
    if (d.classList.contains("pickStuck")) return "stuck";
    if (d.classList.contains("pickReady")) return "ready"; // deck can be tapped to pick up on your turn
    return null;
  }
  function ensure() {
    var d = deck(); if (!d) return null;
    if (!el || el.parentNode !== d) {
      el = d.querySelector(".pkNudge");
      if (!el) { el = document.createElement("span"); el.className = "pkNudge"; el.setAttribute("aria-hidden", "true"); d.appendChild(el); }
    }
    return el;
  }
  function hide() { if (el) { el.classList.remove("on", "pen"); } }
  function clear() { timers.forEach(function (t) { clearTimeout(t); }); timers = []; }
  function show(which) {
    var s = state(); if (!s) return;
    var n = ensure(); if (!n) return;
    n.textContent = "pick up";
    n.classList.remove("on"); void n.offsetWidth;
    n.classList.toggle("pen", s === "pen2" || s === "penBlack");
    n.classList.add("on");
    log.push({ which: which, state: s, at: Date.now() }); if (log.length > 30) log.shift();
    timers.push(setTimeout(hide, SHOW_MS));
  }
  function check() {
    var s = state();
    var k = s ? s + "|" + (deck().getAttribute("data-pk") || "") : null;
    if (s === key) return;
    key = s; clear(); hide();
    if (!s) return;
    timers.push(setTimeout(function () { show("first"); }, FIRST_MS));
    timers.push(setTimeout(function () { show("again"); }, AGAIN_MS));
  }
  function start() {
    var d = deck(); if (!d) return;
    new MutationObserver(check).observe(d, { attributes: true, attributeFilter: ["class"] });
    // a tap on the deck = picked up: hide straight away
    d.addEventListener("pointerdown", function () { clear(); hide(); }, true);
    check();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.BjPickupNudge = { log: log, state: state, show: show };
})();
