import { mountTraffic } from "./aoaTrafficRelay.js"; // anonymous Players & Traffic relay (JS47)
// UK Black Jack — local phone-first server (Arcades on Acid, JS47). Express + ws rooms.
import express from "express";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { installVenueWs } from "./aoaVenueSide.js";
import { qrSvgPath } from "../shared/qr.js";
import { aoaHouseReport } from "./aoaHouseBank.js"; // House Bank reporter (JS47)
import {
  makeDeck, createGame, deal, playCards, pickUp, missTurn, chooseSuit, callLastCard, catchLastCard, botAction,
  viewFor, cleanName, nameAllowed, isReservedName, clampSettings, DEFAULT_SETTINGS,
  BOT_NAMES, BOT_AVATARS, PLAYER_AVATARS, SUITS,
  cleanStake, potFor, autoSortCost, convertSeatToBot, tvView,
} from "../shared/engine.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 4790;
const OWNER_PIN = "4444";
const rooms = new Map();
let ownerSettings = { ...DEFAULT_SETTINGS };
let uid = 1;

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === "IPv4" && !n.internal) out.push(n.address);
  return out;
}
function newCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(""); } while (rooms.has(c));
  return c;
}
function makeRoom(hostName) {
  const code = newCode();
  const room = { code, players: [], game: null, phase: "lobby", hostId: null, settings: { ...ownerSettings }, timers: [], created: Date.now(), log: [], tvs: new Set(), tvHosted: false, roundNo: 0, roundId: null, roundStake: null, pot: 0 };
  rooms.set(code, room);
  return room;
}
function clearTimers(room) { for (const t of room.timers) clearTimeout(t); room.timers = []; }
// AOA SOLO PAUSE (OLL-553, JS47): while a Quick Play table is paused from the pause menu, a timer that falls due waits and runs on resume.
function later(room, ms, fn) { const due = Date.now() + ms; const t = setTimeout(function tick() { if (room.aoaPaused) { (room.aoaHeld || (room.aoaHeld = [])).push({ fn, left: Math.max(0, due - Date.now()) }); return; } try { fn(); } catch (e) { console.error(e); } }, ms); room.timers.push(t); return t; }
function aoaSetPaused(room, on) { if (on) { room.aoaPaused = true; return; } if (!room.aoaPaused) return; room.aoaPaused = false; const held = room.aoaHeld || []; room.aoaHeld = []; for (const h of held) later(room, h.left, h.fn); }

function addHuman(room, name, owner) {
  const p = { id: "u" + uid++, name, owner: !!owner, isBot: false, avatar: PLAYER_AVATARS[room.players.length % PLAYER_AVATARS.length], ws: null, connected: true, token: Math.random().toString(36).slice(2) };
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  return p;
}
function fillBots(room, count) {
  const names = BOT_NAMES.filter((n) => !isReservedName(n));
  let k = 0;
  while (room.players.filter((p) => p.isBot).length < count && room.players.length < 7) {
    const nm = names[k % names.length]; k++;
    if (room.players.some((p) => p.name === nm)) continue;
    room.players.push({ id: "b" + uid++, name: nm, isBot: true, avatar: BOT_AVATARS[(k - 1) % BOT_AVATARS.length], connected: true });
  }
}

function beginEconomy(room) {
  room.roundNo = (room.roundNo || 0) + 1;
  room.roundId = room.code + "-r" + room.roundNo + "-" + Date.now().toString(36);
  room.roundStake = cleanStake(room.settings.entryStake);
  room.pot = potFor(room.roundStake, room.players.length);
  room.autoSortPaid = {};
  if (room.game) {
    room.game.roundId = room.roundId;
    room.game.entryStake = room.roundStake;
    room.game.pot = room.pot;
  }
}

function startRound(room) {
  clearTimers(room);
  const seats = room.players.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot, avatar: p.avatar }));
  const fresh = !room.game || room.game.phase === "over" || room.phase !== "play";
  if (fresh) {
    room.game = createGame({ players: seats, settings: room.settings });
    beginEconomy(room);
  }
  room.phase = "play";
  broadcast(room);
  scheduleBots(room);
}

