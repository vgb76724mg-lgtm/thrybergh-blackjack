import { chromium } from "/workspace/aoa_live_deploy/neon_pub_quiz/node_modules/playwright-core/index.mjs";
const OUT = "/workspace/uk_blackjack_previews";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => { localStorage.setItem("aoa_welcome_done_v1", "1"); localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Sam" })); });
const p = await ctx.newPage();
p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
await p.goto("http://localhost:4791/play?demo=ace");
await p.waitForSelector("#hand .card"); await p.waitForTimeout(600);
const pt = await p.evaluate(() => { const el = document.querySelector('#hand .card[data-id="AH"]'); const r = el.getBoundingClientRect(); const y = Math.min(innerHeight - 12, r.top + 30); for (let x = r.left + 4; x < r.right - 2; x += 3) { const h = document.elementFromPoint(x, y); if (h && h.closest('.card') === el) return { x, y }; } return { x: r.left + 8, y }; });
await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(500);
const info = {};
info.selected = await p.evaluate(() => {
  const card = document.querySelector('#hand .card[data-id="AH"]').getBoundingClientRect();
  const tb = document.querySelector('.tumbler').getBoundingClientRect();
  const A = document.querySelector('#hand .card[data-id="AH"] .r').getBoundingClientRect();
  const big = document.querySelector('#hand .card[data-id="AH"] .big');
  const sort = document.querySelector('#sortBtn').getBoundingClientRect();
  const hit = document.elementFromPoint(tb.left + tb.width / 2, tb.top + tb.height / 2);
  return { aceSuit: window.__ubj.aceSuit, card: { l: card.left, t: card.top, r: card.right }, tumbler: { l: tb.left, t: tb.top, r: tb.right, b: tb.bottom }, rankA: { l: A.left, t: A.top, b: A.bottom }, bigOpacity: getComputedStyle(big).opacity, bigText: big.textContent, sortBottom: sort.bottom, tumblerHit: hit.className, play: document.getElementById('playBtn').textContent };
});
await p.screenshot({ path: OUT + "/phone_ace_corner_v4.png" });
// tap down arrow on corner tumbler
await p.click('.tumbler .td'); await p.waitForTimeout(300);
info.afterDown = await p.evaluate(() => ({ aceSuit: window.__ubj.aceSuit, tumbler: document.querySelector('.ts').textContent, big: document.querySelector('#hand .card[data-id="AH"] .big').textContent, red: document.querySelector('#hand .card[data-id="AH"]').classList.contains('red'), play: document.getElementById('playBtn').textContent }));
await p.screenshot({ path: OUT + "/phone_ace_corner_v4_cycled.png" });
// swipe up on corner pip
const c = await p.$eval('.tumbler .ts', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.move(c.x, c.y + 10); await p.mouse.down(); await p.mouse.move(c.x, c.y - 15); await p.mouse.move(c.x, c.y - 35); await p.mouse.up(); await p.waitForTimeout(300);
info.afterSwipe = await p.evaluate(() => ({ aceSuit: window.__ubj.aceSuit, selected: window.__ubj.selected }));
await p.click('#playBtn'); await p.waitForTimeout(700);
info.afterPlay = await p.evaluate(() => ({ top: window.__ubj.game.top.id, suit: window.__ubj.game.activeSuit, phase: window.__ubj.game.phase, modal: !document.getElementById('suitPicker').classList.contains('hidden') }));
await browser.close();
console.log(JSON.stringify({ info, errors }, null, 1));
