// UK Black Jack — pure rules engine (Arcades on Acid, JS47). No DOM, no sockets.
// Gavin's spec (26 Dec 2026): 7 cards each; match suit or rank; 1-4 of the same rank in one go (last tapped on top sets suit);
// Aces wild + choose suit; 2s = pick up 2, stackable 2/4/6/8; 8s = next player misses a turn, but can counter with 8s (stackable skips);
// Black Jacks (J♠/J♣) = next player picks up 7, stackable to 14; Red Jacks (J♥/J♦) cancel a Black Jack;
// can't play = pick up 1; "Last Card!" call or get caught for +2; first to empty hand wins.

export const SUITS = ["S", "H", "D", "C"];
export const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
export const SUIT_SYMBOLS = { S: "\u2660", H: "\u2665", D: "\u2666", C: "\u2663" };
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

export const DEFAULT_SETTINGS = {
  startingCards: 7,
  botCount: 2,
  botTurnMs: 5000, // v25: default 5s between opponent/bot turns (Gavin, 26 Dec 2026)
  lastCardPenalty: true,
  tvOnly: false,
  turnSeconds: 30,
  entryStake: 500,
  autoSortOn: true,
  autoSortPct: 10,
  autoSortAt: 12,
};

// Fun-chip buy-in options (free play tokens, £0 cash value, no cash-out).
export const STAKE_OPTIONS = [100, 250, 500, 1000, 2500];
export const DEFAULT_ENTRY_STAKE = 500;
export const REFILL_CHIPS = 2500;
export const STAKE_MIN = 50;
export const STAKE_MAX = 5000;
export const STAKE_STEP = 50;
/** Any clean round buy-in from 50 to 5,000 in multiples of 50 (slider + preset pills). */
export function cleanStake(v, d = DEFAULT_ENTRY_STAKE) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < STAKE_MIN || n > STAKE_MAX || n % STAKE_STEP !== 0) return d;
  return n;
}
/** Table pot: every seat (humans and house bots) pitches in the buy-in. */
export function potFor(stake, seats) {
  return cleanStake(stake) * Math.max(0, Math.floor(Number(seats) || 0));
}

export const BOT_NAMES = ["Madge", "Doris", "Reg", "Kev", "Brenda", "Joan", "Sid"];
export const BOT_AVATARS = ["\uD83D\uDC69\u200D\uD83E\uDDB1", "\uD83D\uDC75", "\uD83D\uDC74", "\uD83E\uDDD4", "\uD83D\uDC69\u200D\uD83E\uDDB0", "\uD83D\uDC69", "\uD83E\uDDF8"];
export const PLAYER_AVATARS = ["\uD83E\uDD8A", "\uD83D\uDC38", "\uD83D\uDC31", "\uD83D\uDC36", "\uD83E\uDD81", "\uD83D\uDC35", "\uD83D\uDC3C", "\uD83E\uDD84"];

