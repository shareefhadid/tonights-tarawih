// Records the demo video's screen captures against the live site (run by .github/workflows/demo-capture.yml).
// Creates a demo masjid with three numbered nights; the private edit link is blurred and never written out.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const O = "https://tonights-tarawih.shareefhadid.workers.dev", OUT = "demo/captures";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch();
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] };
const DESK = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 };
const marks = {};
// Tap ripple so viewers see where each tap lands; blur the private edit link.
const INIT = `addEventListener("DOMContentLoaded",()=>{const s=document.createElement("style");s.textContent="#plink,.priv code{filter:blur(6px)}.__tap{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(120,120,120,.35);pointer-events:none;z-index:99999;animation:__t .55s ease-out forwards}@keyframes __t{from{transform:scale(.4);opacity:1}to{transform:scale(1.3);opacity:0}}";document.head.append(s)});
addEventListener("pointerdown",e=>{const d=document.createElement("div");d.className="__tap";d.style.left=e.clientX+"px";d.style.top=e.clientY+"px";document.body.append(d);setTimeout(()=>d.style.display="none",600)},true);`;
const wait = (p, ms) => p.waitForTimeout(ms);
const glide = async (p, dy, ms = 1400) => { await p.evaluate(([dy, ms]) => new Promise((r) => { const y0 = scrollY, t0 = performance.now(); const f = (t) => { const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; scrollTo(0, y0 + dy * e); k < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }), [dy, ms]); await wait(p, 250); };
const toEl = async (p, sel, off = 90) => { const y = await p.$eval(sel, (e, off) => e.getBoundingClientRect().top - off, off); await glide(p, y, Math.min(1800, 500 + Math.abs(y))); };
const tap = async (p, sel) => { await p.locator(sel).first().scrollIntoViewIfNeeded(); await wait(p, 250); await p.locator(sel).first().tap(); };
const type = async (p, sel, text) => { await tap(p, sel); await p.locator(sel).first().pressSequentially(text, { delay: 55 }); await wait(p, 300); };
// Records with a CDP screencast (device pixels, so phone clips stay sharp at 2x); frames + timestamps go to an ffconcat list.
async function clip(name, opts, fn) {
  const ctx = await b.newContext({ ...opts, colorScheme: "light" });
  await ctx.addInitScript(INIT);
  const p = await ctx.newPage(), m = [], dir = `${OUT}/${name}`, list = [];
  mkdirSync(dir, { recursive: true });
  const cdp = await ctx.newCDPSession(p);
  let t0 = null, last = null;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const t = metadata.timestamp; if (t0 === null) t0 = t;
    const f = `${String(list.length).padStart(5, "0")}.jpg`;
    writeFileSync(`${dir}/${f}`, Buffer.from(data, "base64"));
    list.push([f, t - t0]); last = t;
  });
  const w = opts.viewport.width * opts.deviceScaleFactor, h = opts.viewport.height * opts.deviceScaleFactor;
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: w, maxHeight: h, everyNthFrame: 1 });
  const start = Date.now();
  const mark = (label) => m.push([label, (Date.now() - start) / 1000]);
  const ret = await fn(p, mark, ctx);
  await wait(p, 800);
  await cdp.send("Page.stopScreencast");
  const end = (Date.now() - start) / 1000;
  let txt = "ffconcat version 1.0\n";
  list.forEach(([f, t], i) => { txt += `file ${f}\nduration ${((i + 1 < list.length ? list[i + 1][1] : Math.max(t + 0.04, end)) - t).toFixed(3)}\n`; });
  txt += `file ${list.at(-1)[0]}\n`;
  writeFileSync(`${dir}/frames.txt`, txt);
  await ctx.close();
  marks[name] = m; console.log("CLIP", name, list.length, "frames", JSON.stringify(m));
  return ret;
}

// 1. Landing page on desktop.
await clip("01-home-desktop", DESK, async (p, mark) => {
  await p.goto(O + "/", { waitUntil: "networkidle" }); mark("loaded"); await wait(p, 2500);
  await glide(p, 520, 2200); mark("form"); await wait(p, 2000);
  await glide(p, 600, 2200); mark("examples"); await wait(p, 2200);
});

