// UK Black Jack — phone client (Arcades on Acid, JS47).
import {
  SUITS, SUIT_NAMES, SUIT_SYMBOLS, RANKS, isReservedName, cleanName,
} from "/shared/engine.js?v=pile2";

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const DEMO = qs.get("demo");

// ---------------- settings ----------------
const PREF_KEY = "ubj.prefs.v1";
const prefs = Object.assign({ sound: true, vol: 80, voice: true, mic: false, haptic: true, flick: 50, peek: 86, hints: true }, safeJSON(localStorage.getItem(PREF_KEY), {}));
if (prefs.hints == null) prefs.hints = true;
function safeJSON(s, d) { try { const v = JSON.parse(s); return v == null ? d : v; } catch { return d; } }
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} }
let ownerPin = null;

// ---------------- haptics (iOS 17.4+ hidden checkbox switch + Android vibrate), silent at or below 50% volume ----------------
let hapLast = 0;
function knock() {
  // Gavin (26 Dec 2026): silent at or below 50% volume (was < 50, so it still knocked at exactly 50%).
  if (!prefs.haptic || !prefs.sound || !(prefs.vol > 50)) return;
  const n = performance.now(); if (n - hapLast < 50) return; hapLast = n;
  let v = false;
  try { if (navigator.vibrate) v = !!navigator.vibrate(35); } catch {}
  if (!v) { try { $("hapLbl").click(); } catch {} }
}

// ---------------- sound (original Web Audio synth) ----------------
let AC = null;
function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch {} } if (AC && AC.state === "suspended") AC.resume().catch(() => {}); return AC; }
function vol() { return prefs.sound ? prefs.vol / 100 : 0; }
function noiseBurst(dur, freq, gain, type = "bandpass") {
  const c = ac(); if (!c || !vol()) return;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = c.createGain(); g.gain.value = gain * vol();
  src.connect(f).connect(g).connect(c.destination); src.start();
}
function tone(freq, dur, type = "sine", gain = 0.2, slide = 0) {
  const c = ac(); if (!c || !vol()) return;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), c.currentTime + dur);
  g.gain.setValueAtTime(gain * vol(), c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur + 0.02);
}
const SFX = {
  tick: () => tone(880, 0.05, "triangle", 0.12),
  slap: () => { noiseBurst(0.09, 1800, 0.9); tone(140, 0.08, "sine", 0.25, -60); },
  shuffle: () => { for (let i = 0; i < 6; i++) setTimeout(() => noiseBurst(0.05, 2500, 0.5), i * 55); },
  draw: () => noiseBurst(0.12, 1200, 0.6),
  siren: () => { tone(600, 0.35, "sawtooth", 0.12, 400); setTimeout(() => tone(1000, 0.35, "sawtooth", 0.12, -400), 350); },
  win: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.25, "triangle", 0.2), i * 120)); },
  skip: () => { tone(400, 0.12, "square", 0.12); setTimeout(() => tone(300, 0.18, "square", 0.12), 130); },
};


// ---- Shared bells / horns / whistles / crowd snippets (Gavin-approved pack, 26 Dec 2026, JS47) ----
// Gentle background level, follows this game's Sound + Volume settings, one at a time with cooldowns.
const AOA = (() => { const a = window.AoaSfx; if (a) a.configure({ level: () => vol() }); return a || null; })();
let aoaPenaltyFlip = 0;
function aoaPlay(name, opts) { try { AOA && AOA.play(name, opts); } catch {} }
// Interval-only music (Gavin, 27 Dec 2026): background tunes play only in the lobby / table setup and between hands
// (hand over, before the next deal). Silent during active play. Voices, cards, bells, horns, whistles and SFX untouched.
let aoaBedOn = false;
function aoaMusicInterval() {
  if (!lobby) return true; // entry / table setup screen
  if (lobby.phase === "lobby" || lobby.phase === "over") return true;
  if (game && game.phase === "over") return true; // between hands
  return false; // dealt hand in play (play / suit)
}
function aoaSyncBed() {
  if (!AOA) return;
  try {
    const want = aoaMusicInterval();
    if (want && !aoaBedOn) { aoaBedOn = true; AOA.bedStart({ gain: 0.17 }); } // favourite original Perp Boy tunes, gentle rotating loop
    else if (!want && aoaBedOn) { aoaBedOn = false; AOA.bedStop(); } // fades out cleanly (~0.6 s)
  } catch {}
}
// Whistles swapped for a soft knock (Gavin, 27 Dec 2026): slide-down whistle no longer used.
function aoaPenalty() { try { if (window.BjLaps) window.BjLaps.softKnock(1); } catch {} }

// ---------------- spoken table calls ----------------
let lastSpeak = 0;
function speak(text) {
  if (!prefs.voice || !prefs.sound || !("speechSynthesis" in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB"; u.rate = 1.02; u.pitch = 1; u.volume = Math.max(0.1, vol());
    const vs = speechSynthesis.getVoices(); const gb = vs.find((v) => /en-GB/i.test(v.lang)); if (gb) u.voice = gb;
    speechSynthesis.speak(u); lastSpeak = Date.now();
  } catch {}
}

// ---------------- state ----------------
let ws = null, lobby = null, game = null, myId = null, roomCode = null;
let selected = []; // ids in tap order
let handOrder = []; // ids in the player's own arrangement
let sortMode = safeJSON(localStorage.getItem("ubj.sort.v1"), "suit");
let seenSeq = 0, lastTop = null, lastSuit = null;
// pilefix: while a played card glides, keep the previous pile card and the previous turn glow/text until it lands (visual only).
let pileShown = null, turnShown = null, statusShown = null, landHold = null, landTimer = null;
let pendingJoin = null;
let rejoinFallback = null; // { roomParam } used if saved seat cannot be restored
let leftOnPurpose = false;
let stakeRaiseSeen = null;

function myName() {
  const p = safeJSON(localStorage.getItem("aoa_wallet_profile_v1"), {}) || {};
  let n = cleanName(p.playerName || localStorage.getItem("npq.name") || "");
  try { n = cleanName(JSON.parse(localStorage.getItem("npq.name")) || n); } catch {}
  return n;
}
function isOwner() {
  const p = safeJSON(localStorage.getItem("aoa_wallet_profile_v1"), {}) || {};
  return !!ownerPin || p.owner === true || safeJSON(localStorage.getItem("aoa_owner_phone_v1"), false) === true;
}

const SEAT_SS = "ubj.seat";
const SEAT_LS = "ubj.seat.v1";
function saveSeat(seat) {
  const txt = JSON.stringify(seat);
  try { sessionStorage.setItem(SEAT_SS, txt); } catch {}
  try { localStorage.setItem(SEAT_LS, txt); } catch {}
  try { if (seat && seat.code) localStorage.setItem("ubj.seat." + seat.code, txt); } catch {}
}
function clearSeat() {
  const saved = loadSeatAny();
  try { sessionStorage.removeItem(SEAT_SS); } catch {}
  try { localStorage.removeItem(SEAT_LS); } catch {}
  if (saved && saved.code) try { localStorage.removeItem("ubj.seat." + saved.code); } catch {}
}
function loadSeatAny() {
  const a = safeJSON(sessionStorage.getItem(SEAT_SS), null);
  if (a && a.code && a.token) return a;
  const b = safeJSON(localStorage.getItem(SEAT_LS), null);
  if (b && b.code && b.token) return b;
  return null;
}
function loadSeatFor(roomParam) {
  const want = (roomParam || "").toUpperCase();
  const list = [];
  try { list.push(safeJSON(sessionStorage.getItem(SEAT_SS), null)); } catch {}
  try { list.push(safeJSON(localStorage.getItem(SEAT_LS), null)); } catch {}
  if (want) try { list.push(safeJSON(localStorage.getItem("ubj.seat." + want), null)); } catch {}
  const ok = list.filter((x) => x && x.code && x.token);
  if (want) return ok.find((x) => String(x.code).toUpperCase() === want) || null;
  return ok[0] || null;
}

function connect(then) {
  if (ws && ws.readyState === 1) return then && then();
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  ws.onopen = () => {
    if (then) { then(); return; }
    if (leftOnPurpose) return;
    const saved = loadSeatAny();
    if (saved) send({ type: "rejoin", code: saved.code, token: saved.token, playerId: saved.playerId || saved.id, name: saved.name || myName() });
  };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = () => { setTimeout(() => connect(), 1200); };
}
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

function onMsg(m) {
  if (m.type === "joined") {
    roomCode = m.code; myId = m.id; leftOnPurpose = false;
    saveSeat({ code: m.code, token: m.token, playerId: m.id, id: m.id, name: m.name || myName() || "Player" });
    $("lobbyErr").textContent = "";
    rejoinFallback = null;
    return;
  }
  if (m.type === "rejoinFailed") {
    clearSeat();
    const fb = rejoinFallback; rejoinFallback = null;
    if (fb && fb.roomParam) {
      send(joinMsg("join", { code: fb.roomParam }));
    }
    return;
  }
  if (m.type === "joinClosed") {
    $("lobbyErr").textContent = "";
    if (m.code) $("codeIn").value = m.code;
    lobby = null; game = null; roomCode = null;
    render();
    return;
  }
  if (m.type === "left") return;
  if (m.type === "error") { toast(m.message); $("lobbyErr").textContent = m.message; return; }
  if (m.type === "ownerOk") { ownerPin = ownerPin || "4444"; fillOwner(m.settings); $("ownNote").textContent = "Saved ✓"; return; }
  if (m.type === "state") {
    lobby = m.lobby;
    game = m.game || null;
    settleWallet();
    noteStakeRaise(lobby && lobby.stakeRaise);
    render();
  }
}

function noteStakeRaise(n) {
  n = Number(n) || 0;
  if (stakeRaiseSeen == null) { stakeRaiseSeen = n; return; }
  if (n > stakeRaiseSeen) {
    stakeRaiseSeen = n;
    raiseFlash();
    if (window.BjLaps) window.BjLaps.softKnock(1); // was the slide-up whistle
  } else stakeRaiseSeen = n;
}
function raiseFlash() {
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
  clearTimeout(raiseFlash.t);
  raiseFlash.t = setTimeout(() => el.classList.add("hidden"), 1600);
}
function toast(t) { const el = $("toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("hidden"), 2400); }


// ---------------- Acid Wallet (same key as aoaWelcome.js: aoa_wallet_mock_v1) ----------------
const WALLET_KEY = "aoa_wallet_mock_v1";
const WALLET_COOKIE = "aoa_wallet_sync";
const PAID_KEY = "ubj.paidRounds.v1";
const CREDIT_KEY = "ubj.creditedRounds.v1";
function readWallet() {
  const w = Object.assign({}, safeJSON(localStorage.getItem(WALLET_KEY), {}) || {});
  if (typeof w.chips !== "number" || !isFinite(w.chips)) w.chips = 5000;
  return w;
}
function writeWallet(w) {
  try { localStorage.setItem(WALLET_KEY, JSON.stringify(w)); } catch {}
  try {
    const c = JSON.parse(JSON.stringify(w)); delete c.hist;
    document.cookie = WALLET_COOKIE + "=" + encodeURIComponent(JSON.stringify(c)) + "; path=/; max-age=31536000; SameSite=Lax";
  } catch {}
}
function walletChips() { return Math.max(0, Math.round(Number(readWallet().chips) || 0)); }
function addWallet(delta) {
  const w = readWallet();
  w.chips = Math.max(0, Math.round((Number(w.chips) || 0) + Number(delta || 0)));
  writeWallet(w);
  return w.chips;
}
function ledgerHas(key, id) {
  const L = safeJSON(localStorage.getItem(key), {}) || {};
  return !!L[id];
}
function ledgerMark(key, id) {
  const L = safeJSON(localStorage.getItem(key), {}) || {};
  L[id] = Date.now();
  const ids = Object.keys(L);
  if (ids.length > 40) ids.sort((a, b) => L[a] - L[b]).slice(0, ids.length - 40).forEach((k) => delete L[k]);
  try { localStorage.setItem(key, JSON.stringify(L)); } catch {}
}
function fmtChips(n) { return Math.round(Number(n) || 0).toLocaleString("en-GB"); }
function settleWallet() {
  if (!game || !lobby) return;
  const rid = game.roundId || lobby.roundId;
  if (!rid) return;
  const stake = Math.round(Number(game.entryStake || lobby.roundStake || lobby.entryStake || 500));
  try { if (window.__aoaSharedWallet) window.__aoaSharedWallet.tick(); } catch {}
  let ownerActive = false;
  try { const aw = safeJSON(localStorage.getItem("aoa_acid_wallet_v1"), null); ownerActive = !!(aw && aw.ownerRecognised && !aw.guestPreview); } catch {}
  if (ownerActive && window.__aoaSharedWallet && (!window.__aoaSharedWallet.ownerPlaying() || !window.__aoaSharedWallet.ready())) {
    clearTimeout(settleWallet.retry);
    settleWallet.retry = setTimeout(() => { settleWallet(); try { render(); } catch {} }, 300);
    return;
  }
  if ((game.phase === "play" || game.phase === "suit" || game.phase === "over") && !ledgerHas(PAID_KEY, rid)) {
    if (walletChips() < stake && !ownerActive) {
      if (walletChips() <= 0) addWallet(5000 - walletChips());
      else { addWallet(5000); }
    }
    addWallet(-stake);
    ledgerMark(PAID_KEY, rid);
  }
  if (game.phase === "over" && game.winner === game.you && !ledgerHas(CREDIT_KEY, rid)) {
    const pot = Math.round(Number(game.pot || lobby.pot || 0));
    if (pot > 0) addWallet(pot);
    ledgerMark(CREDIT_KEY, rid);
  }
  try { if (window.__aoaSharedWallet) window.__aoaSharedWallet.tick(); } catch {}
  if ($("walletTag")) $("walletTag").textContent = "🪙 " + fmtChips(walletChips());
}
function paintPot() {
  if (!$("potTag")) return;
  const pot = game && (game.pot != null) ? game.pot : (lobby && lobby.pot) || 0;
  $("potTag").textContent = "POT " + fmtChips(pot);
}

// ---------------- lobby actions ----------------
function joinMsg(type, extra = {}) {
  const name = myName() || "Player";
  const os = safeJSON(localStorage.getItem("ubj.ownerSettings.v1"), null);
  return Object.assign({ type, name, owner: isOwner() }, os && isOwner() ? { ownerSettings: os } : {}, extra);
}
function startQuick() { ac(); connect(() => send(joinMsg("quick", DEMO ? { demo: DEMO } : {}))); }
$("quickBtn").onclick = () => { knock(); startQuick(); };
$("createBtn").onclick = () => { knock(); connect(() => send(joinMsg("create"))); };
$("joinBtn").onclick = () => {
  knock();
  const code = $("codeIn").value.toUpperCase().trim();
  if (code.length !== 4) { $("lobbyErr").textContent = "Pop the 4-letter room code in"; return; }
  connect(() => send(joinMsg("join", { code })));
};
$("codeIn").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); });
$("botPlus").onclick = () => { knock(); send({ type: "addBot" }); };
$("botMinus").onclick = () => { knock(); send({ type: "removeBot" }); };
$("startBtn").onclick = () => { knock(); if (!(window.BjLaps && window.BjLaps.cfg.deal)) SFX.shuffle(); send({ type: "start" }); };
$("againBtn").onclick = () => { knock(); if (!(window.BjLaps && window.BjLaps.cfg.deal)) SFX.shuffle(); selected = []; send({ type: "start" }); };
function leave() {
  leftOnPurpose = true;
  send({ type: "leave" });
  clearSeat();
  lobby = null; game = null; roomCode = null;
  closeSettings();
  render();
}
if ($("leaveGameBtn")) $("leaveGameBtn").onclick = () => { knock(); leave(); };
$("leaveLobbyBtn").onclick = leave;
$("lobbyBtn").onclick = leave;

