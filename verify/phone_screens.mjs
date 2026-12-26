import { chromium } from "/workspace/aoa_live_deploy/neon_pub_quiz/node_modules/playwright-core/index.mjs";
const OUT = "/workspace/uk_blackjack_previews";
const BASE = "http://localhost:4791";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
async function phone(demo) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    localStorage.setItem("aoa_welcome_done_v1", "1");
    localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ v: 1, playerName: "Sam", setupSeen: true }));
    localStorage.setItem("aoa_wallet_mock_v1", JSON.stringify({ chips: 5000, playerName: "Sam" }));
  });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(demo + " console: " + m.text()); });
  page.on("pageerror", (e) => errors.push(demo + " pageerror: " + e.message));
  await page.goto(BASE + "/play?demo=" + demo);
  await page.waitForSelector("#table:not(.hidden)", { timeout: 8000 });
  await page.waitForSelector("#hand .card", { timeout: 8000 });
  await page.waitForTimeout(700);
  return page;
}
async function tapCard(page, id) {
  const pt = await page.evaluate((id) => {
    const el = document.querySelector('#hand .card[data-id="' + id + '"]');
    const r = el.getBoundingClientRect();
    const cards = [...document.querySelectorAll('#hand .card')].map((c) => ({ c, r: c.getBoundingClientRect(), z: +c.style.zIndex }));
    const y = Math.min(innerHeight - 12, r.top + 30);
    for (let x = r.left + 4; x < r.right - 2; x += 3) {
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.closest('.card') === el) return { x, y };
    }
    return { x: r.left + 8, y };
  }, id);
  await page.mouse.click(pt.x, pt.y);
}
const info = {};
// 1 hand
let p = await phone("hand");
info.hand = await p.evaluate(() => {
  const cards = [...document.querySelectorAll("#hand .card")].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.id, w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), visible: Math.round(innerHeight - r.top), cls: el.className }; });
  const felt = document.querySelector("#felt").getBoundingClientRect();
  return { cards, feltBottom: Math.round(felt.bottom), handTop: Math.round(document.querySelector("#hand").getBoundingClientRect().top), status: document.querySelector("#status").textContent, sort: document.querySelector("#sortBtn").textContent };
});
await p.screenshot({ path: OUT + "/phone_hand.png" });

// drag reorder test: drag first card to the right
const before = await p.evaluate(() => window.__ubj.order);
const c0 = await p.$("#hand .card");
const b0 = await c0.boundingBox();
await p.mouse.move(b0.x + 20, b0.y + 30); await p.mouse.down();
for (let k = 1; k <= 10; k++) await p.mouse.move(b0.x + 20 + k * 14, b0.y + 30);
await p.mouse.up();
await p.waitForTimeout(300);
const after = await p.evaluate(() => window.__ubj.order);
info.drag = { before, after, changed: JSON.stringify(before) !== JSON.stringify(after), selectedAfterDrag: await p.evaluate(() => window.__ubj.selected) };
// sort toggle
await p.click("#sortBtn");
info.sortAfter = await p.evaluate(() => ({ mode: document.querySelector("#sortBtn").dataset.mode, order: window.__ubj.order }));
await p.click("#sortBtn");
info.sortAfter2 = await p.evaluate(() => ({ mode: document.querySelector("#sortBtn").dataset.mode, order: window.__ubj.order }));
await p.close();

// 2 multi select
p = await phone("multi");
for (const id of ["7H", "7C", "7S"]) { await tapCard(p, id); await p.waitForTimeout(250); }
await p.waitForTimeout(400);
info.multi = await p.evaluate(() => ({ selected: window.__ubj.selected, play: document.querySelector("#playBtn").textContent, disabled: document.querySelector("#playBtn").disabled, badges: [...document.querySelectorAll("#hand .ord")].map((b) => b.textContent), moveBtns: !document.querySelector("#moveL").classList.contains("hidden") }));
await p.screenshot({ path: OUT + "/phone_multi_select.png" });
// play the three 7s, check top is last tapped
await p.click("#playBtn"); await p.waitForTimeout(500);
info.afterMultiPlay = await p.evaluate(() => ({ top: window.__ubj.game.top.id, suit: window.__ubj.game.activeSuit, count: window.__ubj.game.players[window.__ubj.game.you].count }));
await p.close();

