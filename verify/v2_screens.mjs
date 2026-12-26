import { chromium } from "/workspace/aoa_live_deploy/neon_pub_quiz/node_modules/playwright-core/index.mjs";
const OUT = "/workspace/uk_blackjack_previews";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
async function phone(demo) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { localStorage.setItem("aoa_welcome_done_v1", "1"); localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Sam" })); });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(demo + " console: " + m.text()); });
  page.on("pageerror", (e) => errors.push(demo + " pageerror: " + e.message));
  await page.goto("http://localhost:4791/play?demo=" + demo);
  await page.waitForSelector("#hand .card", { timeout: 8000 });
  await page.waitForTimeout(600);
  return page;
}
async function strip(page, id, dy = 30) {
  return page.evaluate(([id, dy]) => {
    const el = document.querySelector('#hand .card[data-id="' + id + '"]');
    const r = el.getBoundingClientRect();
    const y = Math.min(innerHeight - 12, r.top + dy);
    for (let x = r.left + 4; x < r.right - 2; x += 3) { const hit = document.elementFromPoint(x, y); if (hit && hit.closest('.card') === el) return { x, y }; }
    return { x: r.left + 8, y };
  }, [id, dy]);
}
const info = {};
// hand v2
let p = await phone("hand");
await p.screenshot({ path: OUT + "/phone_hand_v2.png" });
// flick up gently selects
let pt = await strip(p, "7H");
await p.mouse.move(pt.x, pt.y); await p.mouse.down();
for (let k = 1; k <= 6; k++) await p.mouse.move(pt.x, pt.y - k * 8);
await p.mouse.up(); await p.waitForTimeout(300);
info.gentleFlick = await p.evaluate(() => ({ selected: window.__ubj.selected, top: window.__ubj.game.top.id }));
// firmer throw plays
await p.mouse.move(pt.x, pt.y); await p.mouse.down();
for (let k = 1; k <= 12; k++) await p.mouse.move(pt.x, pt.y - k * 12);
await p.mouse.up(); await p.waitForTimeout(500);
info.firmThrow = await p.evaluate(() => ({ top: window.__ubj.game.top.id, suit: window.__ubj.game.activeSuit, selected: window.__ubj.selected }));
await p.close();

// ace scroller
p = await phone("ace");
pt = await strip(p, "AH");
await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(400);
info.aceSelected = await p.evaluate(() => ({ selected: window.__ubj.selected, aceSuit: window.__ubj.aceSuit, tumblerVisible: !!document.querySelector('[data-testid=ace-tumbler]'), play: document.getElementById("playBtn").textContent }));
await p.screenshot({ path: OUT + "/phone_ace_scroller.png" });
// tap down arrow
await p.click(".tumbler .td"); await p.waitForTimeout(250);
info.afterDown = await p.evaluate(() => ({ aceSuit: window.__ubj.aceSuit, shown: document.querySelector('[data-testid=ace-suit]').textContent, red: document.querySelector('#hand .card[data-id=AH]').classList.contains("red"), play: document.getElementById("playBtn").textContent }));
// swipe up on tumbler
const tb = await p.$eval(".tumbler .ts", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.move(tb.x, tb.y + 12); await p.mouse.down(); await p.mouse.move(tb.x, tb.y - 20); await p.mouse.move(tb.x, tb.y - 40); await p.mouse.up(); await p.waitForTimeout(250);
info.afterSwipe = await p.evaluate(() => ({ aceSuit: window.__ubj.aceSuit, selected: window.__ubj.selected, shown: document.querySelector('[data-testid=ace-suit]').textContent }));
await p.click(".tumbler .tu"); await p.waitForTimeout(250);
info.afterUp = await p.evaluate(() => ({ aceSuit: window.__ubj.aceSuit, shown: document.querySelector('[data-testid=ace-suit]').textContent }));
await p.screenshot({ path: OUT + "/phone_ace_scroller_cycled.png" });
await p.click("#playBtn"); await p.waitForTimeout(700);
info.afterAcePlay = await p.evaluate(() => ({ top: window.__ubj.game.top.id, suit: window.__ubj.game.activeSuit, phase: window.__ubj.game.phase, modal: !document.getElementById("suitPicker").classList.contains("hidden"), strip: !document.getElementById("suitStrip").classList.contains("hidden"), badge: document.getElementById("suitBadge").textContent }));
await p.screenshot({ path: OUT + "/phone_ace_played.png" });
await p.close();

// opponent turn reorder
p = await phone("wait");
const before = await p.evaluate(() => window.__ubj.order);
pt = await strip(p, before[0]);
await p.mouse.move(pt.x, pt.y); await p.mouse.down();
for (let k = 1; k <= 10; k++) await p.mouse.move(pt.x + k * 12, pt.y);
await p.mouse.up(); await p.waitForTimeout(300);
const after = await p.evaluate(() => window.__ubj.order);
info.reorderOnOpponentTurn = { canPlay: await p.evaluate(() => window.__ubj.game.canPlay), status: await p.textContent("#status"), before, after, changed: JSON.stringify(before) !== JSON.stringify(after) };
// sort on opponent turn
await p.click("#sortBtn");
info.sortOnOpponentTurn = await p.evaluate(() => ({ mode: document.getElementById("sortBtn").dataset.mode, order: window.__ubj.order }));
// select a card then nudge with arrows on opponent turn
pt = await strip(p, "KD"); await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(200);
const o1 = await p.evaluate(() => window.__ubj.order);
const mv = await p.$("#moveL"); if (mv && await mv.isVisible()) await mv.click();
info.nudgeOnOpponentTurn = { selected: await p.evaluate(() => window.__ubj.selected), before: o1, after: await p.evaluate(() => window.__ubj.order) };
// glide
info.glide = await p.evaluate(() => ({ maxScroll: window.__ubj.maxScroll, visible: !document.getElementById("glideRow").classList.contains("hidden") }));
await p.$eval("#glide", (e) => { e.value = "100"; e.dispatchEvent(new Event("input")); });
await p.waitForTimeout(300);
info.glide.after = await p.evaluate(() => window.__ubj.scrollX);
await p.screenshot({ path: OUT + "/phone_opponent_turn_glide.png" });
await p.close();

// settings feel sliders persist
p = await phone("hand");
await p.click("#gear");
await p.$eval("#optPeek", (e) => { e.value = "104"; e.dispatchEvent(new Event("input")); });
await p.$eval("#optFlick", (e) => { e.value = "80"; e.dispatchEvent(new Event("input")); });
await p.reload(); await p.waitForTimeout(800);
await p.click("#gear");
info.feel = await p.evaluate(() => ({ peek: document.getElementById("optPeek").value, flick: document.getElementById("optFlick").value, cssPeek: getComputedStyle(document.documentElement).getPropertyValue("--peek") }));
await p.screenshot({ path: OUT + "/phone_settings_v2.png" });
await p.close();
await browser.close();
console.log(JSON.stringify({ info, errors }, null, 1));
