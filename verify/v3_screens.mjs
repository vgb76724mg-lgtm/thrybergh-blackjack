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
const rects = (page) => page.evaluate(() => {
  const R = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) }; };
  const out = { opponents: R("#opponents"), felt: R("#felt"), draw: R("#drawPile"), pile: R("#topCard"), status: R("#status"), controls: R("#controls"), sort: R("#sortBtn"), tools: R(".handTools"), hand: R("#hand") };
  out.cards = [...document.querySelectorAll("#hand .card")].map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
  const tb = document.querySelector(".tumbler"); if (tb) { const r = tb.getBoundingClientRect(); out.tumbler = { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) }; }
  // overlap checks: is sort button or controls hit by lifted cards?
  const hits = [];
  for (const sel of ["#sortBtn", "#playBtn", "#pickupBtn", "#lastBtn", "#moveL", "#moveR"]) {
    const e = document.querySelector(sel); if (!e || e.classList.contains("hidden")) continue;
    const r = e.getBoundingClientRect();
    for (const [x, y] of [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]) {
      const h = document.elementFromPoint(x, y);
      if (!(h === e || e.contains(h))) hits.push({ sel, x: Math.round(x), y: Math.round(y), by: h ? h.className + " " + ((h.closest(".card") || {}).dataset || {}).id : null });
    }
  }
  out.buttonCoveredBy = hits;
  return out;
});
const info = {};
let p = await phone("hand");
await p.screenshot({ path: OUT + "/phone_hand_v3.png" });
info.hand = await rects(p);
await p.close();
p = await phone("ace");
await p.evaluate(() => window.__ubj.select(["AH"]));
await p.waitForTimeout(500);
await p.screenshot({ path: OUT + "/phone_ace_scroller_v3.png" });
info.ace = await rects(p);
info.ace.state = await p.evaluate(() => ({ selected: window.__ubj.selected, aceSuit: window.__ubj.aceSuit }));
await p.close();
// multi-select lifted
p = await phone("multi");
await p.evaluate(() => window.__ubj.select(["7H", "7C", "7S"]));
await p.waitForTimeout(500);
await p.screenshot({ path: OUT + "/phone_multi_v3.png" });
info.multi = await rects(p);
await p.close();
await browser.close();
console.log(JSON.stringify({ info, errors }, null, 1));
