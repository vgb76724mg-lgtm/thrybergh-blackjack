// Thrybergh Blackjack — TV spectator table (JS47). Never shows private hands.
import { SUIT_SYMBOLS } from "/shared/engine.js";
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
  $("tvDraw").textContent = game ? game.drawCount + " left" : "";
  const pend = game && game.pending;
  const stack = $("tvStack");
  if (pend && pend.count > 0) { stack.textContent = "+" + pend.count; stack.classList.remove("hidden"); }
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
