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
  await page.waitForTimeout(700);
  return page;
}
async function strip(page, id) {
  return page.evaluate((id) => {
    const el = document.querySelector('#hand .card[data-id="' + id + '"]');
    const r = el.getBoundingClientRect();
    const y = Math.min(innerHeight - 12, r.top + 30);
    for (let x = r.left + 4; x < r.right - 2; x += 3) { const h = document.elementFromPoint(x, y); if (h && h.closest('.card') === el) return { x, y }; }
    return { x: r.left + 8, y };
  }, id);
}
const info = {};
// opponent's turn: hold & slide
let p = await phone("wait");
info.turn = await p.evaluate(() => ({ canPlay: window.__ubj.game.canPlay, status: document.getElementById("status").textContent }));
const before = await p.evaluate(() => window.__ubj.order);
info.before = before;
let pt = await strip(p, before[1]);
await p.mouse.move(pt.x, pt.y); await p.mouse.down();
await p.waitForTimeout(320);
info.heldOrg = await p.evaluate(() => window.__ubj.org);
// slide to the right across several cards
for (let k = 1; k <= 12; k++) { await p.mouse.move(pt.x + k * 14, pt.y - Math.min(20, k * 2)); await p.waitForTimeout(30); }
await p.waitForTimeout(200);
info.duringDrag = await p.evaluate(() => ({ org: window.__ubj.org, gap: !!document.querySelector('.gapSlot'), gapBox: (() => { const g = document.querySelector('.gapSlot'); if (!g) return null; const r = g.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width) }; })(), lifted: (() => { const c = document.querySelector('.card.lifted'); if (!c) return null; const r = c.getBoundingClientRect(); return { id: c.dataset.id, t: Math.round(r.top) }; })() }));
await p.screenshot({ path: OUT + "/phone_gap_tuck_v5.png" });
await p.mouse.up(); await p.waitForTimeout(400);
info.afterRelease = await p.evaluate(() => ({ order: window.__ubj.order, org: window.__ubj.org, gapLeft: !!document.querySelector('.gapSlot'), sort: document.getElementById('sortBtn').dataset.mode }));
await p.screenshot({ path: OUT + "/phone_gap_tuck_v5_after.png" });

// quick tap still selects
pt = await strip(p, info.afterRelease.order[3]);
await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(250);
info.tapSelect = await p.evaluate(() => window.__ubj.selected);
// raised card slide -> organise
const sel = info.tapSelect[0];
pt = await strip(p, sel);
await p.mouse.move(pt.x, pt.y); await p.mouse.down();
for (let k = 1; k <= 8; k++) { await p.mouse.move(pt.x - k * 12, pt.y); await p.waitForTimeout(25); }
info.raisedSlide = await p.evaluate(() => window.__ubj.org);
await p.mouse.up(); await p.waitForTimeout(300);
info.raisedSlideAfter = await p.evaluate(() => ({ order: window.__ubj.order, org: window.__ubj.org }));
// hold and release without moving -> sticky, then tap gap
pt = await strip(p, info.raisedSlideAfter.order[5]);
await p.mouse.move(pt.x, pt.y); await p.mouse.down(); await p.waitForTimeout(320); await p.mouse.up(); await p.waitForTimeout(250);
info.sticky = await p.evaluate(() => ({ org: window.__ubj.org, gaps: document.querySelectorAll('.gapSlot').length }));
await p.screenshot({ path: OUT + "/phone_gap_tuck_v5_sticky.png" });
const gb = await p.evaluate(() => { const g = document.querySelector('.gapSlot'); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: Math.min(innerHeight - 10, r.top + 30), gap: g.dataset.gap }; });
if (gb) { await p.mouse.click(gb.x, gb.y); await p.waitForTimeout(300); }
info.afterGapTap = { gb, ...(await p.evaluate(() => ({ order: window.__ubj.order, org: window.__ubj.org }))) };
// nudge buttons still work
pt = await strip(p, (await p.evaluate(() => window.__ubj.order))[2]); await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(200);
const nb = await p.evaluate(() => ({ order: window.__ubj.order, sel: window.__ubj.selected }));
if (await p.$eval('#moveR', (e) => !e.classList.contains('hidden'))) await p.click('#moveR');
info.nudge = { before: nb, after: await p.evaluate(() => window.__ubj.order) };
await p.close();

// ace scroller still works
p = await phone("ace");
pt = await strip(p, "AH"); await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(400);
await p.click('.tumbler .td'); await p.waitForTimeout(250);
info.ace = await p.evaluate(() => ({ selected: window.__ubj.selected, aceSuit: window.__ubj.aceSuit, org: window.__ubj.org }));
await p.close();

// flick up still plays on own turn
p = await phone("hand");
pt = await strip(p, "7H");
await p.mouse.move(pt.x, pt.y); await p.mouse.down();
for (let k = 1; k <= 12; k++) await p.mouse.move(pt.x, pt.y - k * 12);
await p.mouse.up(); await p.waitForTimeout(500);
info.flickPlay = await p.evaluate(() => ({ top: window.__ubj.game.top.id }));
// quick sideways swipe scrolls wide hand? (8 cards fit) skip
await p.close();
await browser.close();
console.log(JSON.stringify({ info, errors }, null, 1));
