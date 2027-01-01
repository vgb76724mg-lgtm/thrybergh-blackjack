import test from "node:test";
import assert from "node:assert/strict";
import { createGame, makeDeck, playCards, pickUp, missTurn, botAction, viewFor } from "../shared/engine.js";

const C = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });
function rig({ hands, top = "7D", suit = null, pending = null, turn = 0 }) {
  const players = hands.map((_, i) => ({ id: "p" + i, name: "P" + i, isBot: i > 0 }));
  const g = createGame({ players, rng: () => 0.42 });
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

test("counter-8: a single 8 passes the turn to the next player with one pending miss", () => {
  const g = rig({ hands: [["8D", "KC"], ["3H", "8H", "4H"], ["5S", "6S"]], top: "7D" });
  assert.equal(playCards(g, 0, ["8D"]).ok, true);
  assert.equal(g.turn, 1);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 1);
  // only 8s are playable while facing an 8 (no Ace escape, no suit/rank match)
  assert.deepEqual(viewFor(g, 1).playable, ["8H"]);
  const bad = playCards(g, 1, ["3H"]);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Play an 8/);
});

test("counter-8: countering an 8 with an 8 keeps you in and passes the miss on (stacked)", () => {
  const g = rig({ hands: [["8D", "KC"], ["3H", "8H", "4H"], ["5S", "6S"], ["9C", "9D"]], top: "7D" });
  playCards(g, 0, ["8D"]);
  assert.equal(playCards(g, 1, ["8H"]).ok, true);
  assert.equal(g.turn, 2);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 2);
  assert.equal(g.players[1].hand.length, 2);
});

test("counter-8: double 8 = two misses; accepting one passes the remaining miss on, no cards drawn", () => {
  const g = rig({ hands: [["8D", "8S", "KC"], ["3H", "4H"], ["5S", "6S"], ["9C", "9D"]], top: "7D" });
  playCards(g, 0, ["8D", "8S"]);
  assert.equal(g.turn, 1);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 2);
  const r = pickUp(g, 1); // draw-pile tap accepts the miss
  assert.equal(r.ok, true);
  assert.equal(r.missed, true);
  assert.equal(g.players[1].hand.length, 2);
  assert.equal(g.turn, 2);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 1);
  assert.equal(missTurn(g, 2).ok, true);
  assert.equal(g.players[2].hand.length, 2);
  assert.equal(g.turn, 3);
  assert.deepEqual(g.pending, { type: null, count: 0 });
  assert.ok(g.events.some((e) => e.type === "miss" && e.idx === 1 && e.left === 1));
});

test("counter-8: missTurn only works when facing an 8 and only on your turn", () => {
  const g = rig({ hands: [["8D", "KC"], ["3H", "4H"], ["5S", "6S"]], top: "7D" });
  assert.equal(missTurn(g, 0).ok, false);
  playCards(g, 0, ["8D"]);
  assert.equal(missTurn(g, 2).ok, false);
  assert.equal(g.turn, 1);
});

test("counter-8: a player facing stacked misses can counter with two 8s", () => {
  const g = rig({ hands: [["8D", "8S", "KC"], ["8H", "8C", "4H"], ["5S", "6S"]], top: "7D" });
  playCards(g, 0, ["8D", "8S"]);
  assert.deepEqual(viewFor(g, 1).playable.sort(), ["8C", "8H"]);
  playCards(g, 1, ["8H", "8C"]);
  assert.equal(g.turn, 2);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 4);
});

test("counter-8: bots counter with their 8s, otherwise miss the turn without drawing", () => {
  let g = rig({ hands: [["8D", "KC"], ["3H", "8H", "8C"], ["5S", "6S"]], top: "7D" });
  playCards(g, 0, ["8D"]);
  const a = botAction(g, 1);
  assert.equal(a.type, "play");
  assert.ok(a.ids.every((id) => id[0] === "8"));
  assert.equal(a.ids.length, 2);
  g = rig({ hands: [["8D", "KC"], ["3H", "4H", "7H"], ["5S", "6S"]], top: "7D" });
  playCards(g, 0, ["8D"]);
  assert.deepEqual(botAction(g, 1), { type: "miss" });
  const before = g.players[1].hand.length;
  missTurn(g, 1);
  assert.equal(g.players[1].hand.length, before);
  assert.equal(g.turn, 2);
});