// 2. An imam makes a masjid page (phone).
const edit = await clip("02-make-masjid", PHONE, async (p, mark) => {
  await p.goto(O + "/m", { waitUntil: "networkidle" }); mark("loaded"); await wait(p, 1500);
  await type(p, 'input[name="name"]', "Riverside Masjid");
  await type(p, 'input[name="donate"]', "https://example.org/donate");
  await type(p, 'input[name="goal"]', "50000");
  await p.selectOption('select[name="currency"]', "CAD"); await wait(p, 400);
  await type(p, 'input[name="raised"]', "18500"); mark("filled");
  await tap(p, 'form button[type="submit"]'); await p.waitForURL(/\/edit\//); await p.waitForLoadState("networkidle"); mark("created");
  await wait(p, 2500);
  return p.url().split("?")[0];
});

// Nights 7 and 8 posted off camera, so the masjid already has a history and tonight continues from it.
{
  const ctx = await b.newContext(), r = ctx.request;
  const [, mid, k] = /\/m\/([^/]+)\/edit\/([^/]+)/.exec(edit);
  for (const [night, sj] of [["7", "7"], ["8", "8"]])
    console.log("POST night", night, (await r.post(O + "/go", { form: { mid, k, night, sm: "juz", sj, amt: "p20", m: "", note: "", q: "" }, maxRedirects: 0 })).status());
  await ctx.close();
}

// 3. The imam posts Night 9: picks up where Night 8 ended, adds a note and questions, gets the link + QR.
const night = await clip("03-post-night", PHONE, async (p, mark) => {
  await p.goto(edit, { waitUntil: "networkidle" }); mark("loaded"); await wait(p, 1200);
  await toEl(p, "#post", 70); mark("form"); await wait(p, 2200);
  await toEl(p, 'select[name="amt"]', 260); await wait(p, 1200);
  await tap(p, "details.opt summary"); await wait(p, 600);
  await type(p, 'textarea[name="note"]', "Tonight we finish Al-A'raf and begin Al-Anfal. There is a sajdah at the end of Al-A'raf.");
  await type(p, 'textarea[name="q"]', "What made Musa's people turn to the calf so quickly?");
  await p.keyboard.press("Enter");
  await p.locator('textarea[name="q"]').pressSequentially("What does Badr teach about relying on Allah?", { delay: 55 });
  mark("filled"); await wait(p, 800);
  await tap(p, 'form.night button[type="submit"]'); await p.waitForURL(/\/t\//); await p.waitForLoadState("networkidle"); mark("posted");
  await wait(p, 2500);
  await tap(p, '.dock a[href="#share"]'); mark("share"); await wait(p, 1500);
  await glide(p, 300, 1200); await wait(p, 2500);
  const c = p.locator("#copy:not([hidden])"); if (await c.count()) { await c.first().tap(); mark("copied"); await wait(p, 2200); }
  return p.url().split("#")[0];
});

// 4. An attendee opens Night 9 (phone): Intro, sajdah, Tafsir summaries with Meccan/Medinan tags, Reflect.
await clip("04-attendee", PHONE, async (p, mark) => {
  await p.goto(night, { waitUntil: "networkidle" }); mark("intro"); await wait(p, 3000);
  await glide(p, 420, 2000); mark("sajdah"); await wait(p, 2500);
  await glide(p, 650, 2600); mark("intro-text"); await wait(p, 2500);
  await tap(p, '.dock a[href="#tafsir"]'); mark("tafsir"); await wait(p, 3000);
  await glide(p, 600, 2600); await wait(p, 2500);
  await glide(p, 700, 2600); await wait(p, 2500);
  const chips = await p.$$(".chips a");
  if (chips.length > 1) { await glide(p, -99999, 1200); await wait(p, 600); await chips[chips.length - 1].tap(); mark("chip"); await wait(p, 3000); await glide(p, 500, 2200); await wait(p, 2500); }
  await tap(p, '.dock a[href="#reflect"]'); mark("reflect"); await wait(p, 3500);
});

// 5. The public masjid page: numbered nights and the donation goal.
const pub = edit.replace(/\/edit\/.*/, "");
await clip("05-masjid-page", PHONE, async (p, mark) => {
  await p.goto(pub, { waitUntil: "networkidle" }); mark("loaded"); await wait(p, 3000);
  await glide(p, 450, 2200); mark("donate"); await wait(p, 3000);
  await glide(p, 500, 2000); mark("share"); await wait(p, 2500);
});

// 6. The same night on a laptop.
await clip("06-night-desktop", DESK, async (p, mark) => {
  await p.goto(night, { waitUntil: "networkidle" }); mark("loaded"); await wait(p, 2500);
  await p.click('.dock a[href="#tafsir"]'); mark("tafsir"); await wait(p, 2000);
  await glide(p, 700, 2600); await wait(p, 2500);
});

writeFileSync(`${OUT}/marks.json`, JSON.stringify({ night, masjid: pub, marks }, null, 1));
await b.close();
