// Thrybergh Blackjack — TV spectator table (JS47). Never shows private hands.
import { SUIT_SYMBOLS } from "/shared/engine.js?v=pile2";
const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const roomParam = (qs.get("room") || "").toUpperCase();
let ws = null, lobby = null, game = null, code = roomParam;
let stakeRaiseSeen = null;

function fmt(n) { return Math.round(Number(n) || 0).toLocaleString("en-GB"); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  ws.onopen = () => {
    if (roomParam) ws.send(JSON.stringify({ type: "tvWatch", code: roomParam }));
    else ws.send(JSON.stringify({ type: "tvHost" }));
  };
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "tvMissing") {
      ws.send(JSON.stringify({ type: "tvHost" }));
      return;
    }
    if (m.type === "roomGone") {
      $("tvWait").textContent = "Table closed — opening a fresh one…";
      ws.send(JSON.stringify({ type: "tvHost" }));
      return;
    }
    if (m.type === "ownerOk") { if (window.__ubjtvHost) { window.__ubjtvHost.ownerOk(m.settings || {}); if (window.__ubjtvSaved) { window.__ubjtvHost.saved(); window.__ubjtvSaved = false; } } return; }
    if (m.type === "error") { if (window.__ubjtvHost && /PIN/.test(m.message || "")) window.__ubjtvHost.ownerErr(m.message); return; }
    if (m.type === "tv") {
      lobby = m.lobby; game = m.game || null;
      noteStakeRaise(lobby && lobby.stakeRaise);
      code = lobby.code;
      if (!roomParam && code) history.replaceState(null, "", "/tv?room=" + code);
      render();
      tvFlights(game);
      tvLapPills(game);
    }
  };
  ws.onclose = () => setTimeout(connect, 1200);
}

function paintPile() {
  const el = $("tvPile");
  if (!game || !game.top) { el.textContent = ""; el.className = "tvCard"; tvPileShown = null; return; }
  if (tvHold && tvPileShown) {
    const hs = tvPileShown.suit;
    el.className = "tvCard" + (hs === "H" || hs === "D" ? " red" : "");
    el.innerHTML = '<span class="pip">' + tvPileShown.rank + (SUIT_SYMBOLS[hs] || "") + "</span><span>" + (SUIT_SYMBOLS[hs] || "") + "</span>";
    return;
  }
  const suit = game.top.rank === "A" && game.activeSuit ? game.activeSuit : game.top.suit;
  tvPileShown = { rank: game.top.rank, suit };
  tvTurnShown = game.phase === "suit" ? game.awaitingSuit : game.turn;
  const red = suit === "H" || suit === "D";
  const sym = SUIT_SYMBOLS[suit] || "";
  const rank = game.top.rank;
  el.className = "tvCard" + (red ? " red" : "");
  el.innerHTML = '<span class="pip">' + rank + sym + "</span><span>" + sym + "</span>";
}