function scheduleBots(room) {
  const g = room.game;
  if (!g || g.phase === "over") { if (g && g.phase === "over") room.phase = "over"; broadcast(room); return; }
  const idx = g.phase === "suit" ? g.awaitingSuit : g.turn;
  const seat = room.players[idx];
  if (!seat) return;
  if (seat.isBot || !seat.connected) {
    // v25: default 5s between opponent/bot turns so each play lands cleanly and players can read who played what.
    // Owner PIN dial "Opponent turn speed" (1.5s-8s) lives in room.settings.botTurnMs and applies from the next bot move.
    // UBJ_BOT_TURN_MS is a fast override for automated tests only.
    const testMs = Number(process.env.UBJ_BOT_TURN_MS);
    const dialMs = Number(room.settings && room.settings.botTurnMs) || 5000;
    const botMs = Number.isFinite(testMs) && testMs > 0 ? testMs : Math.max(1500, Math.min(8000, dialMs));
    later(room, botMs, () => {
      if (room.game !== g || g.phase === "over") return;
      const i = g.phase === "suit" ? g.awaitingSuit : g.turn;
      if (i !== idx) return scheduleBots(room);
      const p = g.players[i];
      if (p.hand.length <= 4) callLastCard(g, i); // bots remember to shout Last Card
      const a = botAction(g, i);
      if (a.type === "suit") chooseSuit(g, i, a.suit);
      else if (a.type === "pickup") pickUp(g, i);
      else if (a.type === "miss") missTurn(g, i);
      else playCards(g, i, a.ids);
      broadcast(room);
      scheduleBots(room);
    });
  } else {
    // human turn timeout: auto pick up / auto suit so the table never stalls
    const secs = g.settings.turnSeconds || 30;
    later(room, secs * 1000, () => {
      if (room.game !== g || g.phase === "over") return;
      const i = g.phase === "suit" ? g.awaitingSuit : g.turn;
      if (i !== idx) return;
      if (g.phase === "suit") chooseSuit(g, i, botAction(g, i).suit);
      else if (g.pending.type === "skip") missTurn(g, i); // timed out facing an 8: miss the go, no card drawn
      else pickUp(g, i);
      broadcast(room);
      scheduleBots(room);
    });
  }
}

function lobbyView(room, p) {
  const stake = room.phase === "lobby" ? cleanStake(room.settings.entryStake) : (room.roundStake || cleanStake(room.settings.entryStake));
  const seats = room.players.length;
  return {
    code: room.code, phase: room.phase, hostId: room.hostId, you: p ? p.id : null,
    settings: room.settings,
    entryStake: stake,
    pot: room.phase === "lobby" ? potFor(stake, Math.max(seats, 1)) : (room.pot || 0),
    roundId: room.roundId,
    roundStake: room.roundStake,
    tvHosted: !!room.tvHosted,
    midJoinWait: room.midJoinWait !== false,
    waiting: (room.waiters || []).map((w) => ({ name: w.name })),
    stakeRaise: room.stakeRaise || 0,
    players: room.players.map((q) => ({ id: q.id, name: q.name, avatar: q.avatar, isBot: q.isBot, connected: q.connected })),
  };
}
function tvPayload(room) {
  const lobby = lobbyView(room, null);
  const out = { type: "tv", lobby, joinPath: "/play?room=" + room.code };
  if (room.game) out.game = tvView(room.game);
  if (out.game) {
    out.game.pot = room.pot;
    out.game.entryStake = room.roundStake;
    out.game.roundId = room.roundId;
  }
  return out;
}
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
// HOUSE BANK (JS47): when a round ends, report the humans' stakes and what humans were paid.
// House side = the House Players (bots). Human winner: staked = humans' stakes + human auto-sort fees, paid out = the pot.
// House Player winner: paid out = 0. Rounds with no human at the table are not counted.
function hbRoundOver(room) {
  const g = room && room.game;
  if (!g || g.phase !== "over" || g.winner == null || !room.roundId || room.hbReported === room.roundId) return;
  room.hbReported = room.roundId;
  const stake = Math.round(Number(room.roundStake) || 0);
  const humans = room.players.filter((p) => !p.isBot);
  if (!humans.length) return;
  const paid = room.autoSortPaid || {};
  let staked = stake * humans.length;
  for (const p of humans) staked += Math.round(Number(paid[p.id]) || 0);
  const w = g.players[g.winner];
  const pot = Math.round(Number(room.pot) || 0);
  const payout = w && !w.isBot ? pot : 0;
  aoaHouseReport("blackjack", room.code, staked, payout);
}
// Waiting screen (item 8, JS47): mid-game joiners wait here until the current game ends, then sit down for the next one.
function seatWaiters(room) {
  if (!room.waiters || !room.waiters.length) return;
  if (room.phase === "play" && room.game && room.game.phase !== "over") return;
  const list = room.waiters.splice(0);
  for (const w of list) {
    if (!w.ws || w.ws.readyState !== 1) continue;
    if (room.players.filter((q) => !q.isBot).length >= 7) { send(w.ws, { type: "error", message: "Room is full" }); continue; }
    let name = w.name;
    if (room.players.some((q) => q.name.toLowerCase() === name.toLowerCase())) name = name.slice(0, 14) + " " + (room.players.length + 1);
    const me = addHuman(room, name, w.owner); me.ws = w.ws;
    w.ws.aoaRoom = room; w.ws.aoaMe = me;
    send(w.ws, { type: "joined", code: room.code, token: me.token, id: me.id, name: me.name });
  }
}
function broadcast(room) {
  try { hbRoundOver(room); } catch {}
  seatWaiters(room);
  if (room.waiters) for (const w of room.waiters) send(w.ws, { type: "aoaWaiting", code: room.code, players: room.players.map((q) => ({ name: q.name, avatar: q.avatar, isBot: q.isBot })) });
  room.players.forEach((p) => {
    if (!p.ws) return;
    const msg = { type: "state", lobby: lobbyView(room, p) };
    if (room.game) {
      const gi = room.game.players.findIndex((q) => q.id === p.id);
      msg.game = viewFor(room.game, gi);
      if (msg.game) {
        msg.game.pot = room.pot;
        msg.game.entryStake = room.roundStake;
        msg.game.roundId = room.roundId;
        msg.game.winnerId = room.game.winner == null ? null : room.game.players[room.game.winner].id;
      }
    }
    send(p.ws, msg);
  });
  if (room.tvs) for (const tv of room.tvs) send(tv, tvPayload(room));
}