// ---------------- cards ----------------
function cardHTML(c) {
  const red = c.suit === "H" || c.suit === "D";
  const sym = SUIT_SYMBOLS[c.suit];
  return '<span class="r">' + c.rank + '</span><span class="s">' + sym + '</span><span class="big">' + sym + '</span><span class="r2">' + c.rank + "</span>";
}
function paintCard(el, c) {
  el.innerHTML = cardHTML(c);
  el.classList.toggle("red", c.suit === "H" || c.suit === "D");
  el.dataset.card = c.id;
}

const me = () => (game ? game.players[game.you] : null);
function myHand() { const p = me(); return p && p.hand ? p.hand : []; }

// keep the player's own arrangement; new draws are appended on the right
function syncOrder() {
  const ids = myHand().map((c) => c.id);
  const set = new Set(ids);
  handOrder = handOrder.filter((id) => set.has(id));
  const fresh = !handOrder.length;
  const before = handOrder.length;
  const added = [];
  for (const id of ids) if (!handOrder.includes(id)) added.push(id);
  // My order: newly picked-up cards land on the left (bottom-left) so they can be arranged straight away
  if (sortMode === "custom" && !fresh) handOrder = added.concat(handOrder);
  else for (const id of added) handOrder.push(id);
  if (sortMode !== "custom" && (fresh || handOrder.length !== before)) sortHand(sortMode);
  selected = selected.filter((id) => set.has(id));
}
const SUIT_IDX = { S: 0, H: 1, D: 2, C: 3 };
const RANK_IDX = Object.fromEntries(RANKS.map((r, i) => [r, i]));
function sortHand(mode) {
  const byId = Object.fromEntries(myHand().map((c) => [c.id, c]));
  handOrder.sort((a, b) => {
    const x = byId[a], y = byId[b];
    if (!x || !y) return 0;
    if (mode === "suit") return SUIT_IDX[x.suit] - SUIT_IDX[y.suit] || RANK_IDX[x.rank] - RANK_IDX[y.rank];
    return RANK_IDX[x.rank] - RANK_IDX[y.rank] || SUIT_IDX[x.suit] - SUIT_IDX[y.suit];
  });
}
// v22: big-hand Sort pill (Gavin, 26 Dec 2026) — only shows on 12+ cards, plain "Sort" label
const SORT_SHOW_AT = 12;
function updateSortBtn() {
  const b = $("sortBtn");
  const big = handOrder.length >= SORT_SHOW_AT;
  b.textContent = "Sort";
  b.dataset.mode = sortMode;
  b.classList.toggle("hidden", !big);
  b.setAttribute("aria-label", sortMode === "suit" ? "Sort hand by rank" : "Sort hand by suit");
  if (big) maybeSortHint();
}
let sortHintShown = false;
// first time the Sort pill appears on this phone: a quiet ~2s glisten pulse on the pill itself, no text
function maybeSortHint() {
  if (sortHintShown) return;
  try { if (localStorage.getItem("ubj.sortHint.v1") === "1") { sortHintShown = true; return; } localStorage.setItem("ubj.sortHint.v1", "1"); } catch {}
  sortHintShown = true;
  const b = $("sortBtn");
  b.classList.add("sortNudge");
  setTimeout(() => b.classList.remove("sortNudge"), 2200);
}
$("sortBtn").onclick = () => {
  knock(); SFX.tick();
  // already tidy by suit -> switch to rank; otherwise (rank or own order) -> tidy by suit
  sortMode = sortMode === "suit" ? "rank" : "suit";
  leftPack = false;
  try { localStorage.setItem("ubj.sort.v1", JSON.stringify(sortMode)); } catch {}
  sortHand(sortMode); updateSortBtn(); layoutHand();
};


// ---- v21: pickup-stack floating nudge + defence-card glistening sheen (Gavin, 26 Dec 2026) ----
const DEFENCE_SHEEN_MS = 2500;
const PENALTY_NUDGE_MS = 2000;
let defenceSheenTimer = null;
let defenceSheenKey = "";
let defenceSheenOn = false;
let penaltyNudgeTimer = null;
function penaltyLive() {
  return !!(game && game.phase === "play" && game.canPlay && game.pending && game.pending.count > 0 && game.pending.type !== "skip");
}
// ---- counter-8: facing a pending miss-a-turn from an 8 (Gavin, 27 Dec 2026) ----
function skipLive() {
  return !!(game && game.phase === "play" && game.canPlay && game.pending && game.pending.type === "skip" && game.pending.count > 0);
}
function hasCounterEight() { return !!(game && (game.playable || []).length > 0); }
function skipNudgeCopy() {
  const n = game.pending.count;
  const many = n > 1 ? " (" + n + " misses stacked)" : "";
  return (hasCounterEight() ? "Play an 8 to pass the miss on, or tap MISS TURN" : "Miss a turn — tap MISS TURN") + many;
}
let missGlistenTimer = null;
function glistenMissTurn() {
  for (const el of [$("missBtn")]) { // counter-8: only the MISS TURN button glistens, never the DRAW deck
    if (!el) continue;
    el.classList.remove("missGlisten");
    void el.offsetWidth;
    el.classList.add("missGlisten");
  }
  if (missGlistenTimer) clearTimeout(missGlistenTimer);
  missGlistenTimer = setTimeout(() => { missGlistenTimer = null; for (const el of [$("missBtn"), $("drawPile")]) if (el) el.classList.remove("missGlisten"); }, 2600);
}
function penaltyNudgeCopy() {
  const n = game.pending.count;
  if (game.pending.type === "black") return "Block with a Red Jack, stack a Black Jack, or Pick Up +" + n + "!";
  if (game.pending.type === "skip") return skipNudgeCopy();
  return "Stack a 2 or Pick Up +" + n + "!";
}
function hidePenaltyNudge() {
  if (penaltyNudgeTimer) { clearTimeout(penaltyNudgeTimer); penaltyNudgeTimer = null; }
  const el = $("penaltyNudge");
  if (el) { el.classList.add("hidden"); el.classList.remove("pop"); }
}
function showPenaltyNudge() {
  if (!penaltyLive() && !skipLive()) return;
  let el = $("penaltyNudge");
  if (!el) {
    el = document.createElement("div");
    el.id = "penaltyNudge";
    el.className = "penaltyNudge hidden";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.dataset.testid = "penalty-nudge";
    document.body.appendChild(el);
  }
  el.textContent = penaltyNudgeCopy();
  // sit just above the PLAY bar, clear of the raised cards' corner pips where possible
  const bar = $("status") || $("controls");
  if (bar) {
    const r = bar.getBoundingClientRect();
    el.style.bottom = Math.round(Math.max(8, window.innerHeight - r.top + 8)) + "px";
  }
  el.classList.remove("hidden");
  el.classList.remove("pop");
  void el.offsetWidth;
  el.classList.add("pop");
  if (penaltyNudgeTimer) clearTimeout(penaltyNudgeTimer);
  penaltyNudgeTimer = setTimeout(() => { penaltyNudgeTimer = null; hidePenaltyNudge(); }, PENALTY_NUDGE_MS);
}
function maybePenaltyNudge(ids) {
  if (!game || game.phase !== "play" || !game.canPlay) return;
  const list = (ids || []).filter(Boolean);
  if (!list.length) return;
  const ok = new Set(game.playable || []);
  if (list.some((id) => !ok.has(id))) {
    triggerActionGlisten();
    // Glisten first on tap 1; show the ghosted text nudge if they keep pressing (tap 2+)
    if ((penaltyLive() || skipLive()) && illegalTries >= 1) showPenaltyNudge();
  }
}
function removeDefenceSheen() {
  document.querySelectorAll("#hand .card > .defenceSheen").forEach((el) => el.remove());
}
let actionGlistenTimer = null;
function triggerActionGlisten() {
  if (!game || game.phase !== "play" || !game.canPlay) return;
  const ids = new Set(game.playable || []);
  if (skipLive() && ids.size === 0) { glistenMissTurn(); return; }
  if (ids.size > 0) {
    defenceSheenOn = true;
    paintDefenceSheen(true);
    if (actionGlistenTimer) clearTimeout(actionGlistenTimer);
    actionGlistenTimer = setTimeout(() => {
      actionGlistenTimer = null;
      if (!penaltyLive() && !skipLive()) { defenceSheenOn = false; removeDefenceSheen(); }
    }, 2600);
  } else {
    const deck = $("drawPile");
    if (deck) {
      deck.classList.remove("pickNudgeStrong");
      void deck.offsetWidth;
      deck.classList.add("pickNudgeStrong");
    }
  }
}
function paintDefenceSheen(forceAnyTurn) {
  if (!defenceSheenOn || (!forceAnyTurn && !penaltyLive() && !skipLive())) { removeDefenceSheen(); return; }
  const ids = new Set(game.playable || []);
  document.querySelectorAll("#hand .card").forEach((el) => {
    const on = ids.has(el.dataset.id);
    const s = el.querySelector(":scope > .defenceSheen");
    if (on && !s) {
      const span = document.createElement("span");
      span.className = "defenceSheen";
      span.setAttribute("aria-hidden", "true");
      el.appendChild(span);
    } else if (!on && s) s.remove();
  });
}
function syncDefenceSheen() {
  const g = game;
  const live = (penaltyLive() || skipLive()) && (g.playable || []).length > 0;
  if (!live) {
    if (defenceSheenTimer) { clearTimeout(defenceSheenTimer); defenceSheenTimer = null; }
    defenceSheenKey = "";
    defenceSheenOn = false;
    removeDefenceSheen();
    if (!penaltyLive() && !skipLive()) hidePenaltyNudge();
    if (!skipLive()) { for (const el of [$("missBtn"), $("drawPile")]) if (el) el.classList.remove("missGlisten"); }
    return;
  }
  const key = [g.turn, g.you, g.pending.type, g.pending.count].join("|");
  if (key !== defenceSheenKey) {
    defenceSheenKey = key;
    if (defenceSheenTimer) clearTimeout(defenceSheenTimer);
    defenceSheenOn = false;
    removeDefenceSheen();
    defenceSheenTimer = setTimeout(() => {
      defenceSheenTimer = null;
      if (!penaltyLive() || !(game.playable || []).length) return;
      defenceSheenOn = true;
      paintDefenceSheen();
    }, DEFENCE_SHEEN_MS);
  } else if (defenceSheenOn) {
    paintDefenceSheen();
  }
}

// ---------------- selection ----------------
function cardById(id) { return myHand().find((c) => c.id === id); }
// Ace face-scroller: chosen suit per selected Ace (starts on the Ace's own suit)
let aceSuit = {};
function aceSelected() {
  if (selected.length !== 1) return null;
  const c = cardById(selected[0]);
  return c && c.rank === "A" ? c : null;
}
function chosenAceSuit() { const a = aceSelected(); if (!a) return null; return aceSuit[a.id] || a.suit; }
function rollAce(dir) {
  const a = aceSelected(); if (!a) return;
  const cur = SUITS.indexOf(chosenAceSuit());
  aceSuit[a.id] = SUITS[(cur + dir + SUITS.length) % SUITS.length];
  knock(); SFX.tick();
  layoutHand();
  const t = handEl.querySelector('.card[data-id="' + a.id + '"] .ts');
  if (t) { t.classList.remove("roll"); void t.offsetWidth; t.classList.add("roll"); }
  updateControls();
}

