import { chromium } from "/workspace/aoa_live_deploy/neon_pub_quiz/node_modules/playwright-core/index.mjs";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => { localStorage.setItem("aoa_welcome_done_v1", "1"); localStorage.setItem("ubj.orgHint.v1", "1"); localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Sam" })); });
const page = await ctx.newPage();
await page.goto("http://localhost:4791/play?demo=wait");
await page.waitForSelector("#hand .card");
await page.waitForTimeout(400);
const before = await page.evaluate(() => window.__ubj.order);
const pt = await page.evaluate((id) => {
  const el = document.querySelector('#hand .card[data-id="' + id + '"]');
  const r = el.getBoundingClientRect();
  return { x: r.left + 10, y: Math.min(innerHeight - 12, r.top + 28) };
}, before[1]);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(300);
await page.mouse.move(384, pt.y);
await page.waitForTimeout(1600);
const dbg = await page.evaluate(() => {
  const hand = document.getElementById('hand').getBoundingClientRect();
  const cards = [...document.querySelectorAll('#hand .card')].map(c => ({ id: c.dataset.id, left: c.style.left, base: c.dataset.baseLeft, lifted: c.classList.contains('lifted'), rectL: Math.round(c.getBoundingClientRect().left), w: c.offsetWidth }));
  const g = document.querySelector('.gapSlot');
  return { handL: hand.left, handW: hand.width, org: window.__ubj.org, scroll: window.__ubj.scrollX, gap: g && { left: g.style.left, w: g.style.width, gap: g.dataset.gap }, cards };
});
console.log(JSON.stringify(dbg, null, 1));
await browser.close();