function humansLeft(room) {
  return room.players.filter((p) => !p.isBot);
}
function nextBotIdentity(room) {
  const names = BOT_NAMES.filter((n) => !isReservedName(n) && !room.players.some((p) => p.name === n));
  const nm = names[0] || "House Bot";
  const av = BOT_AVATARS[BOT_NAMES.indexOf(nm) % BOT_AVATARS.length] || "🤖";
  return { nm, av };
}
function dropRoom(room) {
  clearTimers(room);
  if (room.tvs) for (const tv of room.tvs) send(tv, { type: "roomGone" });
  rooms.delete(room.code);
}
function vacateSeat(room, p) {
  const others = room.players.filter((q) => q !== p && !q.isBot);
  if (room.phase === "lobby" || !room.game) {
    room.players = room.players.filter((q) => q !== p);
    if (room.hostId === p.id) room.hostId = (room.players.find((q) => !q.isBot) || {}).id || null;
    if (!humansLeft(room).length && !(room.tvs && room.tvs.size)) { dropRoom(room); return; }
    broadcast(room);
    return;
  }
  if (!others.length) { dropRoom(room); return; }
  const { nm, av } = nextBotIdentity(room);
  p.isBot = true; p.connected = true; p.ws = null; p.name = nm; p.avatar = av; p.owner = false;
  const gi = room.game.players.findIndex((q) => q.id === p.id);
  if (gi >= 0) convertSeatToBot(room.game, gi, nm, av);
  if (room.hostId === p.id) room.hostId = others[0].id;
  clearTimers(room);
  broadcast(room);
  if (room.game.phase !== "over") scheduleBots(room);
}