// ---- v8 idle / illegal-play nudge on the DRAW deck (JS47) ----
const NUDGE_MS = 4500;
const POSS_MS = 8500;
let nudgeTimer = null;
let possTimer = null;
let nudgeKey = "";
let illegalTries = 0;
let hintStage = 0; // 0 none, 1 deck nudge, 2 playable possibilities
function hintsOn() { return prefs.hints !== false; }
function nudgeCopy(g) {
  if (g && g.pending && g.pending.type === "skip" && g.pending.count > 0) return skipNudgeCopy();
  const n = (g && g.pending && g.pending.count) || 1;
  return n === 1 ? "Pick up 1 card" : "Pick up " + n + " cards!";
}
function hideNudgeVisual() {
  const deck = $("drawPile");
  if (deck) deck.classList.remove("pickNudge");
  const el = $("deckNudge");
  if (el) { el.textContent = ""; el.classList.add("hidden"); }
}
function clearNudgeTimer() {
  if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = null; }
  if (possTimer) { clearTimeout(possTimer); possTimer = null; }
}
function clearPossibilities() {
  document.querySelectorAll("#hand .card.possHint").forEach((el) => el.classList.remove("possHint"));
  const deck = $("drawPile");
  if (deck) deck.classList.remove("pickNudgeStrong");
}
function applyPossibilities() {
  if (!hintsOn() || hintStage < 2 || !game || !game.canPlay || game.phase !== "play") { clearPossibilities(); return; }
  const ids = new Set(game.playable || []);
  const deck = $("drawPile");
  if (!ids.size) {
    document.querySelectorAll("#hand .card.possHint").forEach((el) => el.classList.remove("possHint"));
    if (deck && !skipLive()) deck.classList.add("pickNudgeStrong");
    return;
  }
  if (deck) deck.classList.remove("pickNudgeStrong");
  document.querySelectorAll("#hand .card").forEach((el) => {
    el.classList.toggle("possHint", ids.has(el.dataset.id));
  });
}
function resetAssist() {
  illegalTries = 0;
  hintStage = 0;
  clearPossibilities();
}
function stopNudge() {
  clearNudgeTimer();
  nudgeKey = "";
  hideNudgeVisual();
  resetAssist();
}
function showNudgeNow() {
  if (!game || !game.canPlay || game.phase !== "play") return;
  const deck = $("drawPile");
  if (skipLive()) { hideNudgeVisual(); return; } // counter-8: no pill/glow on the DRAW deck; the status line + MISS TURN button say it
  const el = $("deckNudge");
  // removed (Gavin, 27 Dec 2026): the dark "Pick up N card(s)" pill under the deck and its idle deck ring.
  if (el) { el.textContent = ""; el.classList.add("hidden"); }
}
function armIdleNudge() {
  clearNudgeTimer();
  nudgeTimer = setTimeout(() => {
    nudgeTimer = null;
    showNudgeNow();
    hintStage = Math.max(hintStage, 1);
  }, NUDGE_MS);
  possTimer = setTimeout(() => {
    possTimer = null;
    if (!game || !game.canPlay || game.phase !== "play") return;
    showNudgeNow();
    hintStage = Math.max(hintStage, 1);
    if (hintsOn()) {
      hintStage = 2;
      applyPossibilities();
    }
  }, POSS_MS);
}
function syncNudge() {
  const g = game;
  const eligible = !!(g && g.phase === "play" && g.canPlay);
  if (!eligible) { stopNudge(); return; }
  const key = [g.turn, g.you, g.phase, g.pending && g.pending.type, g.pending && g.pending.count].join("|");
  if (key !== nudgeKey) {
    nudgeKey = key;
    hideNudgeVisual();
    resetAssist();
    armIdleNudge();
  } else if (hintStage >= 2) {
    applyPossibilities();
  }
}
function notePlayerActed() {
  if (!game || !game.canPlay || game.phase !== "play") { stopNudge(); return; }
  hideNudgeVisual();
  armIdleNudge();
}
function shakeCards(ids) {
  (ids || []).forEach((id) => {
    const el = document.querySelector('#hand .card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (!el) return;
    el.classList.remove("nopeShake");
    void el.offsetWidth;
    el.classList.add("nopeShake");
    clearTimeout(el._nopeT);
    el._nopeT = setTimeout(() => el.classList.remove("nopeShake"), 460);
  });
}
function nudgeIllegalPlay(cardId) {
  if (!game || !game.canPlay || game.phase !== "play") return;
  illegalTries += 1;
  triggerActionGlisten();
  // Step 1: glisten the valid options quietly; Step 2 (tap 2+): follow up with the ghosted text nudge
  if (illegalTries >= 2) {
    if (penaltyLive() || skipLive()) showPenaltyNudge();
    showNudgeNow();
  }
  clearNudgeTimer();
  hintStage = Math.max(hintStage, 1);
  // keep the later ~8.5s possibility assist alive if the stuck attempt persists
  if (hintStage < 2) {
    possTimer = setTimeout(() => {
      possTimer = null;
      if (!game || !game.canPlay || game.phase !== "play") return;
      showNudgeNow();
      if (hintsOn()) { hintStage = 2; applyPossibilities(); }
    }, POSS_MS - NUDGE_MS);
  }
  if (illegalTries >= 2 && hintsOn()) {
    hintStage = 2;
    applyPossibilities();
  }
  const ids = cardId ? [cardId] : selected.slice();
  shakeCards(ids.length ? ids : selected.slice());
}

function selectCard(id) {
  notePlayerActed();
  if (!selected.includes(id)) { selected = [id]; }
  const c = cardById(id);
  if (c && c.rank === "A" && !aceSuit[id]) aceSuit[id] = c.suit;
  knock(); SFX.tick(); layoutHand(); updateControls();
}
function centreTapped(id) {
  const i = handOrder.indexOf(id);
  if (i < 0 || wheelBounds(handOrder.length).locked) return;
  const rel = i - wheelPos;
  if (Math.abs(rel) >= 2) easeWheelTo(wheelPos + rel * 0.6);
}
function tapCard(id) {
  const c = cardById(id); if (!c) return;
  maybePenaltyNudge([id]);
  notePlayerActed();
  centreTapped(id);
  if (c.rank === "A" && !aceSuit[id]) aceSuit[id] = c.suit;
  const at = selected.indexOf(id);
  if (at >= 0) { selected.splice(at, 1); knock(); SFX.tick(); layoutHand(); updateControls(); return; }
  if (selected.length) {
    const first = cardById(selected[0]);
    if (first && first.rank === c.rank && selected.length < 4) { selected.push(id); knock(); SFX.tick(); layoutHand(); updateControls(); maybePinchHint(); return; }
  }
  selected = [id]; knock(); SFX.tick(); layoutHand(); updateControls();
  maybePinchHint();
  maybeDropLeftHint();
  flashDragCuesOnSelect();
}
function selectionLegal() {
  if (!game || !game.canPlay || !selected.length) return false;
  const first = selected[0];
  return game.playable.includes(first);
}
function playSelected() {
  if (!selectionLegal()) {
    if (game && game.canPlay && selected.length) nudgeIllegalPlay();
    return;
  }
  notePlayerActed();
  resetAssist();
  knock(); if (!(window.CardSfx && window.CardSfx.playCard())) SFX.slap();
  const msg = { type: "play", ids: selected.slice() };
  send(msg);
  selected = [];
  aceSuit = {};
}
$("playBtn").onclick = playSelected;
document.addEventListener("pointerup", (e) => {
  const btn = $("playBtn");
  if (!btn || !btn.disabled) return;
  const r = btn.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  if (game && game.canPlay && selected.length && !selectionLegal()) nudgeIllegalPlay();
}, true);
function doPickUp() {
  if (!game || !game.canPlay) return;
  notePlayerActed(); stopNudge(); knock();
  if (skipLive()) return; // facing an 8: the DRAW deck does nothing — only the MISS TURN button misses the go
  if (!(window.CardSfx && window.CardSfx.pickup(1))) SFX.draw(); selected = []; send({ type: "pickup" });
}
function doMissTurn() {
  if (!skipLive()) return;
  notePlayerActed(); stopNudge(); knock();
  SFX.skip(); selected = []; send({ type: "miss" }); // facing an 8: miss the go, no card drawn
}
if ($("missBtn")) $("missBtn").onclick = doMissTurn;
$("drawPile").onclick = doPickUp;
$("lastBtn").onclick = () => { notePlayerActed(); knock(); send({ type: "lastcard" }); SFX.tick(); };
$("catchBtn").onclick = () => { notePlayerActed(); knock(); send({ type: "catch" }); };
let ghostSuitLeaving = false;
document.querySelectorAll(".suitBtn, .suitStrip button, .ghostSuit button").forEach((b) => {
  b.onclick = () => {
    if (ghostSuitLeaving) return;
    knock(); SFX.slap();
    const pop = $("ghostSuit");
    if (pop && pop.contains(b)) {
      ghostSuitLeaving = true;
      b.classList.add("picked");
      pop.classList.add("leaving");
      setTimeout(() => { ghostSuitLeaving = false; pop.classList.add("hidden"); pop.classList.remove("leaving"); b.classList.remove("picked"); }, 260);
    }
    send({ type: "suit", suit: b.dataset.suit });
  };
});

// move buttons (fallback nudges)
function moveSelected(dir) {
  notePlayerActed();
  if (selected.length !== 1) return;
  const i = handOrder.indexOf(selected[0]); const j = i + dir;
  if (i < 0 || j < 0 || j >= handOrder.length) return;
  [handOrder[i], handOrder[j]] = [handOrder[j], handOrder[i]];
  sortMode = "custom"; updateSortBtn(); knock(); SFX.tick(); layoutHand();
}
$("moveL").onclick = () => moveSelected(-1);
$("moveR").onclick = () => moveSelected(1);

function dropSelectedLeft() {
  const ids = selected.filter((id) => handOrder.includes(id));
  if (!ids.length) return;
  const rest = handOrder.filter((id) => !ids.includes(id));
  handOrder = ids.concat(rest);
  sortMode = "custom";
  try { localStorage.setItem("ubj.sort.v1", JSON.stringify(sortMode)); } catch {}
  selected = [];
  aceSuit = {};
  if (org) { org = null; clearGap(); }
  if (bunch) { bunch = null; clearGap(); }
  updateSortBtn();
  const b = wheelBounds(handOrder.length);
  wheelPos = b.min;
  leftPack = true;
  knock(); SFX.tick();
  layoutHand(); updateControls();
  const hint = document.querySelector('[data-testid="drop-left-hint"]');
  if (hint) hint.remove();
}
if ($("dropLeftBtn")) $("dropLeftBtn").onclick = () => { notePlayerActed(); dropSelectedLeft(); };

function maybeDropLeftHint() {
  if (selected.length < 1) return;
  try { if (localStorage.getItem("ubj.dropLeftHint.v1") === "1") return; localStorage.setItem("ubj.dropLeftHint.v1", "1"); } catch {}
  const t = document.createElement("div");
  t.className = "orgHint pinchHint dropHint"; t.dataset.testid = "drop-left-hint";
  t.textContent = "Tip: tap \u2190 Drop left to park chosen cards on the bottom-left, or drag a card there";
  document.getElementById("table").appendChild(t);
  setTimeout(() => t.remove(), 2000);
}

// ---------------- hand layout: v13 curved thumb-wheel fan (JS47) ----------------
const handEl = $("hand");
let drag = null;
let scrollX = 0, maxScroll = 0, handStep = 58;
// wheelPos = float index of the card sitting at the 12-o'clock centre of the fan
let wheelPos = 0, wheelN = -1, wheelMoving = false, glideRAF = 0;
let wheelTickIdx = null, lastTickSound = 0;
const FAN_DEG = 6.5;          // tilt per card slot
const FAN_R = 520;           // gentle radius -> ~59px step near the centre, curving into the wings
const FAN_STEP = FAN_R * Math.sin(FAN_DEG * Math.PI / 180);
// v16: while cards are raised (and not being swiped/organised), the wheel only carries the unraised cards on the right
// Selecting a card lifts it in place. Docking it left shoved the rest of the hand off the right edge.
function splitActive() { return false; }
function wheelCount() {
  if (!splitActive()) return handOrder.length;
  return handOrder.filter((id) => !selected.includes(id)).length;
}
function wheelBounds(n) {
  n = wheelCount();
  // small hands (5 or fewer) sit gently centred and don't spin; bigger hands can bring either end to the centre
  // v22: gathered hands (and the left-packed hand after Drop left) stay put instead of spinning off the edge
  // Hands of 6+ can be swiped so either end comes to the centre. Locking them made a sideways swipe select a card instead.
  if (n <= 5) { const c = Math.max(0, (n - 1) / 2); return { min: c, max: c, locked: true }; }
  if (!fanOverflow) { const c = leftPack ? 0 : Math.max(0, (n - 1) / 2); return { min: c, max: c, locked: true }; }
  return { min: 0, max: n - 1, locked: false };
}
function syncWheel(n) {
  n = wheelCount();
  const b = wheelBounds(n);
  if (wheelN < 0) wheelPos = Math.max(0, (n - 1) / 2);
  else if (n !== wheelN && (n <= 5 || wheelN <= 5)) wheelPos = Math.max(0, (n - 1) / 2);
  wheelN = n;
  if (b.locked) wheelPos = b.min;
  else if (!wheelMoving) wheelPos = Math.max(b.min, Math.min(b.max, wheelPos));
  return b;
}
let fanFit = 1;
let fanOverflow = false; // wide hand spread out so it can be swiped through
let fanDegNow = FAN_DEG;     // v22: per-layout tilt step, tightened for bigger hands
let fanFlat = false;         // v22: bigger gathered hands keep every card fully visible (no wing fade)
let fanSeenN = -1;
let leftPack = false; // after Drop left, park index 0 on the bottom-left // horizontal squeeze so an 8-10 card fan keeps its end cards' corner pips on screen
function fanPlace(slot, wheel, W, cw, centreX, scale) {
  const rel = slot - wheel;
  const a = Math.abs(rel);
  const mainFan = centreX == null;
  const degStep = mainFan ? fanDegNow : FAN_DEG;
  const x = FAN_R * Math.sin(rel * degStep * Math.PI / 180) * (scale || 1) * (mainFan ? fanFit : 1);
  const deg = Math.max(-28, Math.min(28, rel * degStep));
  const arcY = Math.min(rel * rel * 4.2, 64); // wings dip along the curve, capped so far cards stay readable
  const fade = (mainFan && fanFlat) ? 1 : a > 7.2 ? 0 : a > 5.6 ? Math.max(0, 1 - (a - 5.6) / 1.6) : 1;
  const cx = centreX == null ? W / 2 : centreX;
  return { left: cx + x - cw / 2, deg, arcY, rel, fade };
}
function setFanVars(el, deg, arcY) {
  el.style.setProperty("--rot", deg.toFixed(2) + "deg");
  el.style.setProperty("--arcy", arcY.toFixed(1) + "px");
}
function wheelTickMaybe() {
  const idx = Math.round(wheelPos);
  if (wheelTickIdx == null) { wheelTickIdx = idx; return; }
  if (idx === wheelTickIdx) return;
  wheelTickIdx = idx;
  knock(); // subtle Taptic tick as each card clicks past centre (auto-mutes below 50% / muted)
  const now = performance.now();
  if (now - lastTickSound > 60) { lastTickSound = now; SFX.tick(); }
}
function stopGlide() { if (glideRAF) { cancelAnimationFrame(glideRAF); glideRAF = 0; } }
function endWheelMotion() {
  wheelMoving = false;
  handEl.querySelectorAll(".card.noanim").forEach((el) => el.classList.remove("noanim"));
}
function rubber(v, b) {
  if (v < b.min) return b.min + (v - b.min) * 0.32;
  if (v > b.max) return b.max + (v - b.max) * 0.32;
  return v;
}
// inertial momentum glide after a spin: friction decay, settling gently back onto the wheel range
function startGlide(v) {
  stopGlide();
  const b = wheelBounds(handOrder.length);
  if (b.locked) { wheelPos = b.min; endWheelMotion(); layoutHand(); return; }
  wheelMoving = true;
  let vel = Math.max(-0.06, Math.min(0.06, v)); // index per ms
  let last = performance.now();
  const step = (t) => {
    const dt = Math.min(34, Math.max(1, t - last)); last = t;
    wheelPos += vel * dt;
    vel *= Math.pow(0.935, dt / 16.7);
    const out = wheelPos < b.min || wheelPos > b.max;
    if (out) { const target = wheelPos < b.min ? b.min : b.max; wheelPos += (target - wheelPos) * Math.min(1, 0.16 * dt / 16.7); vel *= 0.82; }
    wheelTickMaybe();
    layoutHand();
    const settled = Math.abs(vel) < 0.00035 && Math.abs(wheelPos - Math.max(b.min, Math.min(b.max, wheelPos))) < 0.01;
    if (settled) {
      wheelPos = Math.max(b.min, Math.min(b.max, wheelPos));
      glideRAF = 0; endWheelMotion(); layoutHand();
      return;
    }
    glideRAF = requestAnimationFrame(step);
  };
  glideRAF = requestAnimationFrame(step);
}
// smooth animated spin to a target (tap-to-centre, glide slider)
let easeRAF = 0;
function easeWheelTo(target) {
  stopGlide();
  if (easeRAF) cancelAnimationFrame(easeRAF);
  const b = wheelBounds(handOrder.length);
  target = Math.max(b.min, Math.min(b.max, target));
  wheelMoving = true;
  const stepFn = () => {
    const d = target - wheelPos;
    if (Math.abs(d) < 0.01) { wheelPos = target; easeRAF = 0; endWheelMotion(); layoutHand(); return; }
    wheelPos += d * 0.22;
    wheelTickMaybe();
    layoutHand();
    easeRAF = requestAnimationFrame(stepFn);
  };
  easeRAF = requestAnimationFrame(stepFn);
}
function stopEase() { if (easeRAF) { cancelAnimationFrame(easeRAF); easeRAF = 0; } }

$("glide").addEventListener("input", (e) => {
  const b = wheelBounds(handOrder.length);
  stopGlide(); stopEase();
  wheelPos = b.min + (Number(e.target.value) / 100) * (b.max - b.min);
  scrollX = wheelPos;
  layoutHand();
});

function layoutHand() {
  const hand = myHand();
  const byId = Object.fromEntries(hand.map((c) => [c.id, c]));
  const n = handOrder.length;
  const W = handEl.clientWidth || 378;
  const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cardw")) || 104;
  // safe side padding: leftmost / rightmost card stays fully readable on wide hands
  fanFit = 1;
  fanDegNow = FAN_DEG;
  fanFlat = false;
  fanOverflow = false;
  if (n > 5) {
    // v22: bigger hands (6+) gather centred: gentler tilt, tighter spacing, whole hand inside the screen
    const half = (n - 1) / 2;
    const maxEndDeg = n >= 11 ? 11 : n >= 8 ? 13 : 16;
    fanDegNow = Math.min(FAN_DEG, maxEndDeg / Math.max(1, half));
    fanFlat = true;
  }
  if (n > 5) {
    const ch = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cardh")) || 234;
    const wheel = Math.max(0, (n - 1) / 2);
    // horizontal extent of a card rotated about its bottom centre (top corners swing out)
    const extent = (deg) => {
      const t = deg * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
      const xs = [-cw / 2 * c, cw / 2 * c, -cw / 2 * c + ch * sn, cw / 2 * c + ch * sn];
      return { min: Math.min(...xs), max: Math.max(...xs) };
    };
    // outermost edge = spacing offset (scaled by fanFit) + the card's own rotated width (not scaled)
    const pad = 8;
    const avail = W / 2 - pad;
    let fit = 1;
    for (let i = 0; i < n; i++) {
      const rel = i - wheel;
      const x = FAN_R * Math.sin(rel * fanDegNow * Math.PI / 180);
      const e = extent(Math.max(-28, Math.min(28, rel * fanDegNow)));
      if (x > 0.5) fit = Math.min(fit, (avail - e.max) / x);
      if (x < -0.5) fit = Math.min(fit, (avail + e.min) / -x);
    }
    fanFit = Math.max(0.08, Math.min(1, fit));
    // If squeezing the whole hand on screen leaves neighbouring corner ranks too tight to tap,
    // keep a readable step and let the player swipe along the hand instead.
    const fittedStep = Math.abs(FAN_R * Math.sin(fanDegNow * Math.PI / 180)) * fanFit;
    fanOverflow = fittedStep < 21;
    if (fanOverflow) {
      fanDegNow = FAN_DEG;
      fanFit = 1;
      fanFlat = true;
    }
  }
  // Hand-centering fix (Gavin, 27 Dec 2026): a hand that fits on screen is ALWAYS centred.
  // A stale "Drop left" park from a bigger hand used to shove small hands (e.g. 4 cards) off the left edge.
  if (!fanOverflow) leftPack = false;
  const b = syncWheel(n);
  // do not snap a swiped wide hand back to the centre on every layout
  if (!fanOverflow && !leftPack) wheelPos = Math.max(0, (n - 1) / 2);
  // a wide swipeable hand opens on its very first card (nothing clipped off the left edge)
  if (fanOverflow && n !== fanSeenN && !leftPack) wheelPos = 0;
  fanSeenN = n;
  const split = splitActive();
  const raisedIds = split ? selected.filter((id) => byId[id]) : [];
  const unraised = split ? handOrder.filter((id) => !selected.includes(id)) : handOrder;
  const dockStep = raisedIds.length >= 4 ? 38 : raisedIds.length >= 2 ? 44 : 0;
  const dockLeft0 = 12;
  const dockRight = split ? dockLeft0 + Math.max(0, raisedIds.length - 1) * dockStep + cw : 0;
  const rightStart = split ? dockRight + 6 : 0;
  const rightCentre = split ? (rightStart + (W - 2)) / 2 : W / 2;
  let rightScale = split ? Math.max(0.62, Math.min(1, (W - rightStart) / Math.max(1, W * 0.72))) : 1;
  // v17: 4-6 unraised cards on the right bunch a bit tighter so more of them stay on screen
  if (split && unraised.length >= 4 && unraised.length <= 6) rightScale *= 0.82;
  const uIndex = {};
  unraised.forEach((id, j) => { uIndex[id] = j; });
  let rightShift = 0;
  if (split && unraised.length) {
    let minLeft = Infinity;
    unraised.forEach((id, j) => {
      const fp = fanPlace(j, wheelPos, W, cw, rightCentre, rightScale);
      if (fp.fade > 0.2) minLeft = Math.min(minLeft, fp.left);
    });
    if (minLeft < rightStart + 112) rightShift = rightStart + 112 - minLeft;
    // that left-edge pin must not shove the far end of a wide right-hand fan off the screen.
    // When the unraised cards overflow the space beside the dock, follow the wheel instead, so swiping
    // can bring the first card and the last card fully into view.
    if (unraised.length > 3) {
      const ptsAll = unraised.map((id, j) => fanPlace(j, wheelPos, W, cw, rightCentre, rightScale));
      const spanL = Math.min(...ptsAll.map((fp) => fp.left));
      const spanR = Math.max(...ptsAll.map((fp) => fp.left + cw));
      const availL = rightStart + 8;
      const availR = W - 8;
      if (spanR - spanL > availR - availL) {
        rightShift = 0;
        // keep the near end clear of the dock only while the far end still fits
        if (spanL < availL && spanR + (availL - spanL) <= availR) rightShift = availL - spanL;
        // if the wheel has brought the far end toward the middle but it is still past the edge, pull it in
        if (spanR + rightShift > availR && wheelPos >= unraised.length - 1 - 0.001) {
          rightShift = availR - spanR;
        }
      }
    }
    // v17: 3 or fewer unraised cards must all sit fully inside the right side, none clipped off the right edge
    if (unraised.length <= 3) {
      const pts = unraised.map((id, j) => fanPlace(j, wheelPos, W, cw, rightCentre, rightScale));
      const minL = Math.min(...pts.map((fp) => fp.left));
      const maxR = Math.max(...pts.map((fp) => fp.left + cw));
      const pad = 10;
      const availL = rightStart + 8;
      const availR = W - 8;
      let shift = 0;
      if (maxR - minL <= availR - availL) {
        // fit the group: prefer keeping the left edge clear of the dock, then pull the right edge inside
        shift = Math.max(0, availL - minL);
        if (maxR + shift > availR) shift = availR - maxR;
        if (minL + shift < availL) shift = availL - minL;
      } else {
        shift = availL - minL;
      }
      rightShift = shift;
    }
  }
  handStep = FAN_STEP;
  maxScroll = b.locked ? 0 : b.max - b.min;
  scrollX = wheelPos;
  const gr = $("glideRow");
  // v13: the thumb-wheel fan replaces the old flat glide slider, so the slider stays tucked away
  gr.classList.add("hidden");
  if (maxScroll > 0 && document.activeElement !== $("glide")) $("glide").value = String(Math.round(((wheelPos - b.min) / maxScroll) * 100));
  const existing = new Map([...handEl.children].map((el) => [el.dataset.id, el]));
  const myTurn = game && game.canPlay;
  const playable = new Set(game ? game.playable : []);
  const selRank = selected.length ? (cardById(selected[0]) || {}).rank : null;
  // organise mode: lay out the other cards on the fan with one open slot where the lifted card will tuck
  const bunchActive = !!(bunch && bunch.ids.some((id) => byId[id]));
  const orgActive = bunchActive || !!(org && byId[org.id]);
  const moveSet = new Set(bunchActive ? bunch.ids : orgActive ? [org.id] : []);
  const restOrder = orgActive ? handOrder.filter((x) => !moveSet.has(x)) : handOrder;
  let slotOf = null, gapPlace = null, gapK = 0;
  if (orgActive) {
    const m = restOrder.length;
    const gapSrc = bunchActive ? bunch.gap : org.gap;
    gapK = gapSrc == null ? restOrder.length : Math.max(0, Math.min(m, gapSrc));
    slotOf = {};
    // slots 0..m across the same fan; the gap takes slot gapK and pushes later cards one slot along
    const spread = 0.55; // open the gap a little wider than one slot so neighbours visibly part
    for (let j = 0; j < m; j++) {
      let slot = j < gapK ? j : j + 1;
      if (j < gapK) slot -= spread * 0.5; else slot += spread * 0.5;
      slotOf[restOrder[j]] = slot;
    }
    gapPlace = fanPlace(gapK, wheelPos, W, cw);
    const g = gapElement();
    const gw = Math.max(40, FAN_STEP + 6) + (bunchActive ? Math.max(0, moveSet.size - 1) * 22 : 0);
    g.style.left = (gapPlace.left + cw / 2 - gw / 2) + "px";
    g.style.width = gw + "px";
    g.style.transformOrigin = "50% 100%";
    g.style.transform = "translateY(" + gapPlace.arcY.toFixed(1) + "px) rotate(" + gapPlace.deg.toFixed(2) + "deg)";
    g.dataset.gap = String(gapK);
  } else {
    const g = handEl.querySelector(".gapSlot"); if (g) g.remove();
  }
  handOrder.forEach((id, i) => {
    const c = byId[id]; if (!c) return;
    let el = existing.get(id);
    if (!el) {
      el = document.createElement("div");
      el.className = "card noanim"; el.dataset.id = id;
      paintCard(el, c);
      handEl.appendChild(el);
      requestAnimationFrame(() => { if (!wheelMoving) el.classList.remove("noanim"); });
    }
    existing.delete(id);
    if (wheelMoving) el.classList.add("noanim");
    const lifted = orgActive && moveSet.has(id);
    let fp;
    if (lifted) {
      let lf = org && org.left != null ? org.left : (parseFloat(el.style.left) || 0);
      if (bunchActive) {
        // pinched cluster: raised cards ride side-by-side in selected order under the thumb
        const j = bunch.ids.indexOf(id);
        const base = bunch.left != null ? bunch.left : (parseFloat(el.style.left) || 0);
        lf = base + j * 30 - (bunch.ids.length - 1) * 15;
      }
      fp = { left: lf, deg: 0, arcY: 0, rel: 0, fade: 1 };
      el.classList.add("lifted");
      el.style.zIndex = String(120 + (bunchActive ? bunch.ids.indexOf(id) : 0));
    } else if (orgActive) {
      fp = fanPlace(slotOf[id], wheelPos, W, cw);
      el.classList.remove("lifted");
      el.style.zIndex = String(10 + i);
    } else if (split && selected.includes(id)) {
      const j = Math.max(0, raisedIds.indexOf(id));
      fp = { left: dockLeft0 + j * dockStep, deg: 0, arcY: 0, rel: 0, fade: 1 };
      el.classList.remove("lifted");
      el.style.zIndex = String(100 + j);
    } else if (split) {
      fp = fanPlace(uIndex[id] == null ? 0 : uIndex[id], wheelPos, W, cw, rightCentre, rightScale);
      fp.left += rightShift;
      el.classList.remove("lifted");
      el.style.zIndex = String(10 + i);
      if (fp.left < rightStart - 18) fp.fade = Math.min(fp.fade, 0.08);
    } else {
      fp = fanPlace(i, wheelPos, W, cw);
      if (leftPack && fanOverflow && !split) {
        const fp0 = fanPlace(0, 0, W, cw);
        const shift = 14 - fp0.left;
        fp.left += shift;
      }
      el.classList.remove("lifted");
      el.style.zIndex = String(10 + i);
    }
    el.style.left = fp.left + "px";
    el.dataset.baseLeft = String(fp.left);
    el.dataset.rel = fp.rel.toFixed(2);
    setFanVars(el, lifted ? 0 : fp.deg, lifted ? 0 : fp.arcY);
    const far = !lifted && fp.fade <= 0.02;
    el.style.opacity = lifted ? "" : (fp.fade < 1 ? fp.fade.toFixed(2) : "");
    el.style.pointerEvents = far ? "none" : "";
    el.classList.toggle("fanFar", far);
    el.dataset.i = String(i);
    const sIdx = selected.indexOf(id);
    // right-hand cards stay on top so every card's top-left index strip stays readable
    el.classList.toggle("sel", sIdx >= 0);
    // Keep fan stacking so a lifted selection does not cover the next cards' corner ranks.
    // if (sIdx >= 0 && !lifted) el.style.zIndex = String(100 + sIdx);
    const isAceSel = false; // Ace suit is picked on the ghosted over-table pop-up after the Ace is played
    const isPlayable = myTurn && (playable.has(id) || (selRank && c.rank === selRank));
    el.classList.toggle("playable", !!isPlayable && sIdx < 0);
    el.classList.toggle("addable", !!selRank && c.rank === selRank && sIdx < 0 && selected.length < 4);
    el.classList.toggle("dim", !!myTurn && !isPlayable && sIdx < 0);
    let badge = el.querySelector(".ord");
    if (sIdx >= 0) {
      if (!badge) { badge = document.createElement("span"); badge.className = "ord"; el.appendChild(badge); }
      badge.textContent = String(sIdx + 1);
      badge.classList.toggle("top", selected.length > 1 && sIdx === selected.length - 1);
    } else if (badge) badge.remove();
    let tb = el.querySelector(".tumbler");
    if (isAceSel) {
      const suit = aceSuit[id] || c.suit;
      el.classList.add("aceSel");
      // the Ace face shows the chosen suit and flips red/black to match
      el.classList.toggle("red", suit === "H" || suit === "D");
      el.querySelector(".s").textContent = SUIT_SYMBOLS[suit];
      el.querySelector(".big").textContent = SUIT_SYMBOLS[suit];
      if (!tb) {
        tb = document.createElement("div");
        tb.className = "tumbler"; tb.dataset.testid = "ace-tumbler";
        tb.innerHTML = '<button type="button" class="tu" aria-label="Previous suit">▲</button><div class="ts" data-testid="ace-suit"></div><button type="button" class="td" aria-label="Next suit">▼</button>';
        el.appendChild(tb);
      }
      tb.querySelector(".ts").textContent = SUIT_SYMBOLS[suit];
      tb.classList.toggle("red", suit === "H" || suit === "D");
      tb.classList.toggle("blk", !(suit === "H" || suit === "D"));
      if (badge) badge.remove();
    } else {
      el.classList.remove("aceSel");
      if (tb) tb.remove();
      if (el.dataset.card !== c.id || el.classList.contains("red") !== (c.suit === "H" || c.suit === "D")) paintCard(el, c);
      else { el.querySelector(".s").textContent = SUIT_SYMBOLS[c.suit]; el.querySelector(".big").textContent = SUIT_SYMBOLS[c.suit]; }
    }
  });
  for (const el of existing.values()) { if (el.classList.contains("gapSlot")) continue; el.remove(); }
  $("handCount").textContent = n + (n === 1 ? " card" : " cards");
  updateSortBtn();
  if (defenceSheenOn) paintDefenceSheen();
  if (hintStage >= 2) applyPossibilities();
  const one = selected.length === 1;
  // v15: the ◀ ▶ buttons move one selected card; kept hidden because swiping a raised card now moves it on the fan
  $("moveL").classList.add("hidden");
  $("moveR").classList.add("hidden");
  const drop = $("dropLeftBtn");
  if (drop) drop.classList.toggle("hidden", selected.length < 1);
}


// ---- drag a selected card: up onto the table = play, into the bottom-left = park left (Gavin, 27 Dec 2026) ----
let dragFx = null; // { ghost, cues }
function dragHintUses() { try { return Number(localStorage.getItem("ubj.dragHintCount.v1")) || 0; } catch { return 0; } }
function bumpDragHints() { try { localStorage.setItem("ubj.dragHintCount.v1", String(dragHintUses() + 1)); } catch {} }
function ensureDragCues() {
  let play = document.getElementById("dragCuePlay");
  if (!play) {
    play = document.createElement("div");
    play.id = "dragCuePlay"; play.className = "dragCue hidden"; play.dataset.testid = "drag-cue-play";
    play.innerHTML = "<span>\u2191 Drop to play</span>";
    document.getElementById("table").appendChild(play);
    const left = document.createElement("div");
    left.id = "dragCueLeft"; left.className = "dragCue hidden"; left.dataset.testid = "drag-cue-left";
    left.innerHTML = "<span>\u2190 Left</span>";
    document.getElementById("table").appendChild(left);
  }
  return { play, left: document.getElementById("dragCueLeft") };
}
function positionDragCues() {
  const c = ensureDragCues();
  const pile = $("topCard").getBoundingClientRect();
  c.play.style.left = Math.round(pile.left + pile.width / 2) + "px";
  c.play.style.top = Math.round(Math.max(8, pile.top - 34)) + "px";
  const hr = handEl.getBoundingClientRect();
  c.left.style.left = Math.round(hr.left + 8) + "px";
  c.left.style.top = Math.round(hr.top - 78) + "px";
}
let cueTimer = null;
function flashDragCuesOnSelect() {
  if (dragHintUses() >= 3) return;
  if (!selected.length) return;
  bumpDragHints();
  const c = ensureDragCues();
  positionDragCues();
  c.play.classList.remove("hidden"); c.left.classList.remove("hidden");
  if (cueTimer) clearTimeout(cueTimer);
  cueTimer = setTimeout(() => { cueTimer = null; if (!dragFx) { c.play.classList.add("hidden"); c.left.classList.add("hidden"); } }, 2000);
}
function startDragFx(id, showCues) {
  endDragFx();
  const card = cardById(id);
  const ghost = document.createElement("div");
  ghost.className = "card dragGhost" + (card && (card.suit === "H" || card.suit === "D") ? " red" : "");
  ghost.dataset.testid = "drag-ghost";
  ghost.innerHTML = card ? cardHTML(card) : "";
  if (selected.length > 1) { const b = document.createElement("span"); b.className = "dragGhostN"; b.textContent = String(selected.length); ghost.appendChild(b); }
  document.body.appendChild(ghost);
  dragFx = { ghost, cues: showCues };
  if (showCues) { const c = ensureDragCues(); positionDragCues(); c.play.classList.remove("hidden"); c.left.classList.remove("hidden"); }
}
function dragZones(x, y, g0) {
  const hr = handEl.getBoundingClientRect();
  const felt = $("felt").getBoundingClientRect();
  const dx = x - g0.x0, dy = y - g0.y0;
  const left = x <= hr.left + hr.width * 0.28 && dx < -24 && dy > -70;
  const up = !left && ((dy <= -70 && -dy > Math.abs(dx) * 0.6) || (dy <= -30 && y <= felt.bottom && y >= felt.top - 20));
  return { left, up };
}
function moveDragFx(x, y, g0) {
  if (!dragFx) return;
  dragFx.ghost.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px) translate(-50%,-60%) rotate(-4deg)";
  const z = dragZones(x, y, g0);
  $("topCard").classList.toggle("dropGlow", z.up);
  handEl.classList.toggle("leftGlow", z.left);
  const c = ensureDragCues();
  c.play.classList.toggle("hot", z.up);
  c.left.classList.toggle("hot", z.left);
}
function endDragFx() {
  if (dragFx) { dragFx.ghost.remove(); dragFx = null; }
  const tc = $("topCard"); if (tc) tc.classList.remove("dropGlow");
  if (handEl) handEl.classList.remove("leftGlow");
  const p = document.getElementById("dragCuePlay"), l = document.getElementById("dragCueLeft");
  if (p) { p.classList.add("hidden"); p.classList.remove("hot"); }
  if (l) { l.classList.add("hidden"); l.classList.remove("hot"); }
}

