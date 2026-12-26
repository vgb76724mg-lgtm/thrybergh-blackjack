import { chromium } from "/workspace/aoa_live_deploy/neon_pub_quiz/node_modules/playwright-core/index.mjs";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => { localStorage.setItem("aoa_welcome_done_v1", "1"); localStorage.setItem("ubj.orgHint.v1", "1"); localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Sam" })); });
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://localhost:4791/play?demo=wait");
await page.waitForSelector("#hand .card");
await page.waitForTimeout(500);
async function strip(id) {
  return page.evaluate((id) => {
    const el = document.querySelector('#hand .card[data-id="' + id + '"]');
    const r = el.getBoundingClientRect();
    const y = Math.min(innerHeight - 12, r.top + 28);
    for (let x = r.left + 4; x < r.right - 2; x += 3) { const h = document.elementFromPoint(x, y); if (h && h.closest('.card') === el) return { x, y }; }
    return { x: r.left + 8, y };
  }, id);
}
const before = await page.evaluate(() => window.__ubj.order);
let pt = await strip(before[5]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(300);
for (let k = 1; k <= 18; k++) { await page.mouse.move(Math.max(8, pt.x - k * 18), pt.y); await page.waitForTimeout(25); }
const leftDrag = await page.evaluate(() => ({ org: window.__ubj.org, gap: document.querySelector('.gapSlot')?.dataset.gap, scroll: window.__ubj.scrollX, max: window.__ubj.maxScroll }));
await page.mouse.up(); await page.waitForTimeout(250);
const afterLeft = await page.evaluate(() => window.__ubj.order);

const mid = await page.evaluate(() => window.__ubj.order);
pt = await strip(mid[0]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(300);
for (let k = 1; k <= 20; k++) { await page.mouse.move(Math.min(382, pt.x + k * 20), pt.y); await page.waitForTimeout(25); }
const rightDrag = await page.evaluate(() => ({ org: window.__ubj.org, gap: document.querySelector('.gapSlot')?.dataset.gap, scroll: window.__ubj.scrollX }));
await page.mouse.up(); await page.waitForTimeout(250);
const afterRight = await page.evaluate(() => window.__ubj.order);

// sticky grab and slide
const o3 = await page.evaluate(() => window.__ubj.order);
pt = await strip(o3[3]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(320); await page.mouse.up(); await page.waitForTimeout(200);
const sticky = await page.evaluate(() => window.__ubj.org);
pt = await strip(o3[3]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down();
for (let k = 1; k <= 10; k++) { await page.mouse.move(pt.x - k * 14, pt.y); await page.waitForTimeout(20); }
const stickyDrag = await page.evaluate(() => window.__ubj.org);
await page.mouse.up(); await page.waitForTimeout(250);
const afterStickyDrag = await page.evaluate(() => ({ order: window.__ubj.order, org: window.__ubj.org }));

// quick sideways swipe should not organise
const o4 = await page.evaluate(() => ({ order: window.__ubj.order, scroll: window.__ubj.scrollX, max: window.__ubj.maxScroll }));
pt = await strip(o4.order[2]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down();
for (let k = 1; k <= 8; k++) { await page.mouse.move(pt.x - k * 16, pt.y); await page.waitForTimeout(12); }
const swipe = await page.evaluate(() => ({ org: window.__ubj.org, scroll: window.__ubj.scrollX, order: window.__ubj.order }));
await page.mouse.up(); await page.waitForTimeout(150);

console.log(JSON.stringify({ before, leftDrag, afterLeft, mid, rightDrag, afterRight, o3, sticky, stickyDrag, afterStickyDrag, o4, swipe, errors }, null, 1));
await browser.close();