function rigDemo(room, kind) {
  const g = room.game;
  const C = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });
  const me = g.players.findIndex((p) => !p.isBot);
  if (kind === "wait") {
    // opponent's turn, bots frozen: for checking hand reordering while others play
    g.players.forEach((p, i) => { p.hand = (i === me ? ["7H", "7C", "KD", "3S", "9C", "AH", "2S", "QS", "4D", "10C", "6H"] : ["5H", "6D", "8C", "QS", "10H", "KC", "2D"]).map(C); });
    g.discard = [C("7D")]; g.activeSuit = "D"; g.turn = (me + 1) % g.players.length; g.phase = "play";
    g.pending = { type: null, count: 0 }; g.vulnerable = [];
    const usedW = new Set(["7D", ...g.players.flatMap((p) => p.hand.map((c) => c.id))]);
    g.draw = makeDeck().filter((c) => !usedW.has(c.id));
    return;
  }
  if (kind === "four" || kind === "twelve") {
    const handsN = kind === "four"
      ? [["3S", "QC", "9H", "KD"], ["5H", "6D", "8C", "QS", "10H"], ["4C", "4D", "KS", "9S", "JH", "3D", "6S"]]
      : [["3S", "QC", "9H", "KD", "5C", "6H", "10S", "JD", "2H", "4S", "KS", "7C", "9D"], ["5H", "6D", "8C", "QS", "10H"], ["4C", "4D", "9S", "JH", "3D", "6S"]];
    g.players.forEach((p, i) => { p.hand = (handsN[i] || handsN[handsN.length - 1]).map(C); });
    g.discard = [C("7D")]; g.activeSuit = "D"; g.phase = "play"; g.vulnerable = [];
    g.pending = { type: null, count: 0 }; g.turn = me;
    const usedN = new Set(["7D", ...g.players.flatMap((p) => p.hand.map((c) => c.id))]);
    g.draw = makeDeck().filter((c) => !usedN.has(c.id));
    return;
  }
  if (kind === "eight" || kind === "eightme") {
    // counter-8 checks: "eight" = you drop an 8 and Madge (holding 8C) faces it; "eightme" = Madge drops an 8 on you.
    const mine = kind === "eight" ? ["8D", "7H", "KC", "3S", "9C", "QS", "4D"] : ["8S", "7H", "KC", "3S", "9C", "QS", "4D"];
    const hands8 = [mine, ["8C", "6D", "QS", "10H", "5H"], ["4C", "4D", "KS", "9H", "JH", "3D", "6S"]];
    g.players.forEach((p, i) => { p.hand = (hands8[i] || hands8[hands8.length - 1]).map(C); });
    g.discard = [C("7D")]; g.activeSuit = "D"; g.phase = "play"; g.vulnerable = [];
    g.pending = { type: null, count: 0 };
    if (kind === "eightme") { g.discard.push(C("8D")); g.pending = { type: "skip", count: 1 }; }
    g.turn = me;
    const used8 = new Set([...g.discard.map((c) => c.id), ...g.players.flatMap((p) => p.hand.map((c) => c.id))]);
    g.draw = makeDeck().filter((c) => !used8.has(c.id));
    return;
  }
  const hands = kind === "ace"
    ? [["AH", "7H", "7C", "KD", "3S", "9C", "2S"], ["5H", "6D", "8C", "QS", "10H"], ["4C", "4D", "KS", "9H", "JH", "3D", "6S", "8S"]]
    : [["7H", "7C", "7S", "KD", "3S", "9C", "AH", "2S"], ["5H", "6D", "8C", "QS", "10H"], ["4C", "4D", "KS", "9H", "JH", "3D", "6S", "8S"]];
  g.players.forEach((p, i) => { p.hand = (hands[i] || hands[hands.length - 1]).map(C); });
  if (me !== 0) { /* keep human first */ }
  g.discard = [C("7D")];
  g.activeSuit = "D";
  g.turn = me;
  g.phase = "play";
  g.pending = { type: null, count: 0 };
  g.vulnerable = [];
  const used = new Set(["7D", ...g.players.flatMap((p) => p.hand.map((c) => c.id))]);
  g.draw = [];
  for (const s of ["S", "H", "D", "C"]) for (const r of ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]) if (!used.has(r + s)) g.draw.push(C(r + s));
}