// Gestures:
//  - tap a card: select / unselect (same-rank cards add to the selection)
//  - quick sideways swipe on the hand: scroll along a wide hand
//  - press-and-hold (~200ms) on a card, or slide a card that is already raised: lift it out to organise
//    -> slide left/right: the other cards part to show a glowing gap; let go: it tucks into that gap (any time, even on opponents' turns)
//  - with a raised card in organise mode, tapping a gap tucks it there
//  - flick a card up: selects it; a firmer upward throw plays it onto the pile (on your turn)
//  - on a selected Ace, the tumbler (▲ suit ▼) rolls through the suits by tap or up/down swipe
let gest = null;
let tum = null;
let org = null; // { id, gap, x, y, sticky }
let bunch = null; // v14: { ids (selected order), gap, left } — raised cards swiped sideways to gather & drop
const touchPts = new Map(); // active pointers on the hand, for the two-finger pinch
let pinch = null; // { d0, done }
function movingIds() {
  if (bunch) return bunch.ids.filter((id) => handOrder.includes(id));
  if (org) return [org.id];
  return [];
}
function flickThresholds() {
  const f = Math.max(0, Math.min(100, Number(prefs.flick) || 0)) / 100;
  return { select: 34 - 16 * f, play: 150 - 80 * f }; // higher sensitivity = shorter flick needed
}
function gapElement() {
  let g = handEl.querySelector(".gapSlot");
  if (!g) {
    g = document.createElement("div");
    g.className = "gapSlot"; g.dataset.testid = "gap-slot";
    g.innerHTML = '<span class="gapArrow">↓</span>';
    handEl.appendChild(g);
  }
  return g;
}
function clearGap() {
  const g = handEl.querySelector(".gapSlot"); if (g) g.remove();
  handEl.querySelectorAll(".card.lifted").forEach((el) => { el.classList.remove("lifted"); el.style.transform = ""; });
}
// work out which slot the lifted card would drop into, from its centre
function gapFromX(centreX) {
  const others = [...handEl.querySelectorAll(".card")].filter((c) => !movingIds().includes(c.dataset.id) && !c.classList.contains("fanFar"))
    .map((c) => ({ left: parseFloat(c.dataset.baseLeft != null ? c.dataset.baseLeft : c.style.left) || 0, w: c.offsetWidth }));
  let k = 0;
  for (const o of others) if (o.left + o.w / 2 < centreX) k++;
  return k;
}
function enterOrganise(id, x, y) {
  notePlayerActed();
  org = { id, gap: null, x, y, sticky: false };
  if (!selected.includes(id)) { selected = [id]; const c = cardById(id); if (c && c.rank === "A" && !aceSuit[id]) aceSuit[id] = c.suit; }
  else if (selected.length > 1) selected = [id];
  knock(); SFX.tick();
  layoutHand();
  updateControls();
}
function tuckInto(gap) {
  if (!org) return;
  const id = org.id;
  const rest = handOrder.filter((x) => x !== id);
  const k = Math.max(0, Math.min(rest.length, gap == null ? rest.length : gap));
  rest.splice(k, 0, id);
  const changed = rest.join() !== handOrder.join();
  handOrder = rest;
  if (changed) { sortMode = "custom"; updateSortBtn(); }
  org = null;
  clearGap();
  SFX.slap(); knock();
  layoutHand(); updateControls();
}
function cancelOrganise() { stopEdgeScroll(); org = null; clearGap(); layoutHand(); updateControls(); }

