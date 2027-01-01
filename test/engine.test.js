import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame, makeDeck, deal, playCards, pickUp, chooseSuit, callLastCard, catchLastCard, missTurn,
  isReservedName, nameAllowed, BOT_NAMES, validatePlay, botAction, viewFor, drawCards, topCard,
} from "../shared/engine.js";

const C = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });

/** Rig a game: hands by id lists, top card, active suit. */
function rig({ hands, top = "7D", suit = null, pending = null, turn = 0, settings = {} }) {
  const players = hands.map((_, i) => ({ id: "p" + i, name: "P" + i, isBot: i > 0 }));
  const g = createGame({ players, settings, rng: () => 0.42 });
  g.players.forEach((p, i) => { p.hand = hands[i].map(C); p.called = false; });
  g.discard = [C(top)];
  g.activeSuit = suit || top.slice(-1);
  g.pending = pending || { type: null, count: 0 };
  g.turn = turn;
  g.phase = "play";
  g.vulnerable = [];
  const used = new Set([top, ...hands.flat()]);
  g.draw = makeDeck().filter((c) => !used.has(c.id));
  return g;
}
const ids = (p) => p.hand.map((c) => c.id);

test("deal: 7 cards each from a 52-card deck, plain starter", () => {
  assert.equal(makeDeck().length, 52);
  assert.equal(new Set(makeDeck().map((c) => c.id)).size, 52);
  const g = createGame({ players: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }] });
  for (const p of g.players) assert.equal(p.hand.length, 7);
  assert.equal(g.draw.length, 52 - 21 - 1);
  assert.ok(!["A", "2", "8", "J"].includes(topCard(g).rank));
  assert.equal(g.activeSuit, topCard(g).suit);
  const all = [...g.draw, ...g.discard, ...g.players.flatMap((p) => p.hand)].map((c) => c.id);
  assert.equal(new Set(all).size, 52);
});

test("deal respects startingCards setting", () => {
  const g = createGame({ players: [{ id: "a", name: "A" }, { id: "b", name: "B" }], settings: { startingCards: 5 } });
  assert.equal(g.players[0].hand.length, 5);
});

test("normal cards: match active suit OR top rank; reject otherwise", () => {
  let g = rig({ hands: [["5D", "9S", "KC"], ["3H", "4H"]] , top: "7D" });
  assert.equal(playCards(g, 0, ["9S"]).ok, false);
  assert.equal(playCards(g, 0, ["5D"]).ok, true);
  assert.equal(topCard(g).id, "5D");
  g = rig({ hands: [["7S", "KC"], ["3H", "4H"]], top: "7D" });
  assert.equal(playCards(g, 0, ["7S"]).ok, true, "same rank different suit");
  assert.equal(g.activeSuit, "S");
  g = rig({ hands: [["7S"], ["3H"]], top: "KD", suit: "S" });
  assert.equal(playCards(g, 0, ["7S"]).ok, true, "matches active suit set earlier");
});

test("not your turn is rejected", () => {
  const g = rig({ hands: [["5D"], ["3D"]], top: "7D" });
  assert.equal(playCards(g, 1, ["3D"]).ok, false);
});

test("multiples: 1-4 of same rank, first must match, last tapped sets suit", () => {
  const g = rig({ hands: [["7S", "7H", "7C", "7D", "KC"], ["3H", "4H"], ["5S", "6S"]], top: "7C" });
  assert.equal(playCards(g, 0, ["7S", "KC"]).ok, false, "mixed ranks rejected");
  assert.equal(playCards(g, 0, ["7H", "7S", "7C", "7D"]).ok, true);
  assert.equal(topCard(g).id, "7D");
  assert.equal(g.activeSuit, "D");
  assert.deepEqual(ids(g.players[0]), ["KC"]);
});