const app = express();
// 1-tap "Save to Contacts" card (vCard 3.0, CRLF line endings for iOS Contacts). Public Hub link only (JS47).
const AOA_VCARD = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "N:;Arcades on Acid — Thrybergh Blackjack;;;",
  "FN:Arcades on Acid — Thrybergh Blackjack",
  "ORG:Arcades on Acid",
  "URL:https://arcades-on-acid-hub.onrender.com/?game=blackjack",
  "NOTE:Thrybergh Blackjack & free pub arcade games — tap the link to pick your game! (JS47)",
  "END:VCARD",
  ""
].join("\r\n");
app.get("/arcades-on-acid.vcf", (_req, res) => {
  res.setHeader("Content-Type", "text/vcard; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="arcades-on-acid.vcf"');
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(AOA_VCARD);
});

app.use(express.static(path.join(ROOT, "public")));
app.use("/shared", express.static(path.join(ROOT, "shared")));
app.get("/", (_q, res) => res.redirect(302, "/play"));
app.get("/play", (_q, res) => res.sendFile(path.join(ROOT, "public", "play.html")));
app.get("/tv", (_q, res) => res.sendFile(path.join(ROOT, "public", "tv.html")));
// PLAYERS & TRAFFIC (JS47): light anonymous room snapshot; counts only, no names or wallet ids.
{
  const pmSeen = new Map();
  mountTraffic(app, "blackjack", () => [...rooms.values()].map((room) => {
    const k = pmSeen.get(room.code) || { finished: 0, st: "" };
    if (room.phase === "over" && k.st !== "over") k.finished++;
    k.st = room.phase; pmSeen.set(room.code, k);
    const humans = room.players.filter((p) => !p.isBot && p.connected !== false).length;
    return { code: room.code, players: humans, tvs: room.tvs ? room.tvs.size : 0, started: room.roundNo || 0, finished: Math.max(0, (room.roundNo || 0) - (room.phase === "over" || room.phase === "lobby" ? 0 : 1)), state: room.phase === "play" ? "playing" : "idle", venue: room.venueName || room.venue || "" };
  }));
}


// Hello TV (item 10 fold-in, JS47): public list of room codes currently open, for the Hub "Live TV game on right now" shortcut.
app.get("/api/live-tv", (_req, res) => {
  let codes = [];
  try { codes = [...rooms.keys()].map(String); } catch { codes = []; }
  res.set("Cache-Control", "no-store").json({ rooms: codes });
});
app.get("/api/info", (_q, res) => res.json({ game: "UK Black Jack", credit: "JS47", lan: lanAddresses(), rooms: rooms.size }));
app.get("/qr.svg", (req, res) => {
  const text = String(req.query.text || "").slice(0, 200);
  if (!text) return res.status(400).send("missing text");
  const { size, d } = qrSvgPath(text);
  res.type("image/svg+xml").set("Cache-Control", "no-store").send('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + " " + size + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>');
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });

wss.on("connection", (ws) => {
  let room = null, me = null;
  const err = (m) => send(ws, { type: "error", message: m });
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(String(raw)); } catch { return; }
    if (!me && ws.aoaMe) { room = ws.aoaRoom; me = ws.aoaMe; }
    if (ws.aoaWaitingRoom && m.type === "leave") { const wr = ws.aoaWaitingRoom; wr.waiters = (wr.waiters || []).filter((w) => w.ws !== ws); ws.aoaWaitingRoom = null; }
    const owner = m.owner === true || m.pin === OWNER_PIN;
    if (m.type === "tvHost" || m.type === "tvWatch") {
      ws.isTv = true;
      if (m.type === "tvWatch") {
        const r = rooms.get(String(m.code || "").toUpperCase().trim());
        if (!r) { send(ws, { type: "tvMissing" }); return; }
        if (ws.tvRoom && ws.tvRoom !== r) ws.tvRoom.tvs.delete(ws);
        r.tvs.add(ws); ws.tvRoom = r;
        send(ws, tvPayload(r));
        return;
      }
      const r = makeRoom("TV");
      r.tvHosted = true;
      r.tvs.add(ws); ws.tvRoom = r;
      send(ws, Object.assign(tvPayload(r), { type: "tv", created: true }));
      return;
    }
    if (m.type === "quick" || m.type === "create" || m.type === "join" || m.type === "rejoin") {
      let name = cleanName(m.name) || "Player";
      if (!nameAllowed(name, owner)) return err("Plain \u201CGav\u201D / \u201CGavin\u201D is reserved for the owner. Add something, like \u201CGav B\u201D.");
      if (m.type === "rejoin") {
        const r = rooms.get(String(m.code || "").toUpperCase());
        const p = r && r.players.find((q) => !q.isBot && (q.token === m.token || (m.playerId && q.id === m.playerId && q.token === m.token)));
        if (!p) return send(ws, { type: "rejoinFailed" });
        if (p.ws && p.ws !== ws) { try { p.ws.close(); } catch {} }
        room = r; me = p; p.ws = ws; p.connected = true;
        send(ws, { type: "joined", code: room.code, token: p.token, id: p.id, name: p.name, rejoined: true });
        broadcast(room);
        if (room.game && room.game.phase !== "over") { clearTimers(room); scheduleBots(room); }
        return;
      }
      if (m.type === "join") {
        const r = rooms.get(String(m.code || "").toUpperCase().trim());
        if (!r) return err("No room with that code");
        // In-game join QR (JS47): a friend scanning a player's QR mid-game joins this same table.
        // They take over a house bot's seat and its cards, so the hand carries on undisturbed. With no bot left,
        // they sit down straight away and are dealt in from the next hand.
        if (r.phase !== "lobby") {
          if (r.midJoinWait !== false) {
            if (r.players.filter((p) => !p.isBot).length + (r.waiters || []).length >= 7) return err("Room is full");
            r.waiters = r.waiters || [];
            r.waiters.push({ ws, name, owner: !!owner });
            ws.aoaWaitingRoom = r;
            send(ws, { type: "aoaWaiting", code: r.code, players: r.players.map((q) => ({ name: q.name, avatar: q.avatar, isBot: q.isBot })) });
            return;
          }
          if (r.players.filter((p) => !p.isBot).length >= 7) return err("Room is full");
          if (r.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) name = name.slice(0, 14) + " " + (r.players.length + 1);
          const bot = r.game && r.game.phase !== "over" ? r.players.find((p) => p.isBot) : null;
          room = r;
          if (bot) {
            const gi = r.game.players.findIndex((q) => q.id === bot.id);
            me = bot; bot.isBot = false; bot.name = name; bot.owner = !!owner; bot.connected = true; bot.ws = ws;
            bot.avatar = PLAYER_AVATARS[r.players.indexOf(bot) % PLAYER_AVATARS.length];
            bot.token = Math.random().toString(36).slice(2);
            if (gi >= 0) { const gp = r.game.players[gi]; gp.isBot = false; gp.name = name; gp.avatar = bot.avatar; gp.connected = true; }
          } else {
            if (r.players.length >= 7) return err("Room is full");
            me = addHuman(r, name, owner); me.ws = ws;
            if (r.game && r.game.phase !== "over") {
              // No house bot to take over: sit down with a fresh hand from the draw pile; the current turn is untouched.
              r.game.players.push({ id: me.id, name: me.name, isBot: false, avatar: me.avatar, hand: [], called: false, connected: true });
              const gp = r.game.players[r.game.players.length - 1];
              const n = Math.max(1, Math.min(r.game.settings.startingCards || 7, r.game.draw.length));
              for (let k = 0; k < n; k++) gp.hand.push(r.game.draw.pop());
            }
          }
          send(ws, { type: "joined", code: room.code, token: me.token, id: me.id });
          broadcast(room); return;
        }
        if (r.players.filter((p) => !p.isBot).length >= 7) return err("Room is full");
        if (r.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) name = name.slice(0, 14) + " " + (r.players.length + 1);
        room = r; me = addHuman(room, name, owner); me.ws = ws;
        send(ws, { type: "joined", code: room.code, token: me.token, id: me.id });
        broadcast(room); return;
      }
      room = makeRoom(name);
      if (owner && m.ownerSettings) { ownerSettings = clampSettings(m.ownerSettings, ownerSettings); room.settings = { ...ownerSettings }; }
      me = addHuman(room, name, owner); me.ws = ws;
      send(ws, { type: "joined", code: room.code, token: me.token, id: me.id });
      if (m.type === "quick") {
        fillBots(room, room.settings.botCount);
        startRound(room);
        if (m.demo) { clearTimers(room); rigDemo(room, m.demo); broadcast(room); }
      } else broadcast(room);
      return;
    }
    // Landlord controls from the pub telly (/tv). Only a TV socket attached to that table may use them (JS47).
    if (typeof m.type === "string" && m.type.startsWith("tv") && ws.isTv && ws.tvRoom && ["tvStart", "tvNewTable", "tvAddBot", "tvFillBots", "tvSetStake", "tvOwnerGet", "tvOwner"].includes(m.type)) {
      const tr = ws.tvRoom;
      if (m.type === "tvStart") {
        if (tr.phase === "lobby" && tr.players.length < 2) fillBots(tr, Math.max(1, tr.settings.botCount));
        else if (tr.phase === "lobby" && tr.players.filter((p) => p.isBot).length === 0 && tr.settings.botCount > 0) fillBots(tr, tr.settings.botCount);
        if (tr.players.length < 2) { fillBots(tr, 1); }
        if (tr.phase === "over") tr.game = null;
        if (tr.phase === "play" && tr.game && tr.game.phase !== "over") return; // already dealing
        startRound(tr); return;
      }
      if (m.type === "tvNewTable") {
        clearTimers(tr);
        tr.game = null;
        tr.phase = "lobby";
        tr.pot = 0;
        broadcast(tr); return;
      }
      if (m.type === "tvAddBot") {
        if (tr.phase !== "lobby") return;
        fillBots(tr, tr.players.filter((p) => p.isBot).length + 1); broadcast(tr); return;
      }
      if (m.type === "tvFillBots") {
        if (tr.phase !== "lobby") return;
        fillBots(tr, 6); broadcast(tr); return;
      }
      if (m.type === "tvSetStake") {
        if (tr.phase !== "lobby") return;
        const n = Math.round(Number(m.stake));
        if (!Number.isFinite(n) || n < 50 || n > 5000 || n % 50 !== 0) return;
        const prev = cleanStake(tr.settings.entryStake);
        tr.settings.entryStake = n;
        if (n > prev) tr.stakeRaise = (tr.stakeRaise || 0) + 1;
        broadcast(tr); return;
      }
      if (m.type === "tvOwnerGet" || m.type === "tvOwner") {
        if (m.pin !== OWNER_PIN) return err("Wrong PIN");
        if (m.type === "tvOwner") {
          const st = clampSettings(m.settings || {}, ownerSettings);
          ownerSettings = st;
          const keepStake = tr.settings.entryStake;
          tr.settings = { ...st };
          if (m.settings && "entryStake" in m.settings) tr.settings.entryStake = st.entryStake;
          else tr.settings.entryStake = keepStake;
        }
        send(ws, { type: "ownerOk", settings: tr.settings });
        broadcast(tr); return;
      }
      return;
    }
    if (!room || !me) return err("Join a room first");
    const g = room.game;
    const gi = g ? g.players.findIndex((q) => q.id === me.id) : -1;
    let r = { ok: true };
    switch (m.type) {
      case "autoSort": {
        const reply = (o) => send(ws, Object.assign({ type: "autoSortResult", req: m.req }, o));
        if (!g || gi < 0 || !(g.phase === "play" || g.phase === "suit")) return reply({ ok: false, reason: "nogame" });
        const st = clampSettings(room.settings || {});
        if (st.autoSortOn === false) return reply({ ok: false, reason: "off" });
        if (g.players[gi].hand.length < (st.autoSortAt ?? 12)) return reply({ ok: false, reason: "small" });
        const cost = autoSortCost(room.roundStake || st.entryStake, st.autoSortPct ?? 10);
        room.autoSortPaid = room.autoSortPaid || {};
        if (room.autoSortPaid[me.id]) return reply({ ok: true, cost: 0, already: true, pot: room.pot });
        const chips = Math.round(Number(m.chips));
        if (!Number.isFinite(chips) || chips < cost) return reply({ ok: false, reason: "funds", cost });
        room.autoSortPaid[me.id] = cost;
        room.pot = Math.round(Number(room.pot) || 0) + cost;
        if (g) g.pot = room.pot;
        reply({ ok: true, cost, pot: room.pot });
        broadcast(room);
        return;
      }
      case "addBot":
        if (room.phase !== "lobby" || room.hostId !== me.id) return;
        fillBots(room, room.players.filter((p) => p.isBot).length + 1); broadcast(room); return;
      case "removeBot": {
        if (room.phase !== "lobby" || room.hostId !== me.id) return;
        const bi = room.players.map((p) => p.isBot).lastIndexOf(true);
        if (bi >= 0) room.players.splice(bi, 1);
        broadcast(room); return;
      }
      case "start":
        if (room.hostId !== me.id) return err("Only the host can start");
        if (room.phase === "lobby" && room.players.length < 2) fillBots(room, Math.max(1, room.settings.botCount));
        else if (room.phase === "lobby" && room.players.filter((p) => p.isBot).length === 0 && room.settings.botCount > 0) fillBots(room, room.settings.botCount);
        if (room.phase === "over") { room.game = null; }
        startRound(room); return;
      case "play":
        r = playCards(g, gi, Array.isArray(m.ids) ? m.ids.map(String) : []);
        // Ace face-scroller: the suit chosen on the Ace arrives with the play, so no suit popup is needed.
        if (r.ok && g.phase === "suit" && g.awaitingSuit === gi && typeof m.suit === "string" && SUITS.includes(m.suit)) chooseSuit(g, gi, m.suit);
        break;
      case "pickup": r = pickUp(g, gi); break; // facing an 8 this becomes a miss-a-turn (no card drawn)
      case "miss": r = missTurn(g, gi); break;
      case "suit": r = chooseSuit(g, gi, String(m.suit)); break;
      case "lastcard": r = callLastCard(g, gi); break;
      case "catch": r = catchLastCard(g, gi, Number.isInteger(m.target) ? m.target : null); break;
      case "midJoinWait": {
        if (String(m.pin || "") !== OWNER_PIN) return err("Wrong PIN");
        room.midJoinWait = m.wait !== false;
        send(ws, { type: "midJoinWaitResult", ok: true, wait: room.midJoinWait });
        broadcast(room); return;
      }
      case "owner": {
        if (m.pin !== OWNER_PIN) return err("Wrong PIN");
        me.owner = true;
        const s = clampSettings(m.settings || {}, ownerSettings);
        ownerSettings = s;
        const keepStake = room.settings.entryStake;
        room.settings = { ...s };
        // Owner default stake applies to this room's next rounds; a host's lobby pick stays until the owner changes the default.
        if (m.settings && "entryStake" in m.settings) room.settings.entryStake = s.entryStake;
        else room.settings.entryStake = keepStake;
        send(ws, { type: "ownerOk", settings: s });
        broadcast(room); return;
      }
      case "ownerGet":
        if (m.pin !== OWNER_PIN) return err("Wrong PIN");
        me.owner = true;
        send(ws, { type: "ownerOk", settings: room.settings }); return;
      case "setStake": {
        if (room.phase !== "lobby") return;
        if (room.hostId !== me.id) return;
        const n = Math.round(Number(m.stake));
        if (!Number.isFinite(n) || n < 50 || n > 5000 || n % 50 !== 0) return;
        const prev = cleanStake(room.settings.entryStake);
        room.settings.entryStake = n;
        if (n > prev) room.stakeRaise = (room.stakeRaise || 0) + 1;
        broadcast(room); return;
      }
      case "aoaPause": case "aoaResume": { // AOA SOLO PAUSE: only Quick Play (one human + bots) pauses
        if (room.players.filter((p) => !p.isBot).length <= 1) aoaSetPaused(room, m.type === "aoaPause");
        return;
      }
      case "leave": {
        const r0 = room, p0 = me;
        me.ws = null;
        room = null; me = null;
        vacateSeat(r0, p0);
        send(ws, { type: "left" });
        return;
      }
      default: return;
    }
    if (!r.ok) err(r.error || "Nope");
    if (g) {
      clearTimers(room);
      if (g.phase === "over") room.phase = "over";
      broadcast(room);
      scheduleBots(room);
    }
  });
  ws.on("close", () => {
    if (ws.isTv && ws.tvRoom) {
      const tr = ws.tvRoom;
      tr.tvs.delete(ws);
      ws.tvRoom = null;
      if (!tr.players.some((p) => !p.isBot && p.connected) && !tr.tvs.size) {
        setTimeout(() => { if (rooms.has(tr.code) && !tr.players.some((p) => !p.isBot && p.connected) && !tr.tvs.size) dropRoom(tr); }, 120000);
      }
    }
    if (me) { me.connected = false; if (me.ws === ws) me.ws = null; }
    if (room) {
      // Keep the seat (lobby, playing or finished) so a reload can rejoin it.
      broadcast(room);
      if (room.game && room.game.phase !== "over") { clearTimers(room); scheduleBots(room); }
      if (!room.players.some((p) => !p.isBot && p.connected) && !(room.tvs && room.tvs.size)) {
        const rm = room;
        setTimeout(() => { if (rooms.has(rm.code) && !rm.players.some((p) => !p.isBot && p.connected) && !(rm.tvs && rm.tvs.size)) dropRoom(rm); }, 120000);
      }
    }
  });
});

installVenueWs(wss, app, "blackjack");
server.listen(PORT, () => console.log("UK Black Jack (phone) on http://localhost:" + PORT + "/play"));
