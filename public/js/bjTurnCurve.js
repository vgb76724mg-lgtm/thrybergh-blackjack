// bjTurnCurve (Gavin, 27 Dec 2026): thin flipped green table-edge curve showing whose turn it is (JS47).
// Isolated layer: reads the existing turn classes (.opp.turn, #hand.myTurnAura) and follows the existing "Green turn glow" dial (body.auraOff).
(function () {
  var felt = document.getElementById("felt");
  if (!felt || document.querySelector(".rimCurve")) return;
  document.body.classList.add("curveTurn");
  var NS = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "rimCurve");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  // flipped curves from the approved preview (curve_flip.mjs)
  var PATHS = {
    left: "M 5.4 21 C 12.5 18.5, 18.5 13.2, 22 5.6",
    right: "M 78 5.6 C 81.5 13.2, 87.5 18.5, 94.6 21",
    top: "M 36 0.7 C 44 3.8, 56 3.8, 64 0.7",
    me: "M 36 99.3 C 44 96.2, 56 96.2, 64 99.3"
  };
  var els = {};
  Object.keys(PATHS).forEach(function (k) {
    var p = document.createElementNS(NS, "path");
    p.setAttribute("d", PATHS[k]);
    p.setAttribute("data-curve", k);
    svg.appendChild(p);
    els[k] = p;
  });
  felt.appendChild(svg);

  function settingsOpen() {
    var st = document.getElementById("settings");
    return document.documentElement.classList.contains("aoaBjSettingsOpen") || !!(st && !st.classList.contains("hidden") && !st.hidden);
  }

  function paint() {
    var want = null;
    var hand = document.getElementById("hand");
    if (hand && hand.classList.contains("myTurnAura")) want = "me";
    else {
      var t = document.querySelector("#opponents .opp.turn");
      if (t) {
        var fr = felt.getBoundingClientRect();
        var tr = t.getBoundingClientRect();
        var rel = fr.width ? ((tr.left + tr.width / 2) - fr.left) / fr.width : 0.5;
        want = rel < 0.38 ? "left" : rel > 0.62 ? "right" : "top";
      }
    }
    if (settingsOpen() || document.body.classList.contains("auraOff")) want = null;
    Object.keys(els).forEach(function (k) { els[k].classList.toggle("on", k === want); });
    svg.setAttribute("data-on", want || "");
  }

  var queued = false;
  function schedule() { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; paint(); }); }
  var mo = new MutationObserver(schedule);
  mo.observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: true, childList: true });
  var st = document.getElementById("settings");
  if (st) mo.observe(st, { attributes: true, attributeFilter: ["class", "hidden"] });
  window.addEventListener("resize", schedule);
  setInterval(paint, 500);
  paint();
  window.BjTurnCurve = { paint: paint };
})();