// ---- v14: swipe raised card(s) sideways to move / pinch together, then drop back into the fan (Gavin, 26 Dec 2026) ----
function enterBunch(anchorId) {
  notePlayerActed();
  const ids = selected.filter((id) => handOrder.includes(id));
  if (!ids.includes(anchorId)) ids.unshift(anchorId);
  bunch = { ids, gap: null, left: null };
  knock(); SFX.tick();
  layoutHand();
  updateControls();
}
function moveBunch(clientX, fromEdge) {
  if (!bunch) return;
  const r = handEl.getBoundingClientRect();
  const el = handEl.querySelector('.card[data-id="' + bunch.ids[0] + '"]');
  if (!el) return;
  if (!fromEdge) {
    const wb = wheelBounds(handOrder.length);
    if (!wb.locked && clientX > r.right - 42) startEdgeScroll(1, clientX);
    else if (!wb.locked && clientX < r.left + 42) startEdgeScroll(-1, clientX);
    else stopEdgeScroll();
  }
  const left = clientX - r.left - el.offsetWidth / 2;
  bunch.left = left;
  let gap = gapFromX(clientX - r.left);
  const restN = handOrder.filter((x) => !bunch.ids.includes(x)).length;
  const wb2 = wheelBounds(handOrder.length);
  if (clientX >= r.right - 28 && wheelPos >= wb2.max - 0.05) gap = restN;
  else if (clientX <= r.left + 36) gap = 0;
  const gapChanged = gap !== bunch.gap;
  bunch.gap = gap;
  layoutHand();
  if (gapChanged) knock();
}
function dropBunch(gap) {
  if (!bunch) return;
  const ids = bunch.ids.filter((id) => handOrder.includes(id));
  const rest = handOrder.filter((x) => !ids.includes(x));
  const k = Math.max(0, Math.min(rest.length, gap == null ? rest.length : gap));
  rest.splice(k, 0, ...ids);
  const changed = rest.join() !== handOrder.join();
  handOrder = rest;
  if (changed) { sortMode = "custom"; updateSortBtn(); }
  const many = ids.length > 1;
  bunch = null;
  selected = [];
  stopEdgeScroll();
  clearGap();
  knock(); SFX.tick();
  if (many) setTimeout(() => SFX.tick(), 80);
  if (!(window.CardSfx && window.CardSfx.play("deal"))) SFX.shuffle();
  layoutHand(); updateControls();
}
function cancelBunch() { stopEdgeScroll(); bunch = null; clearGap(); layoutHand(); updateControls(); }
function pinchGather() {
  const ids = selected.filter((id) => handOrder.includes(id));
  if (ids.length < 2) return;
  const idxs = ids.map((id) => handOrder.indexOf(id));
  const mid = (Math.min(...idxs) + Math.max(...idxs)) / 2;
  const rest = handOrder.filter((x) => !ids.includes(x));
  let k = 0;
  handOrder.forEach((id, i) => { if (!ids.includes(id) && i < mid) k++; });
  rest.splice(k, 0, ...ids);
  const changed = rest.join() !== handOrder.join();
  handOrder = rest;
  if (changed) { sortMode = "custom"; updateSortBtn(); }
  selected = [];
  knock(); SFX.tick(); setTimeout(() => SFX.tick(), 80); if (!(window.CardSfx && window.CardSfx.play("deal"))) SFX.shuffle();
  layoutHand(); updateControls();
}
function maybePinchHint() {
  if (selected.length < 2) return;
  try { if (localStorage.getItem("ubj.pinchHint.v1") === "1") return; localStorage.setItem("ubj.pinchHint.v1", "1"); } catch {}
  const t = document.createElement("div");
  t.className = "orgHint pinchHint"; t.dataset.testid = "pinch-hint";
  t.textContent = "Tip: swipe across raised cards or pinch to group & drop them";
  document.getElementById("table").appendChild(t);
  setTimeout(() => t.remove(), 2000);
}
function ptrDist() {
  const pts = [...touchPts.values()];
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

handEl.addEventListener("pointerdown", (e) => {
  touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touchPts.size === 2 && selected.length >= 2 && !org) {
    if (gest) { clearTimeout(gest.holdTimer); gest = null; }
    if (bunch) cancelBunch();
    pinch = { d0: ptrDist(), done: false };
    return;
  }
  if (pinch) return;
  // a new touch catches a spinning wheel dead
  if (glideRAF || easeRAF) { stopGlide(); stopEase(); endWheelMotion(); layoutHand(); }
  const tEl = e.target.closest(".tumbler");
  if (tEl) {
    tum = { y0: e.clientY, moved: false, btn: e.target.closest("button"), pid: e.pointerId, acc: 0, lastY: e.clientY };
    try { handEl.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
    return;
  }
  const gapEl = e.target.closest(".gapSlot");
  if (gapEl && org && org.sticky) { tuckInto(Number(gapEl.dataset.gap)); return; }
  const el = e.target.closest(".card");
  // tapping the floating card itself while sticky: put it back where it was
  // sticky lifted card: a tap puts it back, a slide carries it to another gap
  if (el && org && org.sticky && el.dataset.id === org.id) {
    gest = { el, id: el.dataset.id, x0: e.clientX, y0: e.clientY, mode: "organise", pid: e.pointerId, startLeft: parseFloat(el.style.left) || 0, startScroll: wheelPos, t0: performance.now(), wasSel: true, holdTimer: null, fromSticky: true };
    org.sticky = false;
    try { handEl.setPointerCapture(e.pointerId); } catch {}
    return;
  }
  if (org && org.sticky && el && el.dataset.id !== org.id) cancelOrganise();
  gest = { el, id: el ? el.dataset.id : null, x0: e.clientX, y0: e.clientY, mode: null, pid: e.pointerId, startLeft: el ? parseFloat(el.style.left) || 0 : 0, startScroll: wheelPos, t0: performance.now(), wasSel: el ? selected.includes(el.dataset.id) : false, holdTimer: null, samples: [{ x: e.clientX, t: performance.now() }] };
  try { handEl.setPointerCapture(e.pointerId); } catch {}
  if (el) {
    gest.holdTimer = setTimeout(() => {
      if (!gest || gest.mode || !gest.el) return;
      gest.mode = "organise";
      enterOrganise(gest.id, gest.x0, gest.y0);
      moveLifted(gest.x0);
    }, 200);
  }
});
let edgeTimer = null, edgeDir = 0, edgeX = 0;
function stopEdgeScroll() { if (edgeTimer) { clearInterval(edgeTimer); edgeTimer = null; } edgeDir = 0; }
function startEdgeScroll(dir, clientX) {
  edgeDir = dir; edgeX = clientX;
  if (edgeTimer) return;
  edgeTimer = setInterval(() => {
    if ((!org && !bunch) || !edgeDir) { stopEdgeScroll(); return; }
    const b = wheelBounds(handOrder.length);
    const before = wheelPos;
    wheelPos = Math.max(b.min, Math.min(b.max, wheelPos + edgeDir * 0.16));
    if (wheelPos === before) { stopEdgeScroll(); return; }
    wheelTickMaybe();
    if (bunch) moveBunch(edgeX, true); else moveLifted(edgeX, true);
  }, 40);
}
function moveLifted(clientX, fromEdge) {
  if (!org) return;
  const r = handEl.getBoundingClientRect();
  const el = handEl.querySelector('.card[data-id="' + org.id + '"]');
  if (!el) return;
  // edge auto-glide across a wide hand, and keep gliding while the thumb stays at the edge
  if (!fromEdge) {
    const wb = wheelBounds(handOrder.length);
    const canSpin = !wb.locked;
    if (canSpin && clientX > r.right - 42) startEdgeScroll(1, clientX);
    else if (canSpin && clientX < r.left + 42) startEdgeScroll(-1, clientX);
    else stopEdgeScroll();
  }
  const left = clientX - r.left - el.offsetWidth / 2;
  org.left = left;
  let gap = gapFromX(left + el.offsetWidth / 2);
  const restN = handOrder.filter((x) => x !== org.id).length;
  // the last card's centre can sit past the screen edge, so a thumb at the end means the far slot
  const wb2 = wheelBounds(handOrder.length);
  if (clientX >= r.right - 28 && wheelPos >= wb2.max - 0.05) gap = restN;
  else if (clientX <= r.left + 36) gap = 0;
  const gapChanged = gap !== org.gap;
  org.gap = gap;
  layoutHand();
  const el2 = handEl.querySelector('.card[data-id="' + org.id + '"]');
  if (el2) { el2.style.left = Math.max(-10, Math.min(r.width - el2.offsetWidth + 10, left)) + "px"; el2.classList.add("lifted"); setFanVars(el2, 0, 0); }
  if (gapChanged) { knock(); }
}
handEl.addEventListener("pointermove", (e) => {
  if (touchPts.has(e.pointerId)) touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) {
    if (!pinch.done && touchPts.size >= 2 && pinch.d0 - ptrDist() >= 28) {
      pinch.done = true;
      pinchGather();
    }
    return;
  }
  if (tum && e.pointerId === tum.pid) {
    const dy = e.clientY - tum.lastY;
    if (Math.abs(e.clientY - tum.y0) > 10) tum.moved = true;
    if (Math.abs(dy) >= 22) { rollAce(dy < 0 ? 1 : -1); tum.lastY = e.clientY; }
    return;
  }
  if (!gest || e.pointerId !== gest.pid) return;
  const dx = e.clientX - gest.x0, dy = e.clientY - gest.y0;
  if (gest.wasSel && gest.el && gest.mode && gest.mode !== "organise" && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
    if (!gest.dragFxOn) {
      gest.dragFxOn = true;
      const showCues = dragHintUses() < 3;
      if (showCues) bumpDragHints();
      startDragFx(gest.id, showCues);
    }
    moveDragFx(e.clientX, e.clientY, gest);
  }
  if (gest.mode === "organise") { moveLifted(e.clientX); return; }
  if (gest.mode === "bunch") { moveBunch(e.clientX); return; }
  if (!gest.mode) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    clearTimeout(gest.holdTimer);
    // v17: either-thumb diagonal up-slide raises a tucked card (steeper than ~29° upward).
    // On an already-raised card, an upward slide needs to be steeper (~37°) before it counts as the play throw.
    const upNeed = gest.wasSel ? 0.75 : 0.55;
    if (dy < 0 && -dy >= Math.abs(dx) * upNeed && gest.el) gest.mode = "up";
    else if (Math.abs(dy) > Math.abs(dx) && dy > 0 && gest.el) gest.mode = "down";
    else if (Math.abs(dx) >= Math.abs(dy)) {
      // v14: swiping sideways on a RAISED card moves it (or pinches 2+ raised cards together) and drops it back.
      // Sideways on any tucked card or open hand area still spins the curved wheel, even while cards are raised.
      if (gest.el && gest.wasSel && selected.includes(gest.id)) {
        gest.mode = "bunch";
        enterBunch(gest.id);
        moveBunch(e.clientX);
        return;
      }
      gest.mode = wheelBounds(handOrder.length).locked ? null : "scroll";
      if (!gest.mode) return;
      wheelMoving = true;
    } else return;
    if (gest.mode === "up") gest.el.classList.add("tracking");
  }
  if (gest.mode === "scroll") {
    // drag left -> later cards come to the centre (wheel spins forward)
    const b = wheelBounds(handOrder.length);
    wheelPos = rubber(gest.startScroll - dx / FAN_STEP, b);
    gest.samples.push({ x: e.clientX, t: performance.now() });
    if (gest.samples.length > 12) gest.samples.shift();
    wheelTickMaybe();
    layoutHand(); return;
  }
  if (gest.mode === "up") {
    const lift = Math.max(-170, dy);
    gest.el.style.setProperty("--lift", (lift - (gest.wasSel ? 0 : 8)) + "px");
    return;
  }
});
function endGesture(e, cancelled) {
  if (e) touchPts.delete(e.pointerId);
  if (pinch) {
    if (touchPts.size < 2) pinch = null;
    if (gest && e && gest.pid === e.pointerId) { clearTimeout(gest.holdTimer); gest = null; }
    return;
  }
  if (tum && e.pointerId === tum.pid) {
    const t = tum; tum = null;
    if (!cancelled && !t.moved) {
      if (t.btn && t.btn.classList.contains("tu")) rollAce(-1);
      else rollAce(1); // tapping the suit itself or ▼ rolls to the next suit
    }
    return;
  }
  if (!gest || (e && e.pointerId !== gest.pid)) return;
  const g0 = gest; gest = null;
  clearTimeout(g0.holdTimer);
  const hadDragFx = !!g0.dragFxOn;
  endDragFx();
  if (hadDragFx && !cancelled && e && g0.wasSel && g0.mode !== "organise" && selected.includes(g0.id)) {
    const z = dragZones(e.clientX, e.clientY, g0);
    if (z.up) {
      stopEdgeScroll(); if (bunch) { bunch = null; clearGap(); }
      if (game && game.canPlay) {
        if (selectionLegal()) { playSelected(); layoutHand(); return; }
        nudgeIllegalPlay(g0.id);
      }
      layoutHand(); updateControls(); return;
    }
    if (z.left) {
      stopEdgeScroll(); if (bunch) { bunch = null; clearGap(); }
      dropSelectedLeft();
      return;
    }
  }
  if (g0.el) {
    g0.el.classList.remove("tracking");
    if (g0.mode !== "organise") g0.el.style.removeProperty("--lift");
  }
  if (g0.mode === "scroll") {
    if (cancelled) { endWheelMotion(); layoutHand(); return; }
    // release velocity from the last ~90ms of thumb travel
    const smp = g0.samples || [];
    const now = performance.now();
    const recent = smp.filter((q) => now - q.t < 110);
    let v = 0;
    if (recent.length >= 2) {
      const a = recent[0], z = recent[recent.length - 1];
      const dt = Math.max(8, z.t - a.t);
      v = -((z.x - a.x) / FAN_STEP) / dt;
    }
    const b = wheelBounds(handOrder.length);
    const outside = wheelPos < b.min || wheelPos > b.max;
    if (Math.abs(v) > 0.0015 || outside) startGlide(v);
    else { endWheelMotion(); layoutHand(); }
    return;
  }
  if (!g0.el) return;
  const dy = e ? e.clientY - g0.y0 : 0;
  const dx = e ? e.clientX - g0.x0 : 0;
  if (cancelled) { if (bunch) cancelBunch(); else if (org) cancelOrganise(); else layoutHand(); return; }
  if (g0.mode === "bunch") {
    stopEdgeScroll();
    if (bunch) dropBunch(bunch.gap);
    return;
  }
  if (g0.mode === "organise") {
    const moved = Math.abs(dx) > 10 || Math.abs(dy) > 10;
    if (!moved && org && g0.fromSticky) { cancelOrganise(); return; } // tap the floating card: put it back
    if (!moved && org) { org.sticky = true; layoutHand(); return; } // held and let go: keep floating, tap a gap to tuck
    stopEdgeScroll(); if (org) tuckInto(org.gap);
    return;
  }
  if (g0.mode === "up") {
    const th = flickThresholds();
    const up = -dy;
    // Two-step play guard (26 Dec 2026): a tucked card can only be raised first; a second upward flick on an already-raised card throws the selected card(s).
    if (g0.wasSel && up >= th.play && game && game.canPlay && selected.includes(g0.id)) {
      const c = cardById(g0.id);
      if (c && c.rank === "A" && !aceSuit[g0.id]) aceSuit[g0.id] = c.suit;
      if (selectionLegal()) { playSelected(); layoutHand(); return; }
      nudgeIllegalPlay(g0.id);
      layoutHand();
      return;
    }
    if (!g0.wasSel && up >= th.select) { tapCard(g0.id); return; }
    layoutHand(); return;
  }
  if (g0.mode === "down") {
    // flick a raised card downward: put it cleanly back down into the fan (same as tapping it again)
    const th = flickThresholds();
    if (g0.wasSel && dy >= th.select && selected.includes(g0.id)) {
      selected = selected.filter((id) => id !== g0.id);
      knock(); SFX.tick();
      layoutHand(); updateControls();
      return;
    }
    layoutHand(); return;
  }
  // A sideways swipe that did not become a scroll (locked fan) must not count as a tap/select.
  if (Math.abs(dx) > 12 || Math.abs(dy) > 12) { layoutHand(); return; }
  tapCard(g0.id);
}
handEl.addEventListener("pointerup", (e) => endGesture(e, false));
handEl.addEventListener("pointercancel", (e) => endGesture(e, true));