test("counter-8: going out on an 8 wins immediately", () => {
  const g = rig({ hands: [["8D"], ["3H", "8H"], ["5S", "6S"]], top: "7D" });
  assert.equal(playCards(g, 0, ["8D"]).ok, true);
  assert.equal(g.phase, "over");
  assert.equal(g.winner, 0);
  // countering with your last 8 also wins
  const h = rig({ hands: [["8D", "KC"], ["8H"], ["5S", "6S"]], top: "7D" });
  playCards(h, 0, ["8D"]);
  playCards(h, 1, ["8H"]);
  assert.equal(h.phase, "over");
  assert.equal(h.winner, 1);
});

test("counter-8: 2 players, counter sends the miss back to the player who dropped the 8", () => {
  const g = rig({ hands: [["8D", "KC", "3C"], ["8H", "4H"]], top: "7D" });
  playCards(g, 0, ["8D"]);
  assert.equal(g.turn, 1);
  playCards(g, 1, ["8H"]);
  assert.equal(g.turn, 0);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 2);
});

test("ace: playing an Ace (single or multi) waits for the suit pick", () => {
  let g = rig({ hands: [["AH", "KC"], ["3H", "4H"], ["5S", "6S"]], top: "7D" });
  playCards(g, 0, ["AH"]);
  assert.equal(g.phase, "suit");
  assert.equal(g.awaitingSuit, 0);
  g = rig({ hands: [["AH", "AS", "KC"], ["3H", "4H"], ["5S", "6S"]], top: "7D" });
  playCards(g, 0, ["AH", "AS"]);
  assert.equal(g.phase, "suit");
  assert.equal(g.awaitingSuit, 0);
});

test("8: 2 players, human plays one 8, bot misses, the skip is consumed and J♣ can be played on 8♣", () => {
  const g = rig({ hands: [["8C", "JC", "4H", "10H", "6H", "JH"], ["3H", "4S", "9D"]], top: "7C" });
  assert.equal(playCards(g, 0, ["8C"]).ok, true);
  assert.equal(g.turn, 1);
  assert.equal(g.pending.type, "skip"); assert.equal(g.pending.count, 1);
  assert.deepEqual(botAction(g, 1), { type: "miss" });
  assert.equal(missTurn(g, 1).ok, true);
  assert.equal(g.turn, 0);
  assert.equal(g.discard[g.discard.length - 1].id, "8C");
  assert.deepEqual(g.pending, { type: null, count: 0 });
  assert.ok(viewFor(g, 0).playable.includes("JC"));
  assert.equal(playCards(g, 0, ["JC"]).ok, true);
  assert.equal(g.discard[g.discard.length - 1].id, "JC");
});

test("8: a consumed miss stays consumed in the view a reconnect would receive", () => {
  const g = rig({ hands: [["8C", "JC", "4H"], ["3H", "4S"]], top: "7C" });
  playCards(g, 0, ["8C"]);
  missTurn(g, 1);
  const restored = JSON.parse(JSON.stringify(viewFor(g, 0)));
  assert.deepEqual(restored.pending, { type: null, count: 0 });
  assert.ok(restored.playable.includes("JC"));
  assert.equal(restored.canPlay, true);
});

test("8: the player who played a single 8 is not made to miss it after the next player misses", () => {
  const g = rig({ hands: [["8D", "KC", "3C"], ["4H", "5H"], ["6D", "7S"]], top: "7D" });
  playCards(g, 0, ["8D"]);
  missTurn(g, 1);
  assert.equal(g.turn, 2);
  assert.deepEqual(g.pending, { type: null, count: 0 });
  assert.ok(viewFor(g, 2).playable.includes("6D"));
});