export function cleanName(s) {
  return String(s == null ? "" : s).replace(/[<>"'&\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
}
/** Plain "Gav" / "Gavin" (any case, extra spaces) is reserved for the owner. */
export function isReservedName(name) {
  const t = String(name || "").replace(/\s+/g, " ").trim().toLowerCase();
  return t === "gav" || t === "gavin";
}
export function nameAllowed(name, owner) {
  const n = cleanName(name);
  if (!n) return false;
  return owner === true || !isReservedName(n);
}

export function makeDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({ id: r + s, rank: r, suit: s });
  return d;
}
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const isBlackJack = (c) => c.rank === "J" && (c.suit === "S" || c.suit === "C");
export const isRedJack = (c) => c.rank === "J" && (c.suit === "H" || c.suit === "D");
export const isSpecial = (c) => c.rank === "A" || c.rank === "2" || c.rank === "8" || c.rank === "J";

export function clampSettings(s = {}, base = DEFAULT_SETTINGS) {
  const out = { ...base };
  const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  if ("startingCards" in s) out.startingCards = int(s.startingCards, 3, 12, base.startingCards);
  if ("botCount" in s) out.botCount = int(s.botCount, 1, 5, base.botCount);
  if ("turnSeconds" in s) out.turnSeconds = int(s.turnSeconds, 10, 120, base.turnSeconds);
  if ("lastCardPenalty" in s) out.lastCardPenalty = !!s.lastCardPenalty;
  if ("tvOnly" in s) out.tvOnly = !!s.tvOnly;
  if ("botTurnMs" in s) out.botTurnMs = int(s.botTurnMs, 1500, 8000, base.botTurnMs || 5000);
  if ("entryStake" in s) out.entryStake = cleanStake(s.entryStake, cleanStake(base.entryStake));
  out.entryStake = cleanStake(out.entryStake);
  if ("autoSortOn" in s) out.autoSortOn = !!s.autoSortOn;
  if ("autoSortPct" in s) out.autoSortPct = int(s.autoSortPct, 0, 50, base.autoSortPct ?? 10);
  if ("autoSortAt" in s) out.autoSortAt = int(s.autoSortAt, 6, 30, base.autoSortAt ?? 12);
  if (out.autoSortOn == null) out.autoSortOn = true;
  if (out.autoSortPct == null) out.autoSortPct = 10;
  if (out.autoSortAt == null) out.autoSortAt = 12;
  return out;
}
export function autoSortCost(stake, pct = 10) {
  const p = Math.max(0, Math.min(50, Number(pct) || 0));
  if (p === 0) return 0;
  return Math.max(5, Math.round(cleanStake(stake) * p / 100 / 5) * 5);
}

export function createGame({ players, settings = {}, rng = Math.random, deck = null } = {}) {
  const st = clampSettings(settings);
  const g = {
    settings: st,
    players: players.map((p, i) => ({
      id: p.id, name: p.name, isBot: !!p.isBot, avatar: p.avatar || (p.isBot ? BOT_AVATARS[i % BOT_AVATARS.length] : PLAYER_AVATARS[i % PLAYER_AVATARS.length]),
      hand: [], called: false, connected: true,
    })),
    draw: [], discard: [], activeSuit: null,
    turn: 0, dir: 1,
    pending: { type: null, count: 0 },
    awaitingSuit: null,
    phase: "lobby", winner: null,
    vulnerable: [], // [{ idx, armed }] players on 1 card who haven't called Last Card (open until their turn comes back)
    turnNo: 0,
    events: [], seq: 0,
    rng,
  };
  if (players.length) deal(g, deck);
  return g;
}

function ev(g, type, data = {}) { g.seq++; g.events.push({ n: g.seq, type, ...data }); if (g.events.length > 60) g.events.shift(); }

export function deal(g, fixedDeck = null) {
  // Never deal more than the 52-card deck holds: keep at least 1 card back for the starter pile.
  const n = Math.max(1, Math.min(g.settings.startingCards, Math.floor((52 - 1) / Math.max(1, g.players.length))));
  let deck = fixedDeck ? fixedDeck.slice() : shuffle(makeDeck(), g.rng);
  for (const p of g.players) { p.hand = []; p.called = false; }
  for (let k = 0; k < n; k++) for (const p of g.players) { if (deck.length) p.hand.push(deck.pop()); }
  // Starter card: a plain card so nobody starts under a penalty / skip / wild.
  let idx = deck.length - 1;
  while (idx >= 0 && isSpecial(deck[idx])) idx--;
  if (idx < 0) idx = deck.length - 1;
  const starter = deck.splice(idx, 1)[0];
  g.draw = deck;
  g.discard = [starter];
  g.activeSuit = starter.suit;
  g.turn = 0; g.dir = 1;
  g.pending = { type: null, count: 0 };
  g.awaitingSuit = null;
  g.phase = "play"; g.winner = null; g.vulnerable = []; g.turnNo = 1;
  ev(g, "deal", { starter: starter.id });
  return g;
}

export const topCard = (g) => g.discard[g.discard.length - 1];

/** Draw n cards for a player; reshuffles the discard pile (keeping the top card) when the draw pile runs dry. */
export function drawCards(g, idx, n) {
  const p = g.players[idx];
  const got = [];
  for (let k = 0; k < n; k++) {
    if (!g.draw.length) {
      if (g.discard.length <= 1) break;
      const top = g.discard.pop();
      g.draw = shuffle(g.discard, g.rng);
      g.discard = [top];
      ev(g, "reshuffle", { count: g.draw.length });
    }
    if (!g.draw.length) break;
    const c = g.draw.pop();
    p.hand.push(c); got.push(c);
  }
  if (p.hand.length !== 1) p.called = false;
  return got;
}

function matchesTop(g, c) {
  const top = topCard(g);
  return c.suit === g.activeSuit || c.rank === top.rank;
}

/** Can this single card be led (played first) right now? */
export function canLead(g, c) {
  if (g.pending.type === "two") return c.rank === "2";
  if (g.pending.type === "black") return c.rank === "J"; // another Black Jack stacks, a Red Jack cancels
  if (g.pending.type === "skip") return c.rank === "8"; // counter-8: only an 8 passes the miss-a-turn on
  if (c.rank === "A") return true;
  if (isRedJack(c) && topCard(g).rank === "J") return true;
  return matchesTop(g, c);
}

export function findCards(p, ids) {
  const out = [];
  const used = new Set();
  for (const id of ids) {
    const c = p.hand.find((x) => x.id === id && !used.has(x));
    if (!c) return null;
    used.add(c); out.push(c);
  }
  return out;
}

/** Validate a play (cards in tap order). Returns { ok, error?, cards? }. */
export function validatePlay(g, idx, ids) {
  if (g.phase !== "play") return { ok: false, error: g.phase === "suit" ? "Pick a suit first" : "Round not in play" };
  if (idx !== g.turn) return { ok: false, error: "Not your turn" };
  if (!Array.isArray(ids) || !ids.length) return { ok: false, error: "Pick a card first" };
  if (ids.length > 4) return { ok: false, error: "Max 4 cards" };
  const p = g.players[idx];
  const cards = findCards(p, ids);
  if (!cards) return { ok: false, error: "Card not in hand" };
  if (!cards.every((c) => c.rank === cards[0].rank)) return { ok: false, error: "Multiples must be the same number" };
  if (!canLead(g, cards[0])) {
    if (g.pending.type === "two") return { ok: false, error: "Stack a 2 or pick up " + g.pending.count };
    if (g.pending.type === "black") return { ok: false, error: "Black Jack! Stack a black Jack, cancel with a red Jack, or pick up " + g.pending.count };
    if (g.pending.type === "skip") return { ok: false, error: "8! Play an 8 to pass the miss on, or miss your turn" };
    return { ok: false, error: "Must match the suit or the number" };
  }
  return { ok: true, cards };
}

function nextIdx(g, from, steps = 1) {
  const n = g.players.length;
  return ((from + g.dir * steps) % n + n) % n;
}

/** Last Card window (Gavin, 27 Dec 2026): a player who drops to one card without calling
 *  "Last Card!" may still call at any time until the turn comes back round to them.
 *  No early automatic penalty and no catching by other players. */
function armOrResolveVulnerable(g) {
  // kept as a no-op hook: turns passing by no longer close anyone's Last Card window
}

function penaliseLastCard(g, idx, catcherIdx) {
  const p = g.players[idx];
  g.vulnerable = g.vulnerable.filter((v) => v.idx !== idx);
  if (!g.settings.lastCardPenalty) return;
  if (p.hand.length !== 1 || p.called) return;
  const got = drawCards(g, idx, 2);
  p.called = false;
  ev(g, "caught", { idx, by: catcherIdx, drew: got.length, returned: true });
}

/** The turn has landed on g.turn. If that player is still on one card and never called,
 *  the card can't be played: they automatically pick up two and the turn passes on.
 *  Pending stacks are not doubled: a pending 2s / Black Jack pick-up is taken instead of an extra +2,
 *  and a pending 8 miss-a-turn is served (one skip) alongside the +2. */
function resolveReturnedLastCard(g, depth = 0) {
  if (g.phase !== "play" || depth > g.players.length) return;
  const idx = g.turn;
  const v = g.vulnerable.find((x) => x.idx === idx);
  if (!v) return;
  const p = g.players[idx];
  if (!g.settings.lastCardPenalty || p.called || p.hand.length !== 1) { g.vulnerable = g.vulnerable.filter((x) => x.idx !== idx); return; }
  g.vulnerable = g.vulnerable.filter((x) => x.idx !== idx);
  let got;
  let stacked = 0;
  if ((g.pending.type === "two" || g.pending.type === "black") && g.pending.count > 0) {
    stacked = g.pending.count;
    got = drawCards(g, idx, stacked);
    g.pending = { type: null, count: 0 };
  } else {
    if (g.pending.type === "skip" && g.pending.count > 0) {
      const left = g.pending.count - 1;
      g.pending = left > 0 ? { type: "skip", count: left, by: g.pending.by } : { type: null, count: 0 };
    }
    got = drawCards(g, idx, 2);
  }
  p.called = false;
  ev(g, "caught", { idx, by: null, drew: got.length, returned: true, stacked });
  advance(g, idx, depth + 1);
}

export function callLastCard(g, idx) {
  const p = g.players[idx];
  if (!p) return { ok: false, error: "No player" };
  if (g.phase === "over") return { ok: false, error: "Round over" };
  // pre-call: about to drop to 1 (it's your turn, you hold 2+ and a legal play leaves exactly 1)
  if (p.hand.length === 1 || (idx === g.turn && p.hand.length >= 2)) { p.called = true; }
  if (g.vulnerable.some((v) => v.idx === idx)) { g.vulnerable = g.vulnerable.filter((v) => v.idx !== idx); ev(g, "lastcard", { idx }); return { ok: true }; }
  ev(g, "lastcard", { idx, pre: true });
  return { ok: true };
}

/** Early catching removed (Gavin, 27 Dec 2026): the player keeps the full round to call. */
export function catchLastCard(g, catcherIdx, targetIdx = null) {
  return { ok: false, error: "No catching — they have until their turn comes back to call Last Card" };
}

function checkWin(g, idx) {
  const p = g.players[idx];
  if (p.hand.length !== 0) return false;
  g.phase = "over"; g.winner = idx; g.vulnerable = []; g.awaitingSuit = null;
  g.pending = { type: null, count: 0 };
  ev(g, "win", { idx });
  return true;
}

/** End current player's turn and move on to the next player. (8s no longer jump players here:
 *  they leave a pending skip that the next player can counter with an 8 or accept via missTurn.) */
function advance(g, finishedIdx, depth = 0) {
  if (g.phase === "over") return;
  let next = nextIdx(g, finishedIdx, 1);
  // Stacked 8s (Gavin, 1 Jan 2027): remaining misses go to the following players in turn order,
  // but never land on the player who laid the 8s. In 2 players the opponent absorbs them all.
  if (g.pending.type === "skip" && g.pending.count > 0 && Number.isInteger(g.pending.by) && next === g.pending.by && g.players.length > 1) {
    ev(g, "skipover", { idx: next });
    next = nextIdx(g, next, 1);
  }
  g.turn = next;
  g.turnNo++;
  resolveReturnedLastCard(g, depth);
}

function afterPlay(g, idx, cards) {
  const p = g.players[idx];
  const last = cards[cards.length - 1];
  for (const c of cards) g.discard.push(c);
  const rank = cards[0].rank;
  const n = cards.length;
  g.activeSuit = last.suit;

  if (rank === "A") {
    g.pending = { type: null, count: 0 };
    ev(g, "play", { idx, cards: cards.map((c) => c.id) });
    if (p.hand.length === 0) { if (checkWin(g, idx)) return; }
    markLastCard(g, idx);
    g.awaitingSuit = idx;
    g.phase = "suit";
    return;
  }
  if (rank === "2") {
    g.pending = { type: "two", count: (g.pending.type === "two" ? g.pending.count : 0) + 2 * n };
  } else if (rank === "J") {
    for (const c of cards) {
      if (isBlackJack(c)) g.pending = { type: "black", count: (g.pending.type === "black" ? g.pending.count : 0) + 7 };
      else if (g.pending.type === "black") { g.pending = { type: null, count: 0 }; ev(g, "cancel", { idx, card: c.id }); }
    }
  } else if (rank === "8") {
    // Counter-8 stacking: each 8 adds one miss-a-turn; the next player faces it and may counter with 8s.
    // The player who laid these 8s (or countered with them) is the layer: leftover misses skip over them.
    g.pending = { type: "skip", count: (g.pending.type === "skip" ? g.pending.count : 0) + n, by: idx };
  } else {
    g.pending = { type: null, count: 0 };
  }
  ev(g, "play", { idx, cards: cards.map((c) => c.id), pending: { ...g.pending } });
  if (p.hand.length === 0) {
    // went out: if they dropped from exactly... going out never leaves 1 card, so no Last Card needed.
    if (checkWin(g, idx)) return;
  }
  markLastCard(g, idx);
  advance(g, idx);
}

function markLastCard(g, idx) {
  const p = g.players[idx];
  g.vulnerable = g.vulnerable.filter((v) => v.idx !== idx);
  if (p.hand.length === 1 && g.settings.lastCardPenalty && !p.called) g.vulnerable.push({ idx, armed: false });
  if (p.hand.length !== 1) p.called = false;
}

export function playCards(g, idx, ids) {
  const v = validatePlay(g, idx, ids);
  if (!v.ok) return v;
  const p = g.players[idx];
  const set = new Set(v.cards.map((c) => c.id));
  p.hand = p.hand.filter((c) => !set.has(c.id));
  afterPlay(g, idx, v.cards);
  return { ok: true };
}

export function chooseSuit(g, idx, suit) {
  if (g.phase !== "suit" || g.awaitingSuit !== idx) return { ok: false, error: "No suit to pick" };
  if (!SUITS.includes(suit)) return { ok: false, error: "Bad suit" };
  g.activeSuit = suit;
  g.awaitingSuit = null;
  g.phase = "play";
  ev(g, "suit", { idx, suit });
  advance(g, idx);
  return { ok: true };
}

/** Can't play / take the stack. */
/** Accept a pending miss-a-turn (8s): no card is drawn; one skip is served, any remaining skips pass on. */
export function missTurn(g, idx) {
  if (g.phase !== "play") return { ok: false, error: "Round not in play" };
  if (idx !== g.turn) return { ok: false, error: "Not your turn" };
  if (g.pending.type !== "skip" || !(g.pending.count > 0)) return { ok: false, error: "No miss-a-turn to take" };
  const left = g.pending.count - 1;
  g.pending = left > 0 ? { type: "skip", count: left, by: g.pending.by } : { type: null, count: 0 };
  ev(g, "miss", { idx, left });
  advance(g, idx);
  return { ok: true, missed: true, left };
}

export function pickUp(g, idx) {
  if (g.phase !== "play") return { ok: false, error: "Round not in play" };
  if (idx !== g.turn) return { ok: false, error: "Not your turn" };
  // Facing an 8: tapping the draw pile just misses the turn, never draws a card.
  if (g.pending.type === "skip" && g.pending.count > 0) return missTurn(g, idx);
  const n = g.pending.count > 0 ? g.pending.count : 1;
  const got = drawCards(g, idx, n);
  ev(g, "pickup", { idx, count: got.length, stack: g.pending.count });
  g.pending = { type: null, count: 0 };
  advance(g, idx);
  return { ok: true, drew: got.length };
}

/** Legal plays for bots / hints: list of id arrays. */
export function legalLeads(g, idx) {
  const p = g.players[idx];
  return p.hand.filter((c) => canLead(g, c));
}
export function hasAnyPlay(g, idx) { return legalLeads(g, idx).length > 0; }

/** Simple bot: returns an action { type:'play', ids } | { type:'suit', suit } | { type:'pickup' }. */
export function botAction(g, idx) {
  const p = g.players[idx];
  if (g.phase === "suit" && g.awaitingSuit === idx) {
    const counts = { S: 0, H: 0, D: 0, C: 0 };
    for (const c of p.hand) counts[c.suit]++;
    const suit = SUITS.slice().sort((a, b) => counts[b] - counts[a])[0];
    return { type: "suit", suit };
  }
  const leads = legalLeads(g, idx);
  if (!leads.length) return g.pending.type === "skip" ? { type: "miss" } : { type: "pickup" };
  // prefer non-wild cards first, keep aces / jacks for trouble
  const score = (c) => (c.rank === "A" ? 3 : isBlackJack(c) ? 2 : 0);
  leads.sort((a, b) => score(a) - score(b));
  const first = leads[0];
  const ids = [first.id];
  // drop multiples of same rank when it helps (not for aces)
  if (first.rank !== "A") {
    for (const c of p.hand) if (c.rank === first.rank && c.id !== first.id) ids.push(c.id);
  }
  // put the suit we hold most of last (sets the suit)
  if (ids.length > 1) {
    const counts = { S: 0, H: 0, D: 0, C: 0 };
    for (const c of p.hand) counts[c.suit]++;
    const rest = ids.slice(1).sort((a, b) => counts[a.slice(-1)] - counts[b.slice(-1)]);
    ids.splice(0, ids.length, ids[0], ...rest);
  }
  return { type: "play", ids };
}

/** Turn a vacated human seat into a house bot, keeping its cards, so the table never stalls. */
export function convertSeatToBot(g, idx, botName, botAvatar) {
  const p = g && g.players[idx];
  if (!p) return false;
  p.isBot = true;
  p.connected = true;
  if (botName) p.name = botName;
  if (botAvatar) p.avatar = botAvatar;
  return true;
}

/** Spectator / TV view: public table only. Never includes any player's hand faces. */
export function tvView(g) {
  const v = viewFor(g, -1);
  v.players = v.players.map((p) => { const q = { ...p }; delete q.hand; return q; });
  v.you = -1; v.canPlay = false; v.playable = [];
  v.spectator = true;
  return v;
}

/** View for one player (hides other hands). */
export function viewFor(g, idx) {
  return {
    phase: g.phase,
    settings: g.settings,
    top: topCard(g) || null,
    activeSuit: g.activeSuit,
    drawCount: g.draw.length,
    discardCount: g.discard.length,
    pending: { ...g.pending },
    turn: g.turn,
    turnNo: g.turnNo,
    awaitingSuit: g.awaitingSuit,
    winner: g.winner,
    vulnerable: g.vulnerable.length ? { idx: g.vulnerable[0].idx, armed: g.vulnerable[0].armed } : null,
    vulnerables: g.vulnerable.map((v) => ({ idx: v.idx, armed: v.armed })),
    players: g.players.map((p, i) => ({
      id: p.id, name: p.name, avatar: p.avatar, isBot: p.isBot, count: p.hand.length, connected: p.connected,
      lastCard: p.hand.length === 1 && (p.called || !g.settings.lastCardPenalty),
      hand: i === idx ? p.hand.slice() : undefined,
    })),
    you: idx,
    canPlay: idx >= 0 && g.phase === "play" && g.turn === idx,
    playable: idx >= 0 && g.phase === "play" && g.turn === idx ? g.players[idx].hand.filter((c) => canLead(g, c)).map((c) => c.id) : [],
    events: g.events.slice(-12),
    seq: g.seq,
  };
}