// one-time organise tip (2s), once per phone
function maybeOrgHint() {
  try { if (localStorage.getItem("ubj.orgHint.v1") === "1") return; localStorage.setItem("ubj.orgHint.v1", "1"); } catch {}
  const t = document.createElement("div");
  t.className = "orgHint"; t.dataset.testid = "org-hint";
  t.textContent = "Tip: hold & slide any card to tuck it into a gap";
  document.getElementById("table").appendChild(t);
  setTimeout(() => t.remove(), 2000);
}

// ---------------- render ----------------
function show(id, on) { $(id).classList.toggle("hidden", !on); }

function render() {
  const inRoom = !!lobby;
  const playing = inRoom && game && (lobby.phase === "play" || lobby.phase === "over");
  const inLobbyRoom = inRoom && lobby.phase === "lobby";
  show("lobby", !playing);
  show("table", !!playing);
  show("roomPanel", !!inLobbyRoom);
  document.querySelector("#lobby .lobbyCard").classList.toggle("hidden", !!inLobbyRoom);
  $("whoLine").textContent = "Hi " + (myName() || "there") + "! 👋";
  if (inLobbyRoom) renderRoom();
  if (inLobbyRoom && window.BjLaps && window.BjLaps.watchTurn) window.BjLaps.watchTurn(null, false, lobby);
  if (playing) { renderTable(); maybeOrgHint(); }
  else stopNudge();
  aoaSyncBed();
}

function renderRoom() {
  $("roomCode").textContent = lobby.code;
  const url = location.origin + "/play?room=" + lobby.code;
  $("roomQr").src = "/qr.svg?text=" + encodeURIComponent(url);
  $("roomPlayers").innerHTML = lobby.players.map((p) => '<span class="rp">' + p.avatar + " " + esc(p.name) + (p.isBot ? " 🤖" : "") + (p.id === lobby.hostId ? " 👑" : "") + "</span>").join("");
  const host = lobby.hostId === lobby.you;
  $("startBtn").classList.toggle("hidden", !host);
  $("botRow").classList.toggle("hidden", !host);
  paintStake(host);
}
function paintStake(host) {
  const stake = Math.round(Number((lobby && lobby.entryStake) || 500));
  if ($("stakeVal")) $("stakeVal").textContent = fmtChips(stake);
  if ($("stakeSlider") && document.activeElement !== $("stakeSlider")) $("stakeSlider").value = String(stake);
  if ($("stakePills")) $("stakePills").querySelectorAll("button").forEach((b) => b.classList.toggle("on", Number(b.dataset.stake) === stake));
  if ($("stakeHost")) $("stakeHost").classList.toggle("hidden", !host);
  if ($("stakeGuest")) {
    $("stakeGuest").classList.toggle("hidden", !!host);
    $("stakeGuest").textContent = "Buy-in: " + fmtChips(stake) + " chips each";
  }
}
function sendStake(n) {
  n = Math.round(Number(n));
  if (!Number.isFinite(n)) return;
  n = Math.max(50, Math.min(5000, Math.round(n / 50) * 50));
  send({ type: "setStake", stake: n });
}
if ($("stakeSlider")) {
  $("stakeSlider").addEventListener("input", (e) => {
    const n = Number(e.target.value);
    if ($("stakeVal")) $("stakeVal").textContent = fmtChips(n);
  });
  $("stakeSlider").addEventListener("change", (e) => { knock(); sendStake(e.target.value); });
}
if ($("stakePills")) $("stakePills").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-stake]");
  if (!b) return;
  knock(); sendStake(b.dataset.stake);
});
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function beginLandHold(g) {
  const evs = (g.events || []).filter((e) => e.n > seenSeq);
  if (!seenSeq || !evs.length) return;
  const plays = evs.filter((e) => e.type === "play" && (e.cards || []).length);
  if (!plays.length || !pileShown) return;
  const ms = window.BjLaps ? window.BjLaps.glideMs() : PLACE_MS;
  const last = plays[plays.length - 1];
  const total = ms + ((last.cards || []).length - 1) * PLACE_STEP_MS;
  landHold = true;
  clearTimeout(landTimer);
  landTimer = setTimeout(() => {
    landHold = null;
    if (game && lobby && lobby.phase !== "lobby") renderTable();
  }, total);
}
function renderTable() {
  const g = game;
  if (window.BjLaps && window.BjLaps.watchTurn) window.BjLaps.watchTurn(g, false, lobby);
  beginLandHold(g);
  syncOrder();
  settleWallet();
  paintPot();
  $("roomTag").textContent = lobby.players.filter((p) => !p.isBot).length > 1 || lobby.code && !lobby.players.some((p) => p.isBot) ? "ROOM " + lobby.code : "";
  // opponents
  $("opponents").innerHTML = g.players.map((p, i) => {
    if (i === g.you) return "";
    const vuln = (g.vulnerables || []).some((v) => v.idx === i);
    const shownTurn = landHold && turnShown != null ? turnShown : g.turn;
    return '<div class="opp' + (shownTurn === i && g.phase !== "over" ? " turn" : "") + '" data-idx="' + i + '"><div class="av">' + p.avatar + '</div><div class="nm">' + esc(p.name) + '</div><div class="backs"><span class="miniBack"></span><span class="cnt">' + p.count + "</span></div>" +
      (p.count === 1 ? '<span class="lc">' + (vuln ? "NO CALL!" : "LAST CARD!") + "</span>" : "") + "</div>";
  }).join("");
  applyActed();
  // piles
  if (g.top && landHold && pileShown) {
    paintCard($("topCard"), pileShown);
  } else if (g.top) {
    const changed = lastTop && lastTop !== g.top.id;
    if (g.top.rank === "A" && g.activeSuit) paintCard($("topCard"), { id: g.top.id, rank: "A", suit: g.activeSuit });
    else paintCard($("topCard"), g.top);
    if (changed) { const t = $("topCard"); t.classList.remove("slap"); void t.offsetWidth; t.classList.add("slap"); }
    lastTop = g.top.id;
    pileShown = g.top.rank === "A" && g.activeSuit ? { id: g.top.id, rank: "A", suit: g.activeSuit } : { id: g.top.id, rank: g.top.rank, suit: g.top.suit };
  }
  // v15: no suit pill under the PILE. A played Ace is drawn as the chosen suit right on the card.
  lastSuit = g.activeSuit;
  $("drawCount").textContent = g.drawCount + " left";
  // v9: the old pink "+N BLACK JACK!" pill over the PILE is gone; the DRAW deck's PICK UP +N badge carries penalties.

  handleEvents(g);
  updateControls();
  layoutHand();

  // suit picker
  const pick = $("suitPicker");
  const strip = $("suitStrip");
  const mySuit = g.phase === "suit" && g.awaitingSuit === g.you;
  const ghost = $("ghostSuit");
  if (ghost) {
    if (mySuit) { ghost.classList.remove("hidden"); if (!ghostSuitLeaving) ghost.classList.remove("leaving"); }
    else if (!ghostSuitLeaving) { ghost.classList.add("hidden"); ghost.classList.remove("leaving"); }
    placeGhostSuit(ghost);
  }
  strip.classList.add("hidden"); // old cramped strip retired in favour of the ghosted over-table picker
  if (false && g.phase === "suit" && !mySuit) {
    pick.classList.remove("hidden");
    const mine = g.awaitingSuit === g.you;
    pick.querySelectorAll(".suitBtn").forEach((b) => { b.disabled = !mine; b.style.opacity = mine ? 1 : 0.5; });
    $("suitWait").textContent = mine ? "" : g.players[g.awaitingSuit].name + " is picking a suit…";
    pick.querySelector(".suitTitle").textContent = mine ? "ACE! PICK THE SUIT" : "ACE PLAYED!";
  } else pick.classList.add("hidden");

  // game over
  const over = $("overPanel");
  if (g.phase === "over") {
    over.classList.remove("hidden");
    const w = g.players[g.winner];
    const pot = Math.round(Number(g.pot || (lobby && lobby.pot) || 0));
    $("overTitle").textContent = g.winner === g.you ? "🏆 YOU WIN! +" + fmtChips(pot) + " CHIPS" : "🏆 " + w.name + " wins the " + fmtChips(pot) + "-chip pot";
    $("overSub").textContent = g.winner === g.you ? "All your cards gone — you scoop the pot! Free fun chips." : w.avatar + " got rid of every card first.";
    const host = lobby.hostId === lobby.you;
    $("againBtn").classList.toggle("hidden", !host);
  } else over.classList.add("hidden");
}

