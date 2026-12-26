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
const pt = await strip(before[1]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(300);
for (let k = 1; k <= 16; k++) { await page.mouse.move(Math.min(384, pt.x + k * 22), pt.y); await page.waitForTimeout(20); }
await page.mouse.move(384, pt.y);
await page.waitForTimeout(1400);
const held = await page.evaluate(() => ({ org: window.__ubj.org, gap: document.querySelector('.gapSlot')?.dataset.gap, scroll: window.__ubj.scrollX, max: window.__ubj.maxScroll }));
await page.mouse.up(); await page.waitForTimeout(300);
const after = await page.evaluate(() => window.__ubj.order);
console.log(JSON.stringify({ before, held, after, errors }, null, 1));
await browser.close();