function render() {
  if (!lobby) return;
  if (window.BjLaps && window.BjLaps.watchTurn) window.BjLaps.watchTurn(game, true, lobby);
  if (game) tvBeginHold(game);
  $("tvCode").textContent = lobby.code;
  const join = location.origin + "/play?room=" + lobby.code;
  $("tvQr").src = "/qr.svg?text=" + encodeURIComponent(join);
  const stake = lobby.entryStake || 500;
  $("tvStake").textContent = "Buy-in: " + fmt(stake) + " chips each";
  const pot = (game && game.pot != null) ? game.pot : (lobby.pot || 0);
  $("tvPot").textContent = "POT " + fmt(pot);
  const humans = (lobby.players || []).filter((p) => !p.isBot).length;
  $("tvWait").textContent = humans ? (lobby.phase === "lobby" ? "Players in — host taps Deal on their phone" : "Live table") : "Waiting for players — scan QR to join!";
  if (lobby.phase === "lobby" && humans) $("tvWait").textContent = "Waiting for players — scan QR to join!";
  if (lobby.phase === "lobby") $("tvWait").classList.remove("hidden");

  const seats = (game && game.players) || lobby.players || [];
  const turn = game && tvHold && tvTurnShown != null ? tvTurnShown : (game ? game.turn : -1);
  $("tvSeats").innerHTML = seats.map((p, i) => {
    const count = p.count != null ? p.count : 0;
    const backs = Array.from({ length: Math.min(count, 5) }, () => '<span class="bk"></span>').join("");
    const vuln = game && (game.vulnerables || []).some((v) => v.idx === i);
    const lc = p.lastCard || p.count === 1 ? '<div class="lc">' + (vuln ? "NO CALL!" : "LAST CARD!") + "</div>" : "";
    const active = game && game.phase !== "over" && turn === i;
    return '<div class="seat' + (active ? " turn" : "") + '" data-seat="' + i + '"><div class="av">' + (p.avatar || "") + '</div><div class="nm">' + esc(p.name) + (p.isBot ? " 🤖" : "") + '</div><div class="backs">' + backs + '<span class="cnt">' + (game ? count : "") + "</span></div>" + (game ? lc : "") + "</div>";
  }).join("");

  paintPile();
  // turn4 (Gavin, 27 Dec 2026): always show whose turn it is on the TV
  (() => {
    let el = document.getElementById("tvTurnWho");
    if (!el) {
      el = document.createElement("div");
      el.id = "tvTurnWho";
      el.className = "tvTurnWho";
      const seats = document.getElementById("tvSeats");
      if (seats && seats.parentNode) seats.parentNode.insertBefore(el, seats.nextSibling);
      else document.body.appendChild(el);
    }
    let txt = "";
    if (game && game.phase !== "over" && seats[turn]) {
      const idx = game.phase === "suit" && !(tvHold && tvTurnShown != null) ? game.awaitingSuit : turn;
      const pl = seats[idx];
      if (pl) txt = pl.name + "’s turn" + (game.phase === "suit" ? " · picking a suit" : "");
    }
    el.textContent = txt;
    el.classList.toggle("hidden", !txt);
  })();
  if (window.__ubjtvHost) window.__ubjtvHost.paint();
  $("tvDraw").textContent = game ? game.drawCount + " left" : "";
  const pend = game && game.pending;
  const stack = $("tvStack");
  if (pend && pend.count > 0) { stack.textContent = pend.type === "skip" ? "MISS ×" + pend.count : "+" + pend.count; stack.classList.remove("hidden"); }
  else stack.classList.add("hidden");

  const win = $("tvWin");
  if (game && game.phase === "over" && game.winner != null) {
    const w = game.players[game.winner];
    win.textContent = "🏆 " + w.name + " wins the " + fmt(pot) + "-chip pot!";
    win.classList.remove("hidden");
  } else win.classList.add("hidden");
}
connect();
window.__ubjtv = { get lobby() { return lobby; }, get game() { return game; } };

function noteStakeRaise(n) {
  n = Number(n) || 0;
  if (stakeRaiseSeen == null) { stakeRaiseSeen = n; return; }
  if (n > stakeRaiseSeen) {
    stakeRaiseSeen = n;
    let el = document.getElementById("raiseFlash");
    if (!el) {
      el = document.createElement("div");
      el.id = "raiseFlash";
      el.className = "raiseFlash";
      el.setAttribute("data-testid", "raise-flash");
      document.body.appendChild(el);
    }
    el.textContent = "!! RAISE STAKES !!";
    el.classList.remove("hidden");
    clearTimeout(noteStakeRaise.t);
    noteStakeRaise.t = setTimeout(() => el.classList.add("hidden"), 1600);
  } else stakeRaiseSeen = n;
}

// ---------- Landlord host controls on the pub telly (26 Dec 2026, JS47) ----------
(function mountTvHost() {
  const sendTv = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on("tvStartBtn", () => sendTv({ type: "tvStart" }));
  on("tvNewBtn", () => sendTv({ type: "tvNewTable" }));
  on("tvBotBtn", () => sendTv({ type: "tvAddBot" }));
  on("tvFillBtn", () => sendTv({ type: "tvFillBots" }));
  document.querySelectorAll("[data-tvstake]").forEach((b) => { b.onclick = () => sendTv({ type: "tvSetStake", stake: Number(b.dataset.tvstake) }); });
  on("tvRaiseBtn", () => {
    const cur = Math.round(Number((lobby && lobby.entryStake) || 500));
    const steps = [250, 500, 1000, 2500, 5000];
    const next = steps.find((n) => n > cur) || Math.min(5000, cur + 500);
    sendTv({ type: "tvSetStake", stake: next });
  });
  let tvPin = "";
  const panel = $("tvOwner");
  on("tvGearBtn", () => { panel.classList.remove("hidden"); $("tvPinErr").textContent = ""; if ($("tvOwnerBody").classList.contains("hidden")) setTimeout(() => $("tvPinIn").focus(), 50); });
  const closePanel = () => panel.classList.add("hidden");
  on("tvOwnClose", closePanel);
  on("tvPinClose", closePanel);
  const unlock = () => { tvPin = $("tvPinIn").value.trim(); sendTv({ type: "tvOwnerGet", pin: tvPin }); };
  on("tvPinGo", unlock);
  $("tvPinIn").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); unlock(); } });
  on("tvOwnSave", () => {
    window.__ubjtvSaved = true;
    sendTv({ type: "tvOwner", pin: tvPin || "4444", settings: { botCount: Number($("tvOwnBots").value), startingCards: Number($("tvOwnStart").value), lastCardPenalty: $("tvOwnLast").checked, entryStake: Number($("tvOwnStake").value), botTurnMs: Number($("tvOwnPace") ? $("tvOwnPace").value : 5000) } });
  });
  function paintTvPace() { const el = $("tvOwnPace"); if (el && $("tvOwnPaceVal")) $("tvOwnPaceVal").textContent = (Number(el.value) / 1000).toFixed(2).replace(/0$/, "") + "s"; }
