import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4833;

function open() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/ws");
    const inbox = [];
    const waiters = [];
    ws.on("message", (d) => {
      const m = JSON.parse(String(d));
      const i = waiters.findIndex((w) => w.pred(m));
      if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.res(m); }
      else inbox.push(m);
    });
    ws.on("open", () => resolve({
      ws,
      send: (o) => ws.send(JSON.stringify(o)),
      wait: (pred, ms = 3000) => new Promise((res, rej) => {
        const i = inbox.findIndex(pred);
        if (i >= 0) return res(inbox.splice(i, 1)[0]);
        const t = setTimeout(() => rej(new Error("timeout waiting")), ms);
        waiters.push({ pred, res: (m) => { clearTimeout(t); res(m); } });
      }),
      close: () => ws.close(),
    }));
    ws.on("error", reject);
  });
}

let child;
test.before(async () => {
  child = spawn(process.execPath, ["server/index.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), UBJ_BOT_TURN_MS: "150" }, stdio: "ignore" });
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch("http://127.0.0.1:" + PORT + "/api/info"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server did not start");
});
test.after(() => { if (child) child.kill(); });

test("host stake: slider/preset values sync to joined players; non-host cannot change", async () => {
  const a = await open();
  a.send({ type: "create", name: "Hosty" });
  const ja = await a.wait((m) => m.type === "joined");
  const b = await open();
  b.send({ type: "join", name: "Guest", code: ja.code });
  await b.wait((m) => m.type === "joined");
  const lobbyA = await a.wait((m) => m.type === "state" && m.lobby && m.lobby.players.length === 2);
  assert.equal(lobbyA.lobby.entryStake, 500);
  assert.equal(lobbyA.lobby.hostId, ja.id);

  a.send({ type: "setStake", stake: 750 });
  const s1 = await b.wait((m) => m.type === "state" && m.lobby && m.lobby.entryStake === 750);
  assert.equal(s1.lobby.entryStake, 750);

  a.send({ type: "setStake", stake: 2500 });
  const s2 = await b.wait((m) => m.type === "state" && m.lobby && m.lobby.entryStake === 2500);
  assert.equal(s2.lobby.entryStake, 2500);

  b.send({ type: "setStake", stake: 100 });
  a.send({ type: "setStake", stake: 75 }); // not a multiple of 50
  await new Promise((r) => setTimeout(r, 250));
  a.send({ type: "setStake", stake: 1000 });
  const s3 = await b.wait((m) => m.type === "state" && m.lobby && m.lobby.entryStake === 1000);
  assert.equal(s3.lobby.entryStake, 1000);

  const tv = await open();
  tv.send({ type: "tvWatch", code: ja.code });
  const tvm = await tv.wait((m) => m.type === "tv");
  assert.equal(tvm.lobby.entryStake, 1000);
  assert.equal(JSON.stringify(tvm).includes("\"hand\""), false);

  a.close(); b.close(); tv.close();
});

test("mid-game leave converts the seat to a bot and rejoin restores a seat", async () => {
  const a = await open();
  a.send({ type: "create", name: "Ann" });
  const ja = await a.wait((m) => m.type === "joined");
  const b = await open();
  b.send({ type: "join", name: "Ben", code: ja.code });
  const jb = await b.wait((m) => m.type === "joined");
  a.send({ type: "start" });
  const st = await a.wait((m) => m.type === "state" && m.game && m.lobby.phase === "play");
  assert.equal(st.game.pot, 500 * st.game.players.length);
  assert.ok(st.game.roundId);

  b.send({ type: "leave" });
  const after = await a.wait((m) => m.type === "state" && m.game && m.game.players.some((p) => p.id === jb.id && p.isBot));
  assert.equal(after.game.players.find((p) => p.id === jb.id).isBot, true);
  assert.equal(after.lobby.phase, "play");

  a.ws.close();
  const a2 = await open();
  a2.send({ type: "rejoin", code: ja.code, token: ja.token, playerId: ja.id, name: "Ann" });
  const rj = await a2.wait((m) => m.type === "joined");
  assert.equal(rj.id, ja.id);
  const back = await a2.wait((m) => m.type === "state" && m.game);
  assert.equal(back.lobby.phase, "play");
  const mine = back.game.players[back.game.you];
  assert.ok(Array.isArray(mine.hand));
  a2.close();
});

test("/tv serves the TV page, not a redirect", async () => {
  const r = await fetch("http://127.0.0.1:" + PORT + "/tv", { redirect: "manual" });
  assert.equal(r.status, 200);
  const t = await r.text();
  assert.match(t, /tv-qr/);
});