// Gavin, 1 Jan 2027: "Two 8s = Madge misses both, then it's my go." Stacked misses never land on the player who laid the 8s.
test("stacked 8s: 2 players, two 8s = opponent misses both, then the layer plays", () => {
  const g = rig({ hands: [["8S", "8C", "JC", "4H", "10H"], ["3H", "4S", "9D"]], top: "7S" });
  assert.equal(playCards(g, 0, ["8S", "8C"]).ok, true);
  assert.equal(g.turn, 1);
  assert.equal(g.pending.count, 2);
  assert.equal(missTurn(g, 1).ok, true);
  assert.equal(g.turn, 1, "opponent stays to miss the second stacked turn");
  assert.equal(g.pending.count, 1);
  assert.equal(g.players[1].hand.length, 3, "no card drawn for a miss");
  assert.equal(missTurn(g, 1).ok, true);
  assert.equal(g.turn, 0);
  assert.equal(g.pending.type, null);
  assert.equal(g.discard[g.discard.length - 1].id, "8C");
  assert.ok(viewFor(g, 0).playable.includes("JC"));
  assert.equal(playCards(g, 0, ["JC"]).ok, true);
});

test("stacked 8s: 2 players, opponent may still counter with an 8, which passes the misses back", () => {
  const g = rig({ hands: [["8S", "8C", "JC", "4H", "10H"], ["8H", "4S", "9D"]], top: "7S" });
  playCards(g, 0, ["8S", "8C"]);
  assert.deepEqual(viewFor(g, 1).playable, ["8H"]);
  assert.equal(playCards(g, 1, ["8H"]).ok, true);
  assert.equal(g.turn, 0);
  assert.equal(g.pending.count, 3);
  assert.equal(g.pending.by, 1);
  // the original layer now faces the counter and misses; leftover misses skip over the countering player
  missTurn(g, 0);
  assert.equal(g.turn, 0);
  assert.equal(g.pending.count, 2);
});

test("stacked 8s: 3 players, two 8s = next two players miss one each, layer plays", () => {
  const g = rig({ hands: [["8S", "8C", "KC", "9C", "10C"], ["3H", "4H"], ["5S", "6D"]], top: "7S" });
  playCards(g, 0, ["8S", "8C"]);
  assert.equal(g.turn, 1);
  missTurn(g, 1);
  assert.equal(g.turn, 2);
  assert.equal(g.pending.count, 1);
  missTurn(g, 2);
  assert.equal(g.turn, 0);
  assert.equal(g.pending.type, null);
  assert.ok(viewFor(g, 0).playable.includes("KC"));
});

test("stacked 8s: 3 players, three 8s go round and skip over the layer", () => {
  const g = rig({ hands: [["8S", "8C", "8D", "KD", "9C"], ["3H", "4H"], ["5S", "6D"]], top: "7S" });
  playCards(g, 0, ["8S", "8C", "8D"]);
  assert.equal(g.pending.count, 3);
  missTurn(g, 1);
  assert.equal(g.turn, 2);
  missTurn(g, 2);
  assert.equal(g.turn, 1, "third miss skips over the layer and lands on the next player");
  assert.equal(g.pending.count, 1);
  missTurn(g, 1);
  assert.equal(g.turn, 2);
  assert.equal(g.pending.type, null);
});

test("stacked 8s: reconnect mid-stack keeps the layer, so the second miss stays with the opponent", () => {
  const g = rig({ hands: [["8S", "8C", "JC", "4H", "10H"], ["3H", "4S"]], top: "7S" });
  playCards(g, 0, ["8S", "8C"]);
  missTurn(g, 1);
  const saved = JSON.parse(JSON.stringify(g));
  assert.equal(saved.pending.by, 0);
  assert.equal(saved.turn, 1);
  missTurn(saved, 1);
  assert.equal(saved.turn, 0);
  assert.equal(saved.pending.type, null);
  const v = JSON.parse(JSON.stringify(viewFor(g, 1)));
  assert.equal(v.pending.by, 0);
  assert.equal(v.pending.count, 1);
});