if ($("tvOwnPace")) $("tvOwnPace").addEventListener("input", paintTvPace);
window.__ubjtvHost = {
    ownerOk(s) {
      $("tvPinRow").classList.add("hidden"); $("tvPinClose").classList.add("hidden");
      $("tvOwnerBody").classList.remove("hidden");
      $("tvPinErr").textContent = "";
      $("tvOwnBots").value = s.botCount; $("tvOwnStart").value = s.startingCards; $("tvOwnLast").checked = !!s.lastCardPenalty;
      $("tvOwnStake").value = String(s.entryStake || 500);
      if ($("tvOwnPace")) { $("tvOwnPace").value = String(s.botTurnMs || 5000); paintTvPace(); }
    },
    ownerErr(msg) { $("tvPinErr").textContent = msg || "Wrong PIN"; },
    saved() { $("tvOwnNote").textContent = "Saved ✓"; },
    paint() {
      if (!lobby) return;
      const stake = Math.round(Number(lobby.entryStake || 500));
      document.querySelectorAll("[data-tvstake]").forEach((b) => b.classList.toggle("on", Number(b.dataset.tvstake) === stake));
      const inLobby = lobby.phase === "lobby";
      $("tvBotBtn").disabled = !inLobby; $("tvFillBtn").disabled = !inLobby;
      document.querySelectorAll("[data-tvstake]").forEach((b) => { b.disabled = !inLobby; });
      $("tvRaiseBtn").disabled = !inLobby;
      const sb = $("tvStartBtn");
      if (lobby.phase === "over") sb.textContent = "▶ DEAL AGAIN";
      else if (lobby.phase === "play") sb.textContent = "▶ DEALING…";
      else sb.textContent = "▶ START / DEAL";
      sb.disabled = lobby.phase === "play";
    },
  };
})();

// ---- Screen Wake Lock keep-awake (Gavin, 26 Dec 2026, JS47): phones / TV stop dimming mid-game ----
// Requested on the first tap, re-requested when the page becomes visible again; silently ignored if unsupported.
(function aoaKeepAwake() {
  if (typeof window === "undefined" || window.__aoaKeepAwake) return;
  let lock = null, pending = false, tapped = false;
  const supported = () => { try { return "wakeLock" in navigator && typeof navigator.wakeLock.request === "function"; } catch { return false; } };
  const request = () => {
    if (!supported() || pending || document.visibilityState !== "visible" || (lock && !lock.released)) return;
    pending = true;
    try {
      navigator.wakeLock.request("screen").then((l) => { pending = false; lock = l; l.addEventListener?.("release", () => { if (lock === l) lock = null; }); }, () => { pending = false; });
    } catch { pending = false; }
  };
  const onTap = () => { tapped = true; request(); };
  document.addEventListener("pointerdown", onTap, true);
  document.addEventListener("touchend", onTap, true);
  document.addEventListener("keydown", onTap, true);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && tapped) request(); });
  window.__aoaKeepAwake = { request, held: () => !!(lock && !lock.released) };
})();


// ---- 1-tap ⛶ Fullscreen toggle (TV top bar), same as Neon Pub Quiz TV. Hidden when the browser can't do fullscreen. Credit: JS47 ----
(function aoaTvFullscreen() {
  const btn = document.getElementById("fsBtn");
  if (!btn || btn.__aoaFsWired) return;
  btn.__aoaFsWired = true;
  const el = document.documentElement;
  const supported = !!(el.requestFullscreen || el.webkitRequestFullscreen);
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  if (!supported) { btn.hidden = true; return; }
  btn.hidden = false;
  btn.classList.remove("hidden");
  const paint = () => {
    const on = !!fsEl();
    btn.textContent = on ? "🗗 Exit fullscreen" : "⛶ Fullscreen";
    btn.setAttribute("aria-label", on ? "Exit fullscreen" : "Fullscreen");
    btn.title = on ? "Exit fullscreen" : "Fullscreen";
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("on", on);
  };
  btn.addEventListener("click", () => {
    try {
      if (fsEl()) { const ex = document.exitFullscreen || document.webkitExitFullscreen; if (ex) Promise.resolve(ex.call(document)).catch(() => {}); }
      else { const rq = el.requestFullscreen || el.webkitRequestFullscreen; if (rq) Promise.resolve(rq.call(el)).catch(() => {});
      }
    } catch { /* ignore */ }
  });
  document.addEventListener("fullscreenchange", paint);
  document.addEventListener("webkitfullscreenchange", paint);
  paint();
})();