// 3 ace picker
p = await phone("ace");
await tapCard(p, "AH"); await p.waitForTimeout(300);
await p.click("#playBtn");
await p.waitForSelector("#suitPicker:not(.hidden)", { timeout: 5000 });
await p.waitForTimeout(500);
info.ace = await p.evaluate(() => ({ phase: window.__ubj.game.phase, buttons: [...document.querySelectorAll(".suitBtn")].map((b) => b.textContent.trim()) }));
await p.screenshot({ path: OUT + "/phone_ace_suit_picker.png" });
await p.click('.suitBtn[data-suit="H"]'); await p.waitForTimeout(500);
info.afterSuit = await p.evaluate(() => ({ phase: window.__ubj.game.phase, suit: window.__ubj.game.activeSuit, pickerHidden: document.querySelector("#suitPicker").classList.contains("hidden") }));
await p.close();

// welcome card + reserved name + room flow
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push("welcome console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("welcome pageerror: " + e.message));
  await page.goto(BASE + "/play");
  await page.waitForTimeout(800);
  info.welcomeShown = await page.evaluate(() => !!document.getElementById("aoaWelcome"));
  if (info.welcomeShown) {
    await page.fill("#awwName", "Gavin"); await page.click("#awwPlay"); await page.waitForTimeout(200);
    info.reservedMsg = await page.evaluate(() => document.getElementById("awwErr").textContent);
    await page.fill("#awwName", "Sam"); await page.click("#awwPlay"); await page.waitForTimeout(400);
  }
  await page.screenshot({ path: OUT + "/phone_lobby.png" });
  await page.click("#createBtn");
  await page.waitForSelector("#roomPanel:not(.hidden)", { timeout: 5000 });
  const code = await page.textContent("#roomCode");
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx2.addInitScript(() => { localStorage.setItem("aoa_welcome_done_v1", "1"); localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Jo" })); });
  const p2 = await ctx2.newPage();
  p2.on("pageerror", (e) => errors.push("p2 pageerror: " + e.message));
  await p2.goto(BASE + "/play?room=" + code.trim());
  await p2.waitForTimeout(1200);
  info.room = { code: code.trim(), hostPlayers: await page.$$eval("#roomPlayers .rp", (els) => els.map((e) => e.textContent)), guestPlayers: await p2.$$eval("#roomPlayers .rp", (els) => els.map((e) => e.textContent)) };
  await page.click("#botPlus"); await page.waitForTimeout(300);
  await page.click("#startBtn");
  await page.waitForSelector("#table:not(.hidden)", { timeout: 5000 });
  await p2.waitForSelector("#table:not(.hidden)", { timeout: 5000 });
  info.room.started = { host: await page.$$eval("#hand .card", (e) => e.length), guest: await p2.$$eval("#hand .card", (e) => e.length), opps: await page.$$eval("#opponents .opp", (e) => e.length) };
  // reserved name via server directly
  info.room.guestName = await p2.evaluate(() => window.__ubj.lobby.players.map((p) => p.name));
  await page.screenshot({ path: OUT + "/phone_room_game.png" });
}
// settings / owner
{
  const p = await phone("hand");
  await p.click("#gear");
  await p.fill("#pinIn", "4444"); await p.click("#pinBtn"); await p.waitForTimeout(400);
  info.owner = await p.evaluate(() => ({ unlocked: !document.querySelector("#ownerPanel").classList.contains("hidden"), hub: document.querySelector(".hubLink").textContent, mic: document.querySelector("#optMic").checked }));
  await p.screenshot({ path: OUT + "/phone_settings.png" });
  await p.close();
}
await browser.close();
console.log(JSON.stringify({ info, errors }, null, 1));