function updateControls() {
  const g = game; if (!g) return;
  const p = me();
  const myTurn = g.canPlay;
  const play = $("playBtn");
  play.disabled = !selectionLegal();
  play.textContent = selected.length > 1 ? "PLAY " + selected.length : "PLAY";
  if (myTurn && g.pending && g.pending.count > 0 && !selectionLegal()) {
    // Only offer a counter label when that counter is actually in hand (PLAY AN 8 with no 8 is not a valid option).
    if (g.pending.type === "skip") play.textContent = (g.playable || []).length ? "PLAY AN 8" : "PLAY";
    else play.textContent = g.pending.type === "black" ? "STACK A JACK" : "STACK A 2";
  }
  const miss = $("missBtn");
  if (miss) miss.classList.toggle("hidden", !skipLive());
  const deck = $("drawPile");
  const cue = $("deckPick");
  const skip = myTurn && g.pending.type === "skip" && g.pending.count > 0;
  const pen = myTurn && g.pending.count > 0 && !skip;
  const stuck = myTurn && !pen && !skip && g.playable.length === 0;
  const ready = myTurn && !pen && !stuck && !skip;
  deck.classList.toggle("lit", false);
  deck.classList.toggle("pickReady", ready);
  deck.classList.toggle("pickStuck", stuck);
  deck.classList.toggle("pickPen2", pen && g.pending.type !== "black");
  deck.classList.toggle("pickPenBlack", pen && g.pending.type === "black");
  deck.classList.toggle("canPick", !!myTurn && !skip);
  deck.classList.toggle("pickSkip", false);
  deck.classList.toggle("skipDim", !!skip);
  if (skip) {
    deck.classList.remove("pickNudge", "pickNudgeStrong", "missGlisten");
    const dn = $("deckNudge");
    if (dn) { dn.textContent = ""; dn.classList.add("hidden"); }
  }
  deck.setAttribute("aria-disabled", myTurn && !skip ? "false" : "true");
  if (cue) {
    if (skip) cue.textContent = "";
    else if (pen) cue.textContent = "PICK UP +" + g.pending.count;
    else if (stuck) cue.innerHTML = "TAP TO<br>PICK UP";
    else if (ready) cue.textContent = "PICK UP";
    else cue.textContent = "";
  }
  if (skip) deck.setAttribute("aria-label", "Draw deck — use MISS TURN to miss your turn");
  else if (pen) deck.setAttribute("aria-label", "Pick up card, plus " + g.pending.count);
  else deck.setAttribute("aria-label", "Pick up card");

  // last card: on 1 card, or about to drop to 1 with current selection
  const selCards = selected.map(cardById).filter(Boolean);
  const leavesOne = myTurn && selCards.length && p.hand.length - selCards.length === 1;
  const vulnMe = (g.vulnerables || []).some((v) => v.idx === g.you);
  const lb = $("lastBtn");
  lb.classList.toggle("armed", !!g.settings.lastCardPenalty && (vulnMe || leavesOne || (p.count === 1 && !p.lastCard)));
  lb.classList.toggle("called", p.count === 1 && p.lastCard);
  lb.innerHTML = p.count === 1 && p.lastCard ? "CALLED<br>✓" : "LAST<br>CARD!";

  const catchable = (g.vulnerables || []).filter((v) => v.idx !== g.you);
  $("catchBtn").classList.add("hidden"); // early catching removed (27 Dec 2026)

  const st = $("status");
  let txt = "";
  if (g.phase === "over") txt = "";
  else if (g.phase === "suit") txt = g.awaitingSuit === g.you ? "Pick your suit!" : g.players[g.awaitingSuit].name + " is picking a suit…";
  else if (myTurn) {
    st.classList.add("your");
    if (g.pending.type === "two") txt = "Stack a 2 or tap PICK UP +" + g.pending.count;
    else if (g.pending.type === "black") txt = "Black Jack! Stack a black Jack, red Jack cancels, or tap PICK UP +" + g.pending.count;
    else if (g.pending.type === "skip") {
      const n8 = g.pending.count;
      if (!g.playable.length) txt = "8! Miss a turn — tap MISS TURN";
      else if (n8 > 1) txt = "8×" + n8 + "! Play an 8 to pass on, or tap MISS TURN";
      else txt = "8! Play an 8 to pass it on — or tap MISS TURN";
    }
    else if (g.playable.length === 0) txt = "Your turn · nothing fits · PICK UP";
    else if (selected.length && !selectionLegal()) txt = "Doesn't match · pick a glowing card";
    else txt = "Your turn";
  } else { txt = g.players[g.turn].name + "'s turn…"; if (g.pending && g.pending.type === "skip" && g.pending.count > 0) txt = g.pending.count > 1 ? g.players[g.turn].name + " faces " + g.pending.count + " misses…" : g.players[g.turn].name + " faces an 8…"; }
  if (!myTurn) st.classList.remove("your");
  st.textContent = txt;
  if (vulnMe && g.settings.lastCardPenalty && g.phase !== "over") st.textContent = (myTurn ? "" : txt + " · ") + "Call LAST CARD before your turn comes back!";
  else if (catchable.length && g.settings.lastCardPenalty) st.textContent = txt + " · " + g.players[catchable[0].idx].name + " hasn't called LAST CARD yet";
  st.classList.toggle("turnAura", !!(myTurn && g.phase !== "over"));
  // turn4 (Gavin, 27 Dec 2026): always say whose turn it is, even when the status line gives instructions
  // aura5: slight green aura round the local player's own hand at the bottom while it is their turn
  const handEl = document.getElementById("hand");
  if (handEl) {
    const heldIdx = landHold && turnShown != null ? turnShown : (g.phase === "suit" ? g.awaitingSuit : g.turn);
    handEl.classList.toggle("myTurnAura", !!g && g.phase !== "over" && heldIdx === g.you);
  }
  if (landHold && statusShown) {
    st.textContent = statusShown.text;
    st.classList.toggle("your", statusShown.your);
    st.classList.toggle("turnAura", statusShown.aura);
  } else {
    statusShown = { text: st.textContent, your: st.classList.contains("your"), aura: st.classList.contains("turnAura") };
    turnShown = g.phase === "suit" ? g.awaitingSuit : g.turn;
  }
  syncNudge();
  syncDefenceSheen();
}

function flash(text) {
  const f = $("flash"); f.textContent = text; f.classList.remove("hidden");
  f.style.animation = "none"; void f.offsetWidth; f.style.animation = "";
  clearTimeout(flash.t); flash.t = setTimeout(() => f.classList.add("hidden"), 2200);
}


function placeGhostSuit(ghost) {
  if (!ghost || ghost.classList.contains("hidden")) return;
  const felt = $("felt");
  if (!felt) return;
  const fr = felt.getBoundingClientRect();
  const h = ghost.offsetHeight || 150;
  // lower part of the table, close to the piles and the thumb, never over the player's hand
  let top = fr.bottom - h - 10;
  if (top < fr.top + 6) top = fr.top + 6;
  ghost.style.top = Math.round(top) + "px";
}

// ---- v23: readable card placement + who-did-what action callout (Gavin, 26 Dec 2026) ----
const PLACE_MS = 1250; // default; player/owner dial 1.0–1.5 s (BjLaps)
const PLACE_STEP_MS = 220;
const CALLOUT_MS = 1400;
let calloutTimer = null;
let actedIdx = null;
let actedTimer = null;
let pileAnimTimers = [];
function cardLabel(id) {
  if (!id) return "";
  const rank = id.slice(0, -1), suit = id.slice(-1);
  return rank + (SUIT_SYMBOLS[suit] || "");
}
function showActionCallout(text) {
  let el = $("actionCallout");
  if (!el) {
    el = document.createElement("div");
    el.id = "actionCallout";
    el.className = "actionCallout hidden";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.dataset.testid = "action-callout";
    ($("felt") || document.body).appendChild(el);
  }
  el.textContent = text;
  el.classList.remove("hidden");
  el.classList.remove("pop");
  void el.offsetWidth;
  el.classList.add("pop");
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => { el.classList.add("hidden"); el.classList.remove("pop"); }, CALLOUT_MS);
}
function markActed(idx) {
  actedIdx = idx;
  applyActed();
  clearTimeout(actedTimer);
  actedTimer = setTimeout(() => { actedIdx = null; applyActed(); }, CALLOUT_MS + 200);
}
function applyActed() {
  document.querySelectorAll("#opponents .opp").forEach((el) => {
    el.classList.toggle("acted", actedIdx != null && Number(el.dataset.idx) === actedIdx);
  });
  const st = $("status");
  if (st) st.classList.toggle("acted", !!(game && actedIdx != null && actedIdx === game.you));
}
function clearPileAnims() {
  pileAnimTimers.forEach((t) => clearTimeout(t));
  pileAnimTimers = [];
  document.querySelectorAll(".flyCard").forEach((el) => el.remove());
}
function flyCardToPile(id, fromIdx, suitOverride) {
  const top = $("topCard");
  if (!top) return;
  const tr = top.getBoundingClientRect();
  let sx = tr.left + tr.width / 2, sy = tr.top - 120;
  if (game && fromIdx === game.you) {
    const hr = $("hand").getBoundingClientRect();
    sx = hr.left + hr.width / 2; sy = hr.top - 20;
  } else {
    const opp = document.querySelector('#opponents .opp[data-idx="' + fromIdx + '"]');
    if (opp) { const o = opp.getBoundingClientRect(); sx = o.left + o.width / 2; sy = o.top + o.height / 2; }
  }
  const fly = document.createElement("div");
  const suit = suitOverride || id.slice(-1);
  fly.className = "card flyCard" + (suit === "H" || suit === "D" ? " red" : "");
  fly.innerHTML = cardHTML({ id, rank: id.slice(0, -1), suit });
  const w = top.offsetWidth || tr.width, h = top.offsetHeight || tr.height;
  const cx = tr.left + tr.width / 2, cy = tr.top + tr.height / 2;
  fly.style.width = w + "px";
  fly.style.height = h + "px";
  fly.style.left = (cx - w / 2) + "px";
  fly.style.top = (cy - h / 2) + "px";
  // keep the whole card on screen at the start, still coming from that player's direction
  sx = Math.max(w / 2 + 4, Math.min(window.innerWidth - w / 2 - 4, sx));
  sy = Math.max(h / 2 + 4, Math.min(window.innerHeight - h / 2 - 4, sy));
  const dx = sx - cx;
  const dy = sy - cy;
  fly.style.setProperty("--fx", dx.toFixed(1) + "px");
  fly.style.setProperty("--fy", dy.toFixed(1) + "px");
  fly.setAttribute("aria-hidden", "true");
  document.body.appendChild(fly);
  const ms = window.BjLaps ? window.BjLaps.glideMs() : PLACE_MS;
  fly.style.animationDuration = ms + "ms";
  pileAnimTimers.push(setTimeout(() => fly.remove(), ms + 80));
}
function animatePlacement(e, g) {
  const cards = (e.cards || []).slice();
  if (!cards.length) return;
  clearPileAnims();
  cards.forEach((id, k) => {
    const isLast = k === cards.length - 1;
    const suitOverride = isLast && id.slice(0, -1) === "A" && g.activeSuit ? g.activeSuit : null;
    const run = () => flyCardToPile(id, e.idx, suitOverride);
    if (k === 0) run();
    else pileAnimTimers.push(setTimeout(run, k * PLACE_STEP_MS));
  });
}
function playCalloutText(e, g) {
  const who = e.idx != null && g.players[e.idx] ? g.players[e.idx].name : "Player";
  const cards = e.cards || [];
  const labels = cards.map(cardLabel).join(" ");
  const rank = cards.length ? cards[0].slice(0, -1) : "";
  const pen = e.pending;
  if (rank === "2" && pen && pen.count) return who + " stacked " + labels + " (+" + pen.count + "!)";
  if (rank === "J" && pen && pen.type === "black" && pen.count) return who + " played Black Jack " + labels + " (+" + pen.count + "!)";
  if (rank === "8" && pen && pen.type === "skip" && pen.count > 1) {
    const n = g.players.length;
    const next = g.players[(e.idx + 1) % n];
    if (n === 2 && next) return who + " played " + labels + " · " + next.name + " misses " + pen.count + " turns";
    return who + " played " + labels + " · " + pen.count + " misses go round, not back to " + who;
  }
  return who + " played " + labels;
}