// ---- laps1: played cards glide from the player's seat to the pile (1–1.5 s), TV has no sound (JS47) ----
let tvSeenSeq = 0;
let tvPileShown = null, tvTurnShown = null, tvHold = false, tvHoldTimer = null;
function tvBeginHold(g) {
  const evs = (g.events || []).filter((e) => e.n > tvSeenSeq);
  if (!tvSeenSeq || !evs.length || !tvPileShown) return;
  const plays = evs.filter((e) => e.type === "play" && (e.cards || []).length);
  if (!plays.length) return;
  let ms = 1250; try { const c = JSON.parse(localStorage.getItem("ubj.laps.v1") || "{}"); if (c.glideMs) ms = Math.max(1000, Math.min(1500, c.glideMs)); } catch {}
  const total = ms + (plays[plays.length - 1].cards.length - 1) * 220;
  tvHold = true;
  clearTimeout(tvHoldTimer);
  tvHoldTimer = setTimeout(() => { tvHold = false; render(); }, total);
}
function tvFlights(g) {
  if (!g) { tvSeenSeq = 0; return; }
  const evs = (g.events || []).filter((e) => e.n > tvSeenSeq);
  if (!tvSeenSeq && evs.length) { tvSeenSeq = g.seq; return; }
  for (const e of evs) {
    tvSeenSeq = Math.max(tvSeenSeq, e.n);
    if (e.type === "play") (e.cards || []).forEach((id, k) => setTimeout(() => tvFly(id, e.idx), k * 220));
  }
}
function tvFly(id, fromIdx) {
  const pile = $("tvPile"); if (!pile) return;
  const seat = document.querySelector('#tvSeats .seat[data-seat="' + fromIdx + '"]');
  const pr = pile.getBoundingClientRect();
  const sr = seat ? seat.getBoundingClientRect() : pr;
  const fly = document.createElement("div");
  const suit = id.slice(-1), rank = id.slice(0, -1);
  fly.className = "tvCard tvFly" + (suit === "H" || suit === "D" ? " red" : "");
  fly.innerHTML = '<span class="pip">' + rank + (SUIT_SYMBOLS[suit] || "") + "</span><span>" + (SUIT_SYMBOLS[suit] || "") + "</span>";
  fly.style.width = pr.width + "px"; fly.style.height = pr.height + "px";
  fly.style.left = pr.left + "px"; fly.style.top = pr.top + "px";
  let sx = sr.left + sr.width / 2, sy = sr.top + sr.height / 2;
  sx = Math.max(pr.width / 2 + 4, Math.min(innerWidth - pr.width / 2 - 4, sx));
  sy = Math.max(pr.height / 2 + 4, Math.min(innerHeight - pr.height / 2 - 4, sy));
  fly.style.setProperty("--fx", (sx - pr.left - pr.width / 2).toFixed(1) + "px");
  fly.style.setProperty("--fy", (sy - pr.top - pr.height / 2).toFixed(1) + "px");
  let ms = 1250; try { const c = JSON.parse(localStorage.getItem("ubj.laps.v1") || "{}"); if (c.glideMs) ms = Math.max(1000, Math.min(1500, c.glideMs)); if (c.aura === false) document.body.classList.add("auraOff"); } catch {}
  fly.style.animationDuration = ms + "ms";
  fly.setAttribute("aria-hidden", "true");
  document.body.appendChild(fly);
  setTimeout(() => fly.remove(), ms + 80);
}

// ---- lap pills on TV (ghosted text instead of voice laps, JS47) ----
let tvLapSeen = 0;
function tvLapPills(g) {
  if (!g) { tvLapSeen = 0; return; }
  const evs = (g.events || []).filter((e) => e.n > tvLapSeen);
  if (!tvLapSeen && evs.length) { tvLapSeen = g.seq; return; }
  for (const e of evs) { tvLapSeen = Math.max(tvLapSeen, e.n); if (window.BjLaps && window.BjLaps.tvEvent) window.BjLaps.tvEvent(e); }
}
