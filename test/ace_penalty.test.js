
import test from "node:test";
import assert from "node:assert/strict";
import { createGame, playCards, canLead, viewFor } from "../shared/engine.js";

function rig({ hands, top = "7D", suit = null, pending = null }) {
  const players = hands.map((_, i) => ({ id: "p" + i, name: "P" + i, isBot: i > 0 }));
  const g = createGame({ players, settings: {}, rng: () => 0.42 });
  const C = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });
  g.players.forEach((p, i) => { p.hand = (hands[i] || []).map(C); });
  g.discard = [C(top)];
  g.activeSuit = suit || top.slice(-1);
  g.turn = 0;
  g.phase = "play";
  g.pending = pending || { type: null, count: 0 };
  return g;
}

test("Ace is wild on a normal turn against any suit and any rank", () => {
  for (const top of ["9D", "2H", "KS", "8C", "QC"]) {
    const g = rig({ hands: [["AH", "3S"], ["4C", "5D"]], top });
    g.pending = { type: null, count: 0 };
    assert.equal(canLead(g, g.players[0].hand[0]), true, "Ace should lead on " + top);
    const v = viewFor(g, 0);
    assert.ok(v.playable.includes("AH"), "playable should include Ace on " + top);
  }
});

test("pickup penalty locks an Ace until a 2 is stacked or cards are picked up", () => {
  const g = rig({ hands: [["AH", "JH", "QD"], ["4C"]], top: "2H", pending: { type: "two", count: 6 } });
  assert.equal(canLead(g, g.players[0].hand[0]), false);
  assert.equal(playCards(g, 0, ["AH"]).ok, false);
  const v = viewFor(g, 0);
  assert.equal(v.playable.includes("AH"), false);
});
