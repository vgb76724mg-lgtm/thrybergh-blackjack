// Thrybergh Blackjack — TV spectator table (JS47). Never shows private hands.
import { SUIT_SYMBOLS } from "/shared/engine.js?v=c8ace1";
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
    }
  };
  ws.onclose = () => setTimeout(connect, 1200);
}

function paintPile() {
  const el = $("tvPile");
  if (!game || !game.top) { el.textContent = ""; el.className = "tvCard"; return; }
  const suit = game.top.rank === "A" && game.activeSuit ? game.activeSuit : game.top.suit;
  const red = suit === "H" || suit === "D";
  const sym = SUIT_SYMBOLS[suit] || "";
  const rank = game.top.rank;
  el.className = "tvCard" + (red ? " red" : "");
  el.innerHTML = '<span class="pip">' + rank + sym + "</span><span>" + sym + "</span>";
}

function render() {
  if (!lobby) return;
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
  const turn = game ? game.turn : -1;
  $("tvSeats").innerHTML = seats.map((p, i) => {
    const count = p.count != null ? p.count : 0;
    const backs = Array.from({ length: Math.min(count, 5) }, () => '<span class="bk"></span>').join("");
    const vuln = game && (game.vulnerables || []).some((v) => v.idx === i);
    const lc = p.lastCard || p.count === 1 ? '<div class="lc">' + (vuln ? "NO CALL!" : "LAST CARD!") + "</div>" : "";
    const active = game && game.phase !== "over" && turn === i;
    return '<div class="seat' + (active ? " turn" : "") + '" data-seat="' + i + '"><div class="av">' + (p.avatar || "") + '</div><div class="nm">' + esc(p.name) + (p.isBot ? " 🤖" : "") + '</div><div class="backs">' + backs + '<span class="cnt">' + (game ? count : "") + "</span></div>" + (game ? lc : "") + "</div>";
  }).join("");

  paintPile();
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