test("multiples: first tapped card must be the legal one", () => {
  const g = rig({ hands: [["9S", "9D", "KC"], ["3H", "4H"]], top: "7D" });
  assert.equal(playCards(g, 0, ["9S", "9D"]).ok, false);
  assert.equal(playCards(g, 0, ["9D", "9S"]).ok, true);
  assert.equal(g.activeSuit, "S");
});

test("Ace is wild on any card and chooser sets the suit", () => {
  const g = rig({ hands: [["AS", "KC"], ["3H", "4H"]], top: "9D" });
  assert.equal(playCards(g, 0, ["AS"]).ok, true);
  assert.equal(g.phase, "suit");
  assert.equal(g.awaitingSuit, 0);
  assert.equal(chooseSuit(g, 1, "H").ok, false, "only the Ace player picks");
  assert.equal(chooseSuit(g, 0, "X").ok, false);
  assert.equal(chooseSuit(g, 0, "C").ok, true);
  assert.equal(g.activeSuit, "C");
  assert.equal(g.phase, "play");
  assert.equal(g.turn, 1);
  // next player must follow clubs
  assert.equal(playCards(g, 1, ["3H"]).ok, false);
});

test("2s: pick up 2 and stack 2/4/6/8", () => {
  const g = rig({ hands: [["2D", "KC", "9C"], ["2S", "3H", "9H"], ["2H", "2C", "4S"], ["5H", "6H"]], top: "7D" });
  assert.equal(playCards(g, 0, ["2D"]).ok, true);
  assert.deepEqual(g.pending, { type: "two", count: 2 });
  assert.equal(playCards(g, 1, ["3H"]).ok, false, "cannot play normal card on a 2 stack");
  assert.equal(playCards(g, 1, ["2S"]).ok, true);
  assert.equal(g.pending.count, 4);
  assert.equal(playCards(g, 2, ["2H", "2C"]).ok, true, "two 2s at once add 4");
  assert.equal(g.pending.count, 8);
  const before = g.players[3].hand.length;
  const r = pickUp(g, 3);
  assert.equal(r.drew, 8);
  assert.equal(g.players[3].hand.length, before + 8);
  assert.equal(g.pending.count, 0);
  assert.equal(g.turn, 0);
});

test("2 stack: a player holding no 2 picks up the stack", () => {
  const g = rig({ hands: [["2D", "KC"], ["9S", "3H"]], top: "7D" });
  playCards(g, 0, ["2D"]);
  assert.deepEqual(viewFor(g, 1).playable, []);
  assert.equal(pickUp(g, 1).drew, 2);
});

test("8: next player faces the miss-a-turn and misses it (no card drawn); 2 players = go again", () => {
  let g = rig({ hands: [["8D", "KC", "9C"], ["3H", "4H"], ["5S", "6S"]], top: "7D" });
  playCards(g, 0, ["8D"]);
  assert.equal(g.turn, 1);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 1);
  assert.equal(missTurn(g, 1).ok, true);
  assert.equal(g.players[1].hand.length, 2);
  assert.equal(g.turn, 2);
  assert.deepEqual(g.pending, { type: null, count: 0 });
  g = rig({ hands: [["8D", "KC"], ["3H", "4H"]], top: "7D" });
  callLastCard(g, 0);
  playCards(g, 0, ["8D"]);
  assert.equal(g.turn, 1);
  pickUp(g, 1); // tapping the draw pile while facing an 8 = miss the turn
  assert.equal(g.players[1].hand.length, 2);
  assert.equal(g.turn, 0);
});