function aoaWinSound(g) {
  try {
    const pot = Math.round(Number(g.pot || (lobby && lobby.pot) || 0));
    const stake = Math.round(Number(g.entryStake || (lobby && (lobby.roundStake || lobby.entryStake)) || 500));
    const big = pot >= Math.max(1500, stake * 3) || (stakeRaiseSeen || 0) > 0 && pot >= stake * 2.5;
    if (big && AOA) AOA.playPair("jackpot", "football", { gain: 0.34, gain2: 0.30 });
    else if (AOA) AOA.playAlternate("bjWin", "bellWin", "tennis", { gain: 0.30 });
  } catch {}
}
function handleEvents(g) {
  const evs = (g.events || []).filter((e) => e.n > seenSeq);
  if (!seenSeq && evs.length) { seenSeq = g.seq; if (evs.some((e) => e.type === "deal")) { if (window.BjLaps && window.BjLaps.cfg.deal) window.BjLaps.dealSounds(21); else SFX.shuffle(); } return; }
  for (const e of evs) {
    seenSeq = Math.max(seenSeq, e.n);
    const who = e.idx != null && g.players[e.idx] ? g.players[e.idx].name : "";
    const lapVoiced = window.BjLaps ? window.BjLaps.onEvent(e, g) : false;
    if (e.type === "play") {
      if (e.idx === g.you && window.CardSfx) { /* own card already sounded on tap */ } else if (!(window.CardSfx && window.CardSfx.playCard())) SFX.slap();
      animatePlacement(e, g);
      showActionCallout(playCalloutText(e, g));
      markActed(e.idx);
      const cards = e.cards || [];
      const last = cards[cards.length - 1] || "";
      const rank = last.slice(0, -1);
      if (rank === "2" && e.pending) { flash("+" + e.pending.count); if (!lapVoiced) speak("Pick up " + e.pending.count + "!"); }
      if (rank === "J" && e.pending && e.pending.type === "black") { flash("BLACK JACK! +" + e.pending.count); if (window.BjLaps) window.BjLaps.softKnock(1); else SFX.siren(); if (!lapVoiced) speak("Pick up " + (e.pending.count === 7 ? "seven" : e.pending.count) + "!"); }
      if (rank === "8" && e.pending && e.pending.type === "skip") { flash(e.pending.count > 1 ? "MISS A GO ×" + e.pending.count : "MISS A GO!"); SFX.skip(); if (!lapVoiced) { const nn = g.players.length; const nx = g.players[(e.idx + 1) % nn]; speak(e.pending.count > 1 && nn === 2 && nx ? nx.name + " misses " + e.pending.count + " turns" : "Miss a turn!"); } }
    } else if (e.type === "cancel") { flash("CANCELLED!"); speak("Cancelled!"); }
    else if (e.type === "skip") { flash("SKIPPED!"); SFX.skip(); if (!lapVoiced) speak("Miss a turn!"); }
    else if (e.type === "miss") { flash("MISSED A GO!"); if (!lapVoiced && e.idx === g.you) speak("Missed a turn!"); showActionCallout((who || "Player") + " missed a go" + (e.left > 0 ? " · " + e.left + " more to miss" : "")); markActed(e.idx); }
    else if (e.type === "suit") { flash(SUIT_SYMBOLS[e.suit] + " " + SUIT_NAMES[e.suit].toUpperCase()); speak(SUIT_NAMES[e.suit] + "!"); showActionCallout((who || "Player") + " changed suit to " + SUIT_SYMBOLS[e.suit]); markActed(e.idx); }
    else if (e.type === "pickup") { if (e.idx === g.you && window.CardSfx) { /* own pick-up already sounded on tap */ } else if (!(window.CardSfx && window.CardSfx.pickup(e.count))) SFX.draw(); if ((e.stack || (e.count || 0) >= 2) && !lapVoiced) aoaPenalty(); if (e.stack >= 7) flash(who + " +" + e.count); showActionCallout((who || "Player") + " picked up " + e.count); markActed(e.idx); }
    else if (e.type === "lastcard") { flash("LAST CARD!"); if (!lapVoiced) speak("Last card!"); if (!window.BjLaps) SFX.tick(); }
    else if (e.type === "caught") { const msg = e.stacked ? "NO LAST CARD — PICK UP " + e.drew : "NO LAST CARD! +2"; flash(msg); if (!window.BjLaps) SFX.tick(); if (!lapVoiced) speak(e.stacked ? "No Last Card! Pick up " + e.drew + "!" : "No Last Card! Pick up two!"); showActionCallout((who || "Player") + (e.stacked ? " didn't call Last Card · picked up " + e.drew : " didn't call Last Card · picked up 2")); }
    else if (e.type === "win") { SFX.win(); speak(e.idx === g.you ? "You win!" : who + " wins!"); aoaWinSound(g); }
    else if (e.type === "reshuffle") { if (!(window.BjLaps && window.BjLaps.cfg.deal)) SFX.shuffle(); }
    else if (e.type === "deal") { if (!(window.BjLaps && window.BjLaps.cfg.deal)) SFX.shuffle(); selected = []; handOrder = []; lastTop = null; landHold = null; clearTimeout(landTimer); aoaPlay("bell", { gain: 0.26 }); }
  }
}

// ---------------- optional mic shout ----------------
let recog = null;
function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!prefs.mic) { if (recog) { try { recog.stop(); } catch {} recog = null; } $("micNote").textContent = ""; return; }
  if (!SR) { $("micNote").textContent = "Mic shout isn't supported in this browser — the big buttons always work."; return; }
  if (recog) return;
  try {
    recog = new SR(); recog.lang = "en-GB"; recog.continuous = true; recog.interimResults = false;
    recog.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript.toLowerCase();
        if (/last card/.test(t)) send({ type: "lastcard" });
        if (game && game.phase === "suit" && game.awaitingSuit === game.you) {
          for (const s of SUITS) if (t.includes(SUIT_NAMES[s].toLowerCase())) send({ type: "suit", suit: s });
        }
        if (/pick up|draw/.test(t) && game && game.canPlay) send({ type: "pickup" });
      }
    };
    recog.onend = () => { if (prefs.mic && recog) { try { recog.start(); } catch {} } };
    recog.start();
    $("micNote").textContent = "Listening for “Last card!” and suit names.";
  } catch { $("micNote").textContent = "Mic couldn't start — the big buttons always work."; }
}

// ---------------- settings UI ----------------
function openSettings() { $("settings").classList.remove("hidden"); }
function closeSettings() { $("settings").classList.add("hidden"); }
$("gear").onclick = openSettings; $("gearL").onclick = openSettings; $("setClose").onclick = closeSettings;
function applyFeel() {
  document.documentElement.style.setProperty("--peek", Math.max(64, Math.min(120, Number(prefs.peek) || 86)) + "px");
}
function syncPrefUI() {
  $("optFlick").value = prefs.flick; $("optPeek").value = prefs.peek;
  $("flickVal").textContent = prefs.flick + "%"; $("peekVal").textContent = prefs.peek + "px";
  applyFeel();
  if ($("optHints")) $("optHints").checked = prefs.hints !== false;
  $("optSound").checked = prefs.sound; $("optVol").value = prefs.vol; $("optVoice").checked = prefs.voice; $("optMic").checked = prefs.mic; $("optHap").checked = prefs.haptic;
  const icon = prefs.sound ? "🔊" : "🔇"; $("spk").textContent = icon; $("spkL").textContent = icon;
}
$("optSound").onchange = (e) => { prefs.sound = e.target.checked; savePrefs(); syncPrefUI(); };
$("optVol").oninput = (e) => { prefs.vol = Number(e.target.value); savePrefs(); };
$("optVoice").onchange = (e) => { prefs.voice = e.target.checked; savePrefs(); };
$("optMic").onchange = (e) => { prefs.mic = e.target.checked; savePrefs(); setupMic(); };
$("optHap").onchange = (e) => { prefs.haptic = e.target.checked; savePrefs(); };
if ($("optHints")) $("optHints").onchange = (e) => {
  prefs.hints = !!e.target.checked;
  savePrefs();
  if (!hintsOn()) clearPossibilities();
  else if (hintStage >= 2) applyPossibilities();
};
$("optFlick").oninput = (e) => { prefs.flick = Number(e.target.value); $("flickVal").textContent = prefs.flick + "%"; savePrefs(); };
$("optPeek").oninput = (e) => { prefs.peek = Number(e.target.value); $("peekVal").textContent = prefs.peek + "px"; savePrefs(); applyFeel(); };
function toggleSound() { prefs.sound = !prefs.sound; savePrefs(); syncPrefUI(); }
$("spk").onclick = toggleSound; $("spkL").onclick = toggleSound;
function fillOwner(s) {
  $("pinRow").classList.add("hidden"); $("ownerPanel").classList.remove("hidden");
  $("ownTv").checked = !!s.tvOnly; $("ownBots").value = s.botCount; $("ownStart").value = s.startingCards; $("ownLast").checked = !!s.lastCardPenalty;
  if ($("ownStake")) $("ownStake").value = String(s.entryStake || 500);
  if ($("ownPace")) { $("ownPace").value = String(s.botTurnMs || 5000); paintPace(); }
  if ($("ownAutoSort")) $("ownAutoSort").checked = s.autoSortOn !== false;
  if ($("ownAutoSortPct")) $("ownAutoSortPct").value = String(s.autoSortPct ?? 10);
  if ($("ownAutoSortAt")) $("ownAutoSortAt").value = String(s.autoSortAt ?? 12);
}
function paintPace() { const el = $("ownPace"); if (el && $("ownPaceVal")) $("ownPaceVal").textContent = (Number(el.value) / 1000).toFixed(2).replace(/0$/, "") + "s"; }
if ($("ownPace")) $("ownPace").oninput = paintPace;
$("pinIn").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); $("pinBtn").click(); }
});
$("pinBtn").onclick = () => {
  ownerPin = $("pinIn").value.trim();
  if (roomCode) send({ type: "ownerGet", pin: ownerPin });
  if (!roomCode) { // not in a room yet: join nothing, just check locally
    if (ownerPin === "4444") { fillOwner({ tvOnly: false, botCount: 2, startingCards: 7, lastCardPenalty: true, entryStake: 500, botTurnMs: 5000 }); try { localStorage.setItem("aoa_owner_phone_v1", "true"); } catch {} }
    else $("ownNote").textContent = "Wrong PIN";
  }
};
$("ownSave").onclick = () => {
  const settings = { tvOnly: $("ownTv").checked, botCount: Number($("ownBots").value), startingCards: Number($("ownStart").value), lastCardPenalty: $("ownLast").checked, entryStake: Number($("ownStake") ? $("ownStake").value : 500), botTurnMs: Number($("ownPace") ? $("ownPace").value : 5000), autoSortOn: $("ownAutoSort") ? $("ownAutoSort").checked : true, autoSortPct: Number($("ownAutoSortPct") ? $("ownAutoSortPct").value : 10), autoSortAt: Number($("ownAutoSortAt") ? $("ownAutoSortAt").value : 12) };
  try { localStorage.setItem("ubj.ownerSettings.v1", JSON.stringify(settings)); } catch {}
  if (roomCode) send({ type: "owner", pin: ownerPin || "4444", settings });
  else $("ownNote").textContent = "Saved ✓ (applies from your next game)";
  try { localStorage.setItem("aoa_owner_phone_v1", "true"); } catch {}
};

// In-game join QR / text link (JS47): this table's current room, or the Hub if not at a table.
window.__aoaJoinLink = () => (roomCode ? { url: location.origin + "/play?room=" + roomCode, inRoom: true } : { url: "", inRoom: false });

// ---------------- boot ----------------
syncPrefUI();
updateSortBtn();
if (prefs.mic) setupMic();
window.addEventListener("resize", () => { if (game) layoutHand(); });
window.addEventListener("aoa-welcome-done", () => render());

const roomParam = (qs.get("room") || "").toUpperCase();
if (roomParam) $("codeIn").value = roomParam;
connect(() => {
  const saved = loadSeatFor(roomParam);
  if (saved && saved.token && (!roomParam || String(saved.code).toUpperCase() === roomParam)) {
    rejoinFallback = { roomParam: roomParam || null };
    send({ type: "rejoin", code: saved.code, token: saved.token, playerId: saved.playerId || saved.id, name: saved.name || myName() });
    return;
  }
  if (DEMO) { startQuick(); return; }
  if (roomParam) {
    const go = () => send(joinMsg("join", { code: roomParam }));
    if (document.getElementById("aoaWelcome")) window.addEventListener("aoa-welcome-done", go, { once: true });
    else go();
  }
});
render();

// test hooks
window.__ubj = { get game() { return game; }, get lobby() { return lobby; }, get selected() { return selected.slice(); }, get order() { return handOrder.slice(); }, get aceSuit() { return chosenAceSuit(); }, get scrollX() { return scrollX; }, get wheelPos() { return wheelPos; }, get org() { return org ? { id: org.id, gap: org.gap, sticky: org.sticky } : null; }, get maxScroll() { return maxScroll; }, get sortMode() { return sortMode; }, dropLeft: () => dropSelectedLeft(), arrangeHand: (ids) => { if (!Array.isArray(ids) || ids.length !== handOrder.length || ids.some((x) => !handOrder.includes(x))) return false; handOrder = ids.slice(); sortMode = "custom"; selected = []; leftPack = false; updateSortBtn(); layoutHand(); return true; }, select: (ids) => { selected = ids.slice(); layoutHand(); updateControls(); } };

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


// ---- turn4: persistent "whose turn" label (phone) ----
function paintTurnWho(g, heldTurn) {
  let el = document.getElementById("turnWho");
  if (!el) {
    el = document.createElement("div");
    el.id = "turnWho";
    el.className = "turnWho";
    el.setAttribute("data-testid", "turn-who");
    const opp = document.getElementById("opponents");
    if (opp && opp.parentNode) opp.parentNode.insertBefore(el, opp.nextSibling);
    else document.body.appendChild(el);
  }
  let txt = "", mine = false;
  if (!g || g.phase === "over") txt = "";
  else {
    let idx = g.phase === "suit" ? g.awaitingSuit : g.turn;
    if (heldTurn != null) idx = heldTurn;
    mine = idx === g.you;
    const nm = g.players[idx] ? g.players[idx].name : "Player";
    txt = (mine ? "Your turn" : nm + "’s turn") + (g.phase === "suit" ? " · picking a suit" : "");
  }
  el.textContent = txt;
  el.classList.toggle("hidden", !txt);
  el.classList.toggle("mine", mine);
}
