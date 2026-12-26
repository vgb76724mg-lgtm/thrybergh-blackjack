import { chromium } from "/workspace/aoa_live_deploy/neon_pub_quiz/node_modules/playwright-core/index.mjs";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => { localStorage.setItem("aoa_welcome_done_v1", "1"); localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Sam" })); });
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://localhost:4791/play?demo=wait");
await page.waitForSelector("#hand .card");
await page.waitForTimeout(600);
async function strip(id) {
  return page.evaluate((id) => {
    const el = document.querySelector('#hand .card[data-id="' + id + '"]');
    const r = el.getBoundingClientRect();
    const y = Math.min(innerHeight - 12, r.top + 30);
    for (let x = r.left + 4; x < r.right - 2; x += 3) { const h = document.elementFromPoint(x, y); if (h && h.closest('.card') === el) return { x, y }; }
    return { x: r.left + 8, y };
  }, id);
}
const before = await page.evaluate(() => window.__ubj.order);
const id = before[6];
let pt = await strip(id);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(320); await page.mouse.up(); await page.waitForTimeout(250);
const sticky = await page.evaluate(() => window.__ubj.org);
// tap far-left gap if present, else leftmost visible gap that is not current
const gaps = await page.evaluate(() => [...document.querySelectorAll('.gapSlot')].map(g => { const r = g.getBoundingClientRect(); return { gap: g.dataset.gap, x: r.left + r.width/2, y: Math.min(innerHeight-8, r.top + 28), l: r.left }; }));
// only one gap element exists; move it by... tapping current gap is home. Drag sticky card? Spec: tapping the glowing gap tucks.
// Slide the sticky lifted card to the far left first, then release keeps? release after move tucks. So instead pointer drag sticky then...
// Tap a card's left edge? Let's drag the floating card to far left without releasing into tuck? pointer down on lifted starts new gesture.
const lifted = await strip(id);
await page.mouse.move(lifted.x, lifted.y); await page.mouse.down();
for (let k = 1; k <= 16; k++) { await page.mouse.move(lifted.x - k * 16, lifted.y); await page.waitForTimeout(20); }
const mid = await page.evaluate(() => ({ org: window.__ubj.org, gap: document.querySelector('.gapSlot') && document.querySelector('.gapSlot').dataset.gap, order: window.__ubj.order }));
await page.screenshot({ path: "/workspace/uk_blackjack_previews/phone_gap_tuck_v5_left.png" });
await page.mouse.up(); await page.waitForTimeout(300);
const afterLeft = await page.evaluate(() => window.__ubj.order);

// sticky then tap a different gap: hold release, then if gap is home, drag? 
const order2 = await page.evaluate(() => window.__ubj.order);
const id2 = order2[4];
pt = await strip(id2);
await page.mouse.move(pt.x, pt.y); await page.mouse.down(); await page.waitForTimeout(340); await page.mouse.up(); await page.waitForTimeout(200);
const st2 = await page.evaluate(() => window.__ubj.org);
// move sticky by grabbing lifted and sliding, then release tucks. For tap-gap, we need the gap to be elsewhere.
// The gap follows the lifted card only while dragging. In sticky, gap stays at home.
// So tap-to-gap only tucks into the slot shown. If slot is home, order unchanged but tuck still happens.
const gapNow = await page.evaluate(() => { const g = document.querySelector('.gapSlot'); if (!g) return null; const r = g.getBoundingClientRect(); return { gap: g.dataset.gap, x: r.left + r.width/2, y: Math.min(innerHeight-8, r.top+30) }; });
if (gapNow) { await page.mouse.click(gapNow.x, gapNow.y); await page.waitForTimeout(250); }
const afterTap = await page.evaluate(() => ({ order: window.__ubj.order, org: window.__ubj.org, gap: !!document.querySelector('.gapSlot') }));
console.log(JSON.stringify({ before, id, sticky, gaps, mid, afterLeft, order2, id2, st2, gapNow, afterTap, errors }, null, 1));
await browser.close();