test("Black Jack +7, stacked to +14, Red Jack cancels", () => {
  let g = rig({ hands: [["JS", "KC"], ["JC", "3H"], ["4S", "5S"]], top: "7S" });
  assert.equal(playCards(g, 0, ["JS"]).ok, true);
  assert.deepEqual(g.pending, { type: "black", count: 7 });
  assert.equal(playCards(g, 1, ["3H"]).ok, false);
  assert.equal(playCards(g, 1, ["JC"]).ok, true);
  assert.equal(g.pending.count, 14);
  assert.equal(pickUp(g, 2).drew, 14);

  g = rig({ hands: [["JC", "KC"], ["JH", "3H"], ["4S", "5S"]], top: "7C" });
  playCards(g, 0, ["JC"]);
  assert.equal(g.pending.count, 7);
  assert.equal(playCards(g, 1, ["JH"]).ok, true, "red jack cancels");
  assert.deepEqual(g.pending, { type: null, count: 0 });
  assert.equal(g.activeSuit, "H");
  assert.ok(g.events.some((e) => e.type === "cancel"));
  assert.equal(g.turn, 2);
  assert.equal(playCards(g, 2, ["5S"]).ok, false);
  assert.equal(playCards(g, 2, ["4H"]).ok, false);
});

test("Red Jack plays normally on matching suit or any Jack", () => {
  let g = rig({ hands: [["JD", "KC"], ["3H"]], top: "7D" });
  assert.equal(playCards(g, 0, ["JD"]).ok, true);
  assert.equal(g.pending.count, 0);
  g = rig({ hands: [["JD", "KC"], ["3H"]], top: "JS" });
  assert.equal(playCards(g, 0, ["JD"]).ok, true, "any jack on a jack");
  g = rig({ hands: [["JD", "KC"], ["3H"]], top: "7S" });
  assert.equal(playCards(g, 0, ["JD"]).ok, false);
});

test("Black Jack can be laid on matching suit or any Jack", () => {
  const g = rig({ hands: [["JS", "KC"], ["3H"]], top: "QH" });
  assert.equal(playCards(g, 0, ["JS"]).ok, false);
});

test("can't play: pick up 1 and turn passes", () => {
  const g = rig({ hands: [["9S", "KC"], ["3H", "4H"]], top: "7D" });
  assert.equal(validatePlay(g, 0, ["9S"]).ok, false);
  const r = pickUp(g, 0);
  assert.equal(r.drew, 1);
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(g.turn, 1);
});

test("Last Card: calling it keeps you safe", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4H"]], top: "7D" });
  callLastCard(g, 0);
  playCards(g, 0, ["5D"]);
  assert.equal(g.players[0].hand.length, 1);
  assert.equal(g.vulnerable.length, 0);
  pickUp(g, 1);
  assert.equal(g.players[0].hand.length, 1);
});

test("Last Card: no early CATCH — window stays open", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4H"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  assert.ok(g.vulnerable.length && g.vulnerable[0].idx === 0);
  assert.equal(catchLastCard(g, 1).ok, false);
  assert.equal(g.players[0].hand.length, 1, "catching no longer draws");
  assert.equal(g.vulnerable.length, 1);
});

test("Last Card: calling after the drop but before the catch is safe", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4H"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  callLastCard(g, 0);
  assert.equal(g.vulnerable.length, 0);
  assert.equal(catchLastCard(g, 1).ok, false);
  assert.equal(g.players[0].hand.length, 1);
});

test("Last Card: missed call stays open after the next player, +2 only when the turn comes back", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4D", "9H"], ["6S", "6H", "9S"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  playCards(g, 1, ["4D"]);
  assert.equal(g.players[0].hand.length, 1, "no early penalty");
  assert.equal(g.turn, 2);
  pickUp(g, 2);
  assert.equal(g.players[0].hand.length, 3, "+2 when turn comes back");
  assert.equal(g.turn, 1, "turn passes on");
  assert.equal(g.vulnerable.length, 0);
});

test("Last Card: calling before the turn comes back keeps the card playable", () => {
  const g = rig({ hands: [["5D", "KD"], ["3H", "4D", "9H"], ["6S", "6H", "9S"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  playCards(g, 1, ["4D"]);
  callLastCard(g, 0);
  pickUp(g, 2);
  assert.equal(g.players[0].hand.length, 1);
  assert.equal(g.turn, 0);
  assert.equal(playCards(g, 0, ["KD"]).ok, true);
});

test("Last Card: two players — penalty lands when the turn returns", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4D", "9H"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  assert.equal(g.players[0].hand.length, 1);
  pickUp(g, 1);
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(g.turn, 1);
});

test("Last Card: pending 2s are not doubled", () => {
  const g = rig({ hands: [["5D", "KC"], ["2D", "4H", "9H"], ["6S", "6H", "9S"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  playCards(g, 1, ["2D"]);
  assert.equal(g.turn, 2);
  assert.equal(g.pending.count, 2);
  pickUp(g, 2); // player 2 takes the +2 stack, turn comes back to 0
  assert.equal(g.players[0].hand.length, 3, "took the pending +2 only, no extra +2");
  assert.equal(g.pending.count, 0);
  assert.equal(g.turn, 1, "turn passes on");
});

test("Last Card: facing a Black Jack takes the stack, not stack +2", () => {
  const g = rig({ hands: [["5D", "KC"], ["JD", "4H", "9H"], ["JS", "6H", "9S"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  playCards(g, 1, ["JD"]);
  playCards(g, 2, ["JS"]);
  assert.equal(g.players[0].hand.length, 1 + 7, "Black Jack stack only");
  assert.equal(g.pending.count, 0);
  assert.equal(g.turn, 1);
});

test("Last Card: facing an 8 serves the miss and adds +2", () => {
  const g = rig({ hands: [["5D", "KC"], ["4D", "4H", "9H"], ["8D", "6H", "9S"]], top: "7D" });
  playCards(g, 0, ["5D"]);
  playCards(g, 1, ["4D"]);
  playCards(g, 2, ["8D"]);
  assert.equal(g.players[0].hand.length, 3);
  assert.equal(g.pending.type, null);
  assert.equal(g.turn, 1);
});

test("Last Card penalty can be switched off", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4D"]], top: "7D", settings: { lastCardPenalty: false } });
  playCards(g, 0, ["5D"]);
  pickUp(g, 1);
  assert.equal(g.players[0].hand.length, 1);
});

test("win: emptying your hand wins the round", () => {
  const g = rig({ hands: [["5D", "5S"], ["3H", "4D"]], top: "7D" });
  playCards(g, 0, ["5D", "5S"]);
  assert.equal(g.phase, "over");
  assert.equal(g.winner, 0);
  assert.equal(playCards(g, 1, ["4D"]).ok, false);
});

test("win with last Ace", () => {
  const g = rig({ hands: [["AS"], ["3H", "4D"]], top: "7D" });
  playCards(g, 0, ["AS"]);
  assert.equal(g.phase, "over");
  assert.equal(g.winner, 0);
});

test("deck reshuffle: discard pile goes under the top card when draw runs out", () => {
  const g = rig({ hands: [["9S", "KC"], ["3H", "4H"]], top: "7D" });
  g.discard = ["2C", "3C", "4C", "7D"].map(C);
  g.draw = [];
  const got = drawCards(g, 0, 2);
  assert.equal(got.length, 2);
  assert.equal(topCard(g).id, "7D");
  assert.equal(g.discard.length, 1);
  assert.equal(g.draw.length, 1);
  assert.ok(g.events.some((e) => e.type === "reshuffle"));
});

test("reserved Gav / Gavin guard; bots never use them", () => {
  for (const n of ["Gav", "gavin", " GAV ", "Gavin"]) assert.equal(isReservedName(n), true, n);
  for (const n of ["Gav B", "Gavin 2", "Sam", ""]) assert.equal(isReservedName(n), false, n);
  assert.equal(nameAllowed("Gav", false), false);
  assert.equal(nameAllowed("Gavin", true), true);
  assert.equal(nameAllowed("Sam", false), true);
  for (const b of BOT_NAMES) assert.equal(isReservedName(b), false);
});

test("views hide other players' hands", () => {
  const g = rig({ hands: [["5D", "KC"], ["3H", "4H"]], top: "7D" });
  const v = viewFor(g, 0);
  assert.equal(v.players[0].hand.length, 2);
  assert.equal(v.players[1].hand, undefined);
  assert.deepEqual(v.playable, ["5D"]);
});

test("bot always returns a legal action and calls are safe", () => {
  for (let k = 0; k < 40; k++) {
    const g = createGame({ players: [{ id: "a", name: "A" }, { id: "b", name: "Bot", isBot: true }, { id: "c", name: "Bot2", isBot: true }] });
    let guard = 0;
    while (g.phase !== "over" && guard++ < 600) {
      const i = g.phase === "suit" ? g.awaitingSuit : g.turn;
      const p = g.players[i];
      if (p.hand.length <= 2) callLastCard(g, i);
      const a = botAction(g, i);
      const r = a.type === "suit" ? chooseSuit(g, i, a.suit) : a.type === "pickup" ? pickUp(g, i) : a.type === "miss" ? missTurn(g, i) : playCards(g, i, a.ids);
      assert.equal(r.ok, true, JSON.stringify(a) + " " + r.error);
    }
    assert.equal(g.phase, "over", "game finishes");
    const total = g.draw.length + g.discard.length + g.players.reduce((s, p) => s + p.hand.length, 0);
    assert.equal(total, 52);
  }
});

import { cleanStake, potFor, convertSeatToBot, tvView, clampSettings, DEFAULT_SETTINGS, STAKE_OPTIONS } from "../shared/engine.js";

test("buy-in: default stake is 500 fun chips", () => {
  assert.equal(DEFAULT_SETTINGS.entryStake, 500);
  assert.equal(clampSettings({}).entryStake, 500);
  assert.deepEqual(STAKE_OPTIONS, [100, 250, 500, 1000, 2500]);
});

test("buy-in: accepts clean round numbers 50..5000 step 50, rejects others", () => {
  for (const n of [50, 100, 150, 250, 500, 750, 1000, 2500, 5000]) assert.equal(cleanStake(n), n);
  for (const n of [0, 25, 75, 5050, -100, 123, "nope"]) assert.equal(cleanStake(n), 500);
  assert.equal(clampSettings({ entryStake: 750 }).entryStake, 750);
  assert.equal(clampSettings({ entryStake: 80 }).entryStake, 500);
});

test("pot: every seat including house bots pitches the buy-in", () => {
  assert.equal(potFor(500, 4), 2000);
  assert.equal(potFor(500, 2), 1000);
  assert.equal(potFor(250, 4), 1000);
  assert.equal(potFor(1000, 3), 3000);
  assert.equal(potFor(750, 4), 3000);
  assert.equal(potFor(2500, 4), 10000);
});

test("leave mid-game: vacated seat becomes a house bot and keeps its cards", () => {
  const g = createGame({ players: [{ id: "a", name: "Ann" }, { id: "b", name: "Ben" }, { id: "c", name: "Cat", isBot: true }] });
  const before = g.players[1].hand.map((c) => c.id);
  assert.equal(convertSeatToBot(g, 1, "Reg", "👴"), true);
  assert.equal(g.players[1].isBot, true);
  assert.equal(g.players[1].name, "Reg");
  assert.deepEqual(g.players[1].hand.map((c) => c.id), before);
  assert.equal(g.players[0].isBot, false);
});

test("TV view never includes any private hand", () => {
  const g = createGame({ players: [{ id: "a", name: "Ann" }, { id: "b", name: "Ben" }] });
  const tv = tvView(g);
  assert.equal(tv.spectator, true);
  assert.equal(tv.you, -1);
  for (const p of tv.players) assert.equal("hand" in p, false);
  const blob = JSON.stringify(tv);
  for (const p of g.players) for (const c of p.hand) assert.equal(blob.includes('"id":"' + c.id + '"') && blob.includes("hand"), false);
  assert.equal(JSON.stringify(tv.players).includes("hand"), false);
});
