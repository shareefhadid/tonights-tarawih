import { AMOUNTS, formModes, juzOf, makeRange, PAGES, pageOf, TOTAL, parseRef, resolveForm, type Range } from "./range";
import { buildTimeline, type Group, type Span } from "./timeline";
import { getSurahIntro, type QfEnv } from "./qf";
import mukhtasar from "../data/mukhtasar.json";
import names from "../data/surah-names.json";
import sajdahKeys from "../data/sajdah.json";
import revelation from "../data/revelation.json";
import { encode } from "uqr";
import { AYAH_COUNTS, fromIdx, idx } from "./quran";

export interface Env extends QfEnv { PUBLIC_ORIGIN: string; DB: D1Database }

export const LIMITS = { name: 60, note: 140, path: 450, longNote: 280 }; // path: 500-byte QR budget minus a fixed 50-byte origin allowance

type Night = { r: Range; masjid: string; note: string; masjidId?: string; night?: number };
/** The one canonical, permanent form of a night's link (fixed order, empties dropped). */
export const canonicalUrl = (origin: string, v: Night) => origin + canonicalPath(v);

export function canonicalPath(v: Night): string {
  const parts: [string, string][] = [["from", ref(v.r.from)]];
  if (v.r.count > 1) parts.push(["to", ref(v.r.to)]);
  if (v.masjid) parts.push(["m", v.masjid]);
  if (v.note) parts.push(["note", v.note]);
  // encodeURIComponent, but keep ':' readable in surah:ayah (it's allowed in a query)
  return `/n?${parts.map(([k, x]) => `${k}=${encodeURIComponent(x).replace(/%3A/g, ":")}`).join("&")}`;
}
const NAMES = names as [string, string][];
const nm = (s: number) => NAMES[s - 1][0];
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ref = (r: { s: number; a: number }) => `${r.s}:${r.a}`;
const title = (r: Range) =>
  `Tonight: ${nm(r.from.s)} ${r.from.a}${r.count === 1 ? "" : r.from.s === r.to.s ? `–${r.to.a}` : ` to ${nm(r.to.s)} ${r.to.a}`}`;
const spanText = (sp: Span) =>
  sp.from.s === sp.to.s
    ? `${nm(sp.from.s)} ${sp.from.a === sp.to.a ? `${sp.from.a}` : `${sp.from.a}–${sp.to.a}`}`
    : `${nm(sp.from.s)} ${sp.from.a} – ${nm(sp.to.s)} ${sp.to.a}`;
const ayahsText = (sp: Span) => (sp.from.a === sp.to.a ? `ayah ${sp.from.a}` : `ayahs ${sp.from.a}–${sp.to.a}`);

export type Meta = { description?: string; url?: string; image?: string };
/** Keeps every page out of search results until a domain is settled. Also public/_headers; see README "Indexing". */
const NOINDEX = true;
/** Cloudflare Web Analytics site token (public by design). Empty turns the beacon off. */
export const CF_BEACON_TOKEN = "c0206015288b441087dc971ae0c108a8";
/** Cookieless page-view beacon. Skipped on private edit pages, whose path carries the edit token. */
export const beacon = (token = CF_BEACON_TOKEN) => token ? `<script>if(!/\\/edit\\//i.test(location.pathname)){var s=document.createElement("script");s.defer=true;s.src="https://static.cloudflareinsights.com/beacon.min.js";s.setAttribute("data-cf-beacon",'{"token":"${token}"}');document.head.appendChild(s)}</script>` : "";
const ogImage = (env: Env) => `${env.PUBLIC_ORIGIN}/og.jpg`;
function page(t: string, body: string, status = 200, cache = "no-store", meta: Meta = {}) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t)}</title>${NOINDEX ? `<meta name="robots" content="noindex">` : ""}<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="theme-color" content="#fbfaf7" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#141414" media="(prefers-color-scheme: dark)"><meta property="og:title" content="${esc(t)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Tonight's Tarawih">${meta.description ? `<meta name="description" content="${esc(meta.description)}"><meta property="og:description" content="${esc(meta.description)}">` : ""}${meta.url ? `<meta property="og:url" content="${esc(meta.url)}">` : ""}${meta.image ? `<meta property="og:image" content="${esc(meta.image)}"><meta property="og:image:alt" content="Tonight's Tarawih: a summary of tonight's recitation"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">` : ""}<style>
:root{--err:#b3261e;color-scheme:light dark;--fg:#1b1b1b;--bg:#fbfaf7;--mut:#6b6b6b;--line:#e4e1da;--card:#f2efe8}
@media (prefers-color-scheme:dark){:root{--fg:#ece9e2;--bg:#141414;--mut:#9a968e;--line:#2c2b29;--card:#1e1d1b;--err:#f2b8b5}}
:root{--shadow-color:220 30% 10%;--shadow-md:0 1px 2px hsl(var(--shadow-color)/.06),0 2px 4px hsl(var(--shadow-color)/.06),0 4px 8px hsl(var(--shadow-color)/.05),0 8px 16px hsl(var(--shadow-color)/.05),0 16px 32px hsl(var(--shadow-color)/.04)}
@media (prefers-color-scheme:dark){:root{--shadow-color:0 0% 0%}}
.top{display:flex;align-items:center;justify-content:space-between;padding:.25rem 0 .75rem;margin-bottom:.5rem;border-bottom:1px solid var(--line)}.top .brand{font-weight:700;text-decoration:none;letter-spacing:-.01em}
.ov{display:grid;gap:.5rem;margin:.75rem 0 1rem}.ov .facts{display:flex;flex-wrap:wrap;gap:.35rem}.pill{font-size:.85rem;padding:.15rem .6rem;border-radius:999px;background:var(--card)}
.bar{position:relative;height:.45rem;border-radius:999px;background:var(--line);overflow:hidden}.bar i{position:absolute;top:0;bottom:0;border-radius:999px}.bar .done{left:0;background:var(--mut);opacity:.45}.bar .now{background:var(--fg)}
.demos{display:grid;gap:.6rem}.demo{display:grid;gap:.1rem;padding:.8rem 1rem;border-radius:.6rem;background:var(--card);text-decoration:none;box-shadow:var(--shadow-md)}.demo span{color:var(--mut);font-size:.9rem}
.chips{display:flex;gap:.4rem;overflow-x:auto;padding:.25rem 0 .5rem;margin:0 -1rem;padding-inline:1rem;scrollbar-width:none}.chips a{flex:none;font-size:.85rem;padding:.3rem .7rem;border:1px solid var(--line);border-radius:999px;text-decoration:none;white-space:nowrap}
h2,section{scroll-margin-top:1rem}
html.tabs .tab:not(.on){display:none}
dialog.sheet .sh{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin:-.25rem -.5rem .75rem 0}dialog.sheet .sh h2{margin:0;padding:0;border:0;font-size:1.15rem}dialog.sheet .x{padding:.625rem;border-radius:999px;--fill:transparent;--ink:var(--mut)}@media (hover:hover){dialog.sheet .x:hover{--fill:color-mix(in oklab,var(--fg) 8%,transparent);--ink:var(--fg)}}dialog.sheet .give{background:none;box-shadow:none;padding:0;gap:.75rem}dialog.sheet .give p{color:inherit}dialog.sheet:focus-visible{outline:none}dialog.sheet .give .btn{box-sizing:border-box}dialog.sheet .give .btn{width:100%;margin-top:.5rem;padding:.8rem 1rem}dialog.sheet .give>a:not(.btn){justify-self:center;color:var(--mut);font-size:.9rem}dialog.sheet .card{display:block;width:min(100%,15rem);height:auto;margin:0 auto 1rem;border-radius:.75rem;box-shadow:var(--shadow-md)}dialog.sheet .sbtns{flex-direction:column;gap:.5rem}dialog.sheet .sbtns button{box-sizing:border-box;width:100%;padding:.8rem 1rem}dialog.sheet .link{display:block;margin-top:.75rem;text-align:center;color:var(--mut);font-size:.85rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dockbar{position:fixed;left:50%;bottom:calc(.75rem + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:.5rem;z-index:10}.dock{display:flex;gap:.25rem;padding:.3rem;border-radius:999px;background:color-mix(in oklab,var(--bg) 62%,transparent);-webkit-backdrop-filter:blur(18px) saturate(180%);backdrop-filter:blur(18px) saturate(180%);border:1px solid color-mix(in oklab,var(--fg) 12%,transparent);box-shadow:inset 0 1px 0 color-mix(in oklab,white 35%,transparent),var(--shadow-md)}button.sharec{flex:none;width:2.75rem;height:2.75rem;padding:0;border-radius:50%;--fill:color-mix(in oklab,var(--bg) 62%,transparent);--ink:var(--fg);-webkit-backdrop-filter:blur(18px) saturate(180%);backdrop-filter:blur(18px) saturate(180%);border:1px solid color-mix(in oklab,var(--fg) 12%,transparent);box-shadow:inset 0 1px 0 color-mix(in oklab,white 35%,transparent),var(--shadow-md);-webkit-tap-highlight-color:transparent}button.sharec:active{transform:scale(.96)}@media (hover:hover){button.sharec:hover{--fill:color-mix(in oklab,var(--bg) 62%,var(--fg) 8%)}}
.dock :is(a,button){-webkit-tap-highlight-color:transparent;font:inherit;font-size:.85rem;font-weight:600;line-height:1.25;padding:.5rem .9rem;border:0;border-radius:999px;--fill:transparent;--ink:var(--fg);background:var(--fill);color:var(--ink);text-decoration:none;white-space:nowrap;transition:background-color var(--dur) var(--ease-fade)}.dock :is(a,button):active{background:color-mix(in oklab,var(--fg) 10%,transparent);transform:none}.dock a[aria-current]{background:color-mix(in oklab,var(--fg) 12%,transparent)}@media (prefers-color-scheme:dark){.dock a[aria-current]{background:color-mix(in oklab,var(--fg) 18%,transparent)}}
@media (max-width:22rem){.dock{gap:.1rem}.dock :is(a,button){padding:.5rem .7rem}}
body:has(.dock){padding-bottom:calc(6.5rem + env(safe-area-inset-bottom))}.dock a{-webkit-tap-highlight-color:transparent}html:has(.dock){scroll-padding-bottom:calc(6rem + env(safe-area-inset-bottom))}
@media (min-width:40rem){.chips{flex-wrap:wrap;overflow:visible;margin:0;padding-inline:0}}
body{margin:0 auto;max-width:40rem;padding:1rem;font:16px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
h1{font-size:1.35rem;line-height:1.3;margin:.5rem 0}h2{font-size:1.2rem;line-height:1.3;margin:2rem 0 .75rem;padding-bottom:.4rem;border-bottom:2px solid var(--fg)}.mut{color:var(--mut)}a{color:inherit}
.masjid{margin:0;font-weight:600;color:var(--mut)}
.imam{background:var(--card);border-radius:.5rem;padding:.75rem 1rem;margin:1rem 0}.imam b{display:block;font-size:.8rem;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.imam p{margin:.25rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
details summary{cursor:pointer;font-weight:600;padding:.25rem 0;color:var(--mut);font-size:.9rem}details[open] summary{margin-bottom:.25rem}details p{margin:.5rem 0}
.intro{background:var(--card);border-radius:.5rem;padding:.75rem 1rem;margin:0 0 1.25rem}details.intro{padding:.4rem 1rem;margin:0 0 .5rem}details.intro:not([open]) summary{margin:0}.intro h3{margin:0 0 .25rem;font-size:1rem}.intro p{margin:.4rem 0}.src{font-size:.8rem;color:var(--mut)}
h3.sec{font-size:1.1rem;margin:1.5rem 0 .5rem}h3.sec .mut{font-weight:400;font-size:.9rem}.th{margin:0 0 1rem}.recited li{padding:.5rem 0;border-top:1px solid var(--line)}.recited li:first-child{border-top:0}.recited a{font-weight:600}.recited span{display:block}section:target>h3.sec{background:color-mix(in oklab,var(--fg) 8%,transparent);border-radius:.3rem}.th h4{margin:0;font-size:1rem;line-height:1.35}.th h4 .mut{font-weight:400;font-size:.85rem;white-space:nowrap}.th>p{margin:.3rem 0}
.tr{margin:0}
ol{list-style:none;padding:0;margin:0}li.g{border-top:1px solid var(--line);padding:.75rem 0}li.g:first-child{border-top:0;padding-top:0}li.g>b{font-size:1.05rem}li.g ul{padding-left:1.1rem;margin:.3rem 0}
li.g li .mut{font-size:.85rem;white-space:nowrap}
.share{display:flex;flex-direction:column;gap:.75rem;align-items:flex-start}.qr{width:min(220px,60vw);background:#fff;padding:.5rem;border-radius:.5rem}.qr svg{display:block;width:100%;height:auto}
.share .link{word-break:break-all;font-size:.9rem}.btns{display:flex;gap:.5rem}
.toast{position:fixed;left:50%;bottom:calc(1rem + env(safe-area-inset-bottom));z-index:20;max-width:calc(100vw - 2rem);padding:.6rem 1rem;border-radius:999px;background:var(--fg);color:var(--bg);font-size:.9rem;font-weight:600;box-shadow:var(--shadow-md);pointer-events:none;opacity:0;transform:translate(-50%,.5rem);transition:opacity 120ms cubic-bezier(0.7,0,0.84,0),transform 120ms cubic-bezier(0.7,0,0.84,0)}.toast.on{opacity:1;transform:translate(-50%,0);transition-duration:200ms;transition-timing-function:var(--ease-out)}body:has(.dock) .toast{bottom:calc(4.75rem + env(safe-area-inset-bottom))}
form input,form select,form textarea{font:inherit;width:100%;box-sizing:border-box;padding:.5rem;border:1px solid var(--line);border-radius:.4rem;background:var(--bg);color:var(--fg)}
form textarea{resize:none;field-sizing:content;min-height:4.5rem;max-height:16rem}form{display:grid;gap:1.1rem}form fieldset{border:0;padding:0;margin:0;display:grid;gap:.75rem}.ref{display:grid;grid-template-columns:minmax(0,1fr) 7rem;gap:.5rem}form select{appearance:none;-webkit-appearance:none;padding-right:2.25rem;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:right 1.05rem center,right .75rem center;background-size:.3rem .3rem;background-repeat:no-repeat;text-overflow:ellipsis}form label{display:grid;gap:.25rem}.ql,form legend{font-weight:600;font-size:1.05rem}form legend{padding:0;margin-bottom:.25rem}.opt-tag{font-weight:400;color:var(--mut)}form label.chk{cursor:pointer;display:flex;align-items:center;gap:.5rem;font-size:.95rem}.chk input{width:1.15rem;height:1.15rem;margin:0;accent-color:var(--fg)}.chk input:focus-visible{outline:2px solid var(--fg);outline-offset:2px}.hint{font-size:.85rem;color:var(--mut)}
.err{color:var(--err)}p.err{margin:0;font-weight:600}.errsum{border:3px solid var(--err);border-radius:.4rem;padding:.75rem 1rem;margin:0 0 1rem}.errsum b{display:block;margin-bottom:.25rem}.errsum p+p{margin-top:.25rem}p.err a{color:inherit}.ref>.err{grid-column:1/-1}form [aria-invalid]{border-color:var(--err);box-shadow:inset 0 0 0 1px var(--err)}form :is(label,fieldset,.m-end):has(>.err){border-left:4px solid var(--err);padding-left:.75rem}.notice{margin:0 0 1rem;padding:.75rem 1rem;border-left:4px solid var(--fg);background:var(--card);border-radius:.4rem;font-weight:600}
.give{display:grid;gap:.6rem;background:var(--card);border-radius:.6rem;padding:1rem;box-shadow:var(--shadow-md)}.give .amt{margin:0}.give .bar{height:.6rem}.give .bar .now{background:#2e7d4f}
/* Buttons: <button> and a.btn share one look. Primary by default, .btn-2 for secondary. */
/* Colour fades use a symmetric curve so the change is visible; ease-out (front-loaded) is kept for movement. */
:root{--ease-out:cubic-bezier(0.16,1,0.3,1);--ease-fade:cubic-bezier(0.4,0,0.2,1);--dur:200ms;--state-hover:10%;--state-press:16%}
:is(button,.btn){display:inline-flex;align-items:center;justify-content:center;font:inherit;font-weight:600;line-height:1.25;padding:.65rem 1rem;border:1px solid transparent;border-radius:.4rem;--fill:var(--fg);--ink:var(--bg);background:var(--fill);color:var(--ink);text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background-color var(--dur) var(--ease-fade),border-color var(--dur) var(--ease-fade),transform 100ms var(--ease-out)}
.btn{justify-self:start}[hidden]{display:none!important}:is(button,.btn):disabled{opacity:.5;cursor:not-allowed}
/* State layers: the ink colour laid over the fill, 10% on hover and 16% on press. */
:is(button,.btn).btn-2{--fill:transparent;--ink:var(--fg);border-color:var(--line)}
@media (hover:hover){:is(button,.btn):not(:disabled):hover{background:color-mix(in oklab,var(--ink) var(--state-hover),var(--fill))}:is(button,.btn).btn-2:not(:disabled):hover{border-color:color-mix(in oklab,var(--fg) 30%,var(--bg))}
.demo:hover{background:color-mix(in oklab,var(--card) 70%,var(--line))}.chips a:hover{border-color:color-mix(in oklab,var(--fg) 35%,var(--bg))}.dock :is(a:not([aria-current]),button):hover{background:color-mix(in oklab,var(--fg) 7%,transparent)}.top .brand:hover,footer a:hover{text-decoration:underline}}
.demo,.chips a{transition:background-color var(--dur) var(--ease-fade),border-color var(--dur) var(--ease-fade)}
:is(button,a,summary):focus-visible{outline:2px solid var(--fg);outline-offset:2px}
:is(button,.btn):not(:disabled):active{background:color-mix(in oklab,var(--ink) var(--state-press),var(--fill))}
@media (prefers-reduced-motion:no-preference){:is(button,.btn):not(:disabled):active{transform:scale(.97)}}
:is(button,.btn).btn-sm{padding:.35rem .75rem;font-size:.875rem}:is(button,.btn).btn-danger{--fill:#b3261e;--ink:#fff}:is(button,.btn).btn-2.btn-danger{--fill:transparent;--ink:#b3261e}@media (prefers-color-scheme:dark){:is(button,.btn).btn-danger{--fill:#f2b8b5;--ink:#3b0907}:is(button,.btn).btn-2.btn-danger{--fill:transparent;--ink:#f2b8b5}}@media (prefers-reduced-motion:reduce){.toast{transform:translate(-50%,0)}}
.priv{border:2px dashed var(--line);border-radius:.6rem;padding:.75rem 1rem}.priv code{word-break:break-all;font-size:.85rem}.nights{display:grid;gap:.5rem}.demo+.nights{margin-top:.75rem}.mynights{list-style:none;padding:0;margin:0 0 1rem}.mynights li{display:flex;flex-wrap:wrap;gap:.25rem 1rem;align-items:center;justify-content:space-between;padding:.6rem 0;border-bottom:1px solid var(--line)}.mynights .acts{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}.mynights form{margin:0}dialog{border:0;border-radius:.75rem;padding:1.25rem;width:min(24rem,calc(100vw - 2rem));background:var(--bg);color:var(--fg);box-shadow:var(--shadow-md)}dialog.sheet{width:min(26rem,calc(100vw - 2rem))}/* Every dialog is a bottom sheet on phones and a centred modal on wider screens. */@media (max-width:39.99rem){dialog,dialog.sheet{box-sizing:border-box;margin:auto auto 0;width:100%;max-width:100%;max-height:85vh;border-radius:1rem 1rem 0 0;padding-bottom:calc(1.25rem + env(safe-area-inset-bottom))}dialog .btns{flex-wrap:wrap}dialog .btns>*{flex:1 1 0}}@media (max-width:39.99rem){#postdlg .btns{flex-direction:column-reverse}#postdlg .btns>*{flex:none}}dialog::backdrop{background:hsl(0 0% 0%/.45)}dialog h3{margin:0 0 .4rem}dialog p{margin:0 0 1.1rem;color:var(--mut)}dialog .btns{justify-content:flex-end}@media (prefers-color-scheme:dark){dialog{background:var(--card);border:1px solid var(--line)}}dialog[open]{animation:dlg-in var(--dur) var(--ease-out)}@keyframes dlg-in{from{opacity:0;transform:translateY(.5rem) scale(.98)}}@media (prefers-reduced-motion:reduce){dialog[open]{animation:none}}
.sajdah{background:var(--card);border-left:3px solid var(--fg);border-radius:.5rem;padding:.75rem 1rem;margin:1rem 0}.sajdah b{display:block}.sajdah p{margin:.3rem 0 0}.badge{display:inline-block;font-size:.75rem;font-weight:600;padding:.05rem .5rem;border:1px solid var(--fg);border-radius:999px;white-space:nowrap;vertical-align:.1em}.rev{margin:-.1rem 0 .25rem;font-size:.85rem;color:var(--mut)}
.hero h1{font-size:clamp(1.6rem,1.2rem + 2vw,2.1rem);line-height:1.15;letter-spacing:-.015em;margin:.75rem 0 .5rem}.hero p{margin:0 0 1.25rem;font-size:1.05rem;color:var(--mut)}
form.night{background:var(--card);padding:1.1rem;border-radius:.75rem;box-shadow:var(--shadow-md)}form.night button{width:100%}form.details{margin-top:1rem}dl.summary{margin:0 0 1rem}dl.summary div{display:flex;flex-wrap:wrap;gap:.25rem 1rem;padding:.5rem 0;border-bottom:1px solid var(--line)}dl.summary dt{flex:0 0 9rem;color:var(--mut)}dl.summary dd{margin:0;flex:1;word-break:break-all}.form-btns{flex-direction:column;margin-top:.25rem}.form-btns .btn{text-align:center}a.back{display:inline-block;margin:0 0 .75rem;font-size:.95rem}a.back::before{content:"‹ " / ""}
.seg{display:flex;gap:.25rem;padding:.25rem;border-radius:999px;background:var(--bg);border:1px solid var(--line)}.seg label{position:relative;flex:1;display:flex;align-items:center;justify-content:center;padding:.45rem .4rem;border-radius:999px;font-weight:600;font-size:.9rem;cursor:pointer;transition:background-color var(--dur) var(--ease-fade)}.seg input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;pointer-events:none}.seg label:has(:checked){background:var(--fg);color:var(--bg)}.seg label:has(:focus-visible){outline:2px solid var(--fg);outline-offset:2px}@supports not selector(:has(*)){.seg input{position:static;opacity:1;margin-right:.35rem}}
form.night:has([name=sm][value=juz]:checked) :is(.m-page,.m-ayah),form.night:has([name=sm][value=page]:checked) :is(.m-juz,.m-ayah),form.night:has([name=sm][value=ayah]:checked) :is(.m-juz,.m-page){display:none}form.night:not(:has(option[value=end]:checked)) .m-end{display:none}.m-end{display:grid;gap:.35rem}.cont{margin:0}
.give>span{color:var(--mut)}h2+.demos{margin-bottom:1.5rem}
.skip{position:absolute;left:1rem;top:-3rem;padding:.5rem .75rem;border-radius:.4rem;background:var(--fg);color:var(--bg);z-index:30}.skip:focus{top:.5rem}.tab:focus,main:focus{outline:none}.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
footer{margin-top:2rem;padding-top:1rem;border-top:1px solid var(--line);font-size:.85rem;color:var(--mut)}</style>
<body><a class="skip" href="#main">Skip to content</a><header class="top"><a class="brand" href="/">Tonight's Tarawih</a></header><main id="main" tabindex="-1">${body}</main><footer>Surah introductions, names, revelation order and sajdah ayahs: <a href="https://quran.foundation">Quran Foundation</a>. Themes, ruku' divisions and explanations (Al-Mukhtasar): <a href="https://qul.tarteel.ai">Quranic Universal Library (QUL)</a> by Tarteel.</footer>${toastHtml}${beacon()}`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache, ...(NOINDEX ? { "x-robots-tag": "noindex" } : {}) } });
}

/** QR as one path of horizontal runs (uqr's renderSVG draws every module, ~3x larger). */
function qrSvg(url: string, label = "QR code for this night's link"): string {
  const { data, size } = encode(url, { ecc: "L", border: 2 });
  let d = "";
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      let n = 1;
      while (x + n < size && row[x + n]) n++;
      d += `M${x} ${y}h${n}v1h-${n}z`;
      x += n - 1;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${esc(label)}"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const shareBlock = (url: string, heading = "Share tonight's link", caption = "", label?: string) =>
  `${heading ? `<h2>${heading}</h2>` : ""}${caption ? `<p class="mut">${esc(caption)}</p>` : ""}<div class="share"><div class="qr">${qrSvg(url, label)}</div><a class="link" href="${esc(url)}">${esc(url)}</a><div class="btns"><button type="button" class="btn-2" id="copy" hidden>Copy link</button><button type="button" class="btn-2" id="native" hidden>Share…</button></div></div>` +
  `<script>${copyJs("copy", ".share .link")}(()=>{const n=document.getElementById("native"),u=document.querySelector(".share .link").href;if(navigator.share){n.hidden=false;n.onclick=()=>navigator.share({title:document.title,url:u}).catch(()=>{})}})()</script>`;
/** The share image: a WhatsApp-style QR card (1080x1350) with the masjid, the night and a line of context. */
export function cardSvg(url: string, top: string, sub: string): string {
  const fit = (t: string, size: number, room: number) => Math.max(24, Math.min(size, Math.floor((room / [...t].length) * 1.9)));
  const font = `font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" text-anchor="middle"`;
  const qr = qrSvg(url).replace('<svg xmlns="http://www.w3.org/2000/svg" ', '<svg x="330" y="500" width="420" height="420" ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><rect width="1080" height="1350" fill="#2f5d4c"/>` +
    `<rect x="90" y="290" width="900" height="740" rx="40" fill="#fff"/>` +
    `<text x="540" y="390" ${font} font-size="${fit(top, 52, 820)}" font-weight="700" fill="#1b1b1b">${esc(top)}</text>` +
    `<text x="540" y="455" ${font} font-size="${fit(sub, 36, 820)}" fill="#5f5f5f">${esc(sub)}</text>${qr}` +
    `<text x="540" y="985" ${font} font-size="28" fill="#5f5f5f">Tonight's Tarawih</text>` +
    `<text x="540" y="1110" ${font} font-size="34" fill="#fff">Scan to read what's recited tonight</text>` +
    `<text x="540" y="1160" ${font} font-size="34" fill="#fff">and what it means</text></svg>`;
}
/** Share buttons ([data-share], hidden until JS): the QR card as a PNG through the share sheet, else download it and copy the link. The posted dialog's card is prepared on load and list cards on pointerdown/focus; a card not ready within a second is skipped (text and link only) so the share call keeps the tap's user activation. */
const shareJs = `(()=>{const ready={};const card=async src=>{const s=await(await fetch(src)).text(),i=new Image();i.src=URL.createObjectURL(new Blob([s],{type:"image/svg+xml"}));await i.decode();const c=document.createElement("canvas");c.width=1080;c.height=1350;c.getContext("2d").drawImage(i,0,0);return new Promise(r=>c.toBlob(r,"image/png"))};` +
  `const prep=src=>ready[src]??=card(src).catch(()=>null),src=b=>b.dataset.card||"/t/"+b.dataset.id+"/card.svg",file=(blob,n)=>blob&&new File([blob],"tarawih"+(n?"-"+n:"")+".png",{type:"image/png"});` +
  `document.querySelectorAll("[data-save]").forEach(b=>{b.hidden=false;b.onclick=async()=>{const f=file(await prep(src(b)),b.dataset.n);if(!f){toast("Couldn't make the image");return}const a=document.createElement("a");a.href=URL.createObjectURL(f);a.download=f.name;a.click();toast("Image saved")}});` +
  `document.querySelectorAll("[data-share]").forEach(b=>{const k=src(b);if(b.closest("dialog"))prep(k);else{b.onpointerdown=b.onfocus=()=>prep(k)}b.hidden=false;b.onclick=async()=>{if(b.dataset.sheet&&!navigator.canShare){openSheet(b.dataset.sheet);return}const u=b.dataset.url||location.origin+"/t/"+b.dataset.id,t=b.dataset.text,blob=await Promise.race([prep(k),new Promise(r=>setTimeout(r,1000,null))]);` +
  `const f=file(blob,b.dataset.n);try{if(f&&navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],text:t+" "+u});return}if(b.dataset.sheet){openSheet(b.dataset.sheet);return}if(navigator.share&&!f){await navigator.share({text:t,url:u});return}}catch(e){if(e.name==="AbortError")return;if(b.dataset.sheet){openSheet(b.dataset.sheet);return}}` +
  `b.closest("dialog")?.close();if(f){const a=document.createElement("a");a.href=URL.createObjectURL(f);a.download=f.name;a.click()}try{await navigator.clipboard.writeText(t+" "+u);toast(f?"QR image saved and link copied":"Link copied")}catch{toast(f?"QR image saved":"Open the night to copy its link")}}})})()`;
const shareBtn = (n: { id: string; night: number | null; r: Range }, masjid: string, cls = "btn-2 btn-sm") =>
  `<button type="button" class="${cls}" data-share data-id="${n.id}" data-n="${n.night ?? ""}" data-text="${esc(`${masjid} · ${n.night ? `Night ${n.night}: ` : ""}${rangeText(n.r)}. A short guide to what's recited tonight:`)}" aria-label="Share ${n.night ? `Night ${n.night}` : esc(rangeText(n.r))}" hidden>Share</button>`;
/** Shared toast: one live region per page, rendered empty so screen readers announce changes. Call toast("message"). */
const toastHtml = `<div class="toast" role="status"></div><script>let toastT;function toast(m){const t=document.querySelector(".toast");t.textContent=m;t.classList.add("on");clearTimeout(toastT);toastT=setTimeout(()=>{t.classList.remove("on");toastT=setTimeout(()=>t.textContent="",200)},2500)}</script>`;
/** Shows a hidden copy button that copies an element's link or text, selecting it when the clipboard is unavailable. */
const copyJs = (btn: string, sel: string) =>
  `(()=>{const c=document.getElementById("${btn}"),l=document.querySelector("${sel}");c.hidden=false;` +
  `c.onclick=async()=>{try{await navigator.clipboard.writeText(l.href||l.textContent);toast("Link copied")}catch{const r=document.createRange();r.selectNodeContents(l);const g=getSelection();g.removeAllRanges();g.addRange(r);toast("Link selected, copy it from the menu")}}})();`;

const MUKH: string[] = mukhtasar;
/** Al-Mukhtasar for a span: one paragraph per passage, labelled with its first ayah number. */
function explanation(sp: Span): { a: number; text: string }[] {
  const out: { a: number; text: string }[] = [];
  let i = idx(sp.from), a = sp.from.a;
  // starting inside a grouped passage: its text sits on an earlier ayah of the group
  if (!MUKH[i]) { let j = i, b = a; while (j > 0 && b > 1 && !MUKH[j]) j--, b--; if (MUKH[j]) out.push({ a: b, text: MUKH[j] }); i++, a++; }
  for (; i <= idx(sp.to); i++, a++) if (MUKH[i]) out.push({ a, text: MUKH[i] });
  return out;
}
/** The first sentences of a text, up to about `max` characters, cut at a sentence end. */
export function preview(text: string, max = 240): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max).match(/^.*[.!?](?=\s)/s)?.[0];
  return cut && cut.length > 40 ? cut : text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}
function summaryBlock(sp: Span): string {
  const ex = explanation(sp);
  if (!ex.length) return "";
  const all = ex.map((e) => e.text).join(" ");
  const short = preview(all);
  if (short === all) return `<p>${esc(all)}</p>`;
  return `<p>${esc(short)}</p><details><summary>Read the full explanation</summary>${ex.map((e) => `<p><b>${e.a}.</b> ${esc(e.text)}</p>`).join("")}</details>`; // full text, numbered by ayah
}
export type Intro = { s: number; paras: string[]; source: string };

// Sajdah ayahs as Quran Foundation marks them, plus Al-Hajj 77, where Shafi'i and Hanbali imams also prostrate.
type Sajdah = { s: number; a: number; i: number; some: boolean };
const SAJDAH: Sajdah[] = [...(sajdahKeys as string[]).map((k) => ({ ...parseRef(k)!, some: false })), { s: 22, a: 77, some: true }]
  .map((x) => ({ ...x, i: idx(x) }))
  .sort((a, b) => a.i - b.i);
const sajdahsIn = (lo: number, hi: number) => SAJDAH.filter((x) => x.i >= lo && x.i <= hi);
function sajdahCard(r: Range): string {
  const all = sajdahsIn(idx(r.from), idx(r.to)), main = all.filter((x) => !x.some), some = all.some((x) => x.some);
  if (!all.length) return "";
  return `<div class="sajdah"><b>Sajdah tonight</b>${main.length ? `<p>Tonight includes ${main.length === 1 ? "a sajdah ayah" : "sajdah ayahs"}: ${main.map((x) => `${esc(nm(x.s))} ${x.a}`).join(", ")}. The imam may prostrate after reciting ${main.length === 1 ? "it" : "each"}.</p>` : ""}${
    some ? `<p>Many imams ${main.length ? "also " : ""}prostrate at Al-Hajj 77.</p>` : ""}<p>Follow the imam: if he says Allahu akbar and goes straight down to sujud, go with him (not into ruku'), then stand again with him.</p></div>`;
}
const REVELATION = revelation as [number, string, number][];
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
export const revealed = (s: number) => {
  const [, place, order] = REVELATION[s - 1];
  return { place: place === "madinah" ? "Medinan" : "Meccan", order: ordinal(order) };
};
const introBlock = (it: Intro, collapsed = false) =>
  collapsed
    ? `<details class="intro"><summary>About ${esc(nm(it.s))} <span class="mut">· ${revealed(it.s).place}</span></summary>${it.paras.map((p) => `<p>${esc(p)}</p>`).join("")}<p class="src">${esc(it.source)}, via Quran Foundation</p></details>`
    :
  `<div class="intro"><h3>About ${esc(nm(it.s))}</h3><p class="rev">${revealed(it.s).place} · ${revealed(it.s).order} revealed</p><p>${esc(preview(it.paras.find((p) => p.length > 60) ?? it.paras[0] ?? "", 320))}</p>${
    it.paras.length > 1 ? `<details><summary>Read the full introduction</summary>${it.paras.map((p) => `<p>${esc(p)}</p>`).join("")}</details>` : ""
  }<p class="src">${esc(it.source)}, via Quran Foundation</p></div>`;

export type Profile = { id: string; name: string; donate_url: string; goal: number | null; raised: number | null; currency: string; default_note: string };
export type Extras = { night?: number | null; masjid?: string; note?: string; intros?: Intro[]; url?: string; profile?: Profile };

export const CURRENCIES = ["USD", "CAD", "GBP", "EUR", "AUD", "AED", "SAR", "MYR", "PKR", "INR", "ZAR"];
const money = (n: number, cur: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: CURRENCIES.includes(cur) ? cur : "USD", maximumFractionDigits: 0 }).format(n);
const hasCard = (p: Profile) => !!p && (!!p.donate_url || (p.goal ?? 0) > 0);
/** Donation card: progress toward the goal and the app's one external link, labelled with where it goes. */
export function donateCard(p: Profile, o: { heading?: boolean } = {}): string {
  const goal = p.goal ?? 0, raised = p.raised ?? 0;
  const pct = goal > 0 ? Math.min(100, Math.max(0, (raised / goal) * 100)) : 0;
  let host = "";
  try { host = new URL(p.donate_url).hostname; } catch {}
  return `${o.heading === false ? "" : `<h2>Support ${esc(p.name)}</h2>`}<div class="give">${goal > 0 ? `<p class="amt"><b>${money(raised, p.currency)}</b> raised of ${money(goal, p.currency)}</p><div class="bar" role="img" aria-label="${Math.round(pct)}% of the goal"><i class="now" style="left:0;width:${pct.toFixed(1)}%"></i></div>` : ""}${
    host ? `<a class="btn" href="${esc(p.donate_url)}" target="_blank" rel="noopener noreferrer">Donate at ${esc(host)}<span class="vh"> (opens in a new tab)</span></a>` : ""
  }</div>`;
}

// First ayah of each juz (standard Hafs division).
function overview(r: Range): string {
  const lo = idx(r.from), hi = idx(r.to), j1 = juzOf(lo), j2 = juzOf(hi);
  const p1 = pageOf(lo), p2 = pageOf(hi), pp = (n: number) => `${((n / PAGES.length) * 100).toFixed(1)}%`; // by mushaf page, which tracks juz
  const surahs = r.to.s - r.from.s + 1;
  return `<div class="ov"><div class="facts"><span class="pill">Juz ${j1 === j2 ? j1 : `${j1}–${j2}`}</span><span class="pill">${r.count} ayah${r.count === 1 ? "" : "s"}</span><span class="pill">${surahs} surah${surahs === 1 ? "" : "s"}</span>${sajdahsIn(lo, hi).length ? `<span class="pill">Sajdah</span>` : ""}</div>
<div class="bar" aria-hidden="true"><i class="done" style="width:${pp(p1 - 1)}"></i><i class="now" style="left:min(${pp(p1 - 1)},calc(100% - 4px));width:max(4px,${pp(p2 - p1 + 1)})"></i></div>
<span class="hint">Tonight ends in Juz ${j2} of 30.</span></div>`;
}
type Tab = [id: string, label: string, html: string];
// Shows one tab at a time; the hash picks it (a tab id, or any element inside one). Without JS every tab stays stacked.
const tabsJs = `(()=>{const d=document.documentElement,T=[...document.querySelectorAll(".tab")],D=[...document.querySelectorAll(".dock a")],Y={};let cur;d.classList.add("tabs");` +
  `const show=t=>{if(cur)Y[cur.id]=scrollY;cur=t;T.forEach(x=>x.classList.toggle("on",x===t));D.forEach(a=>a.getAttribute("href")==="#"+t.id?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current"))};` +
  `const go=f=>{const h=location.hash.slice(1),el=h&&document.getElementById(h),t=el?(el.classList.contains("tab")?el:el.closest(".tab"))||cur||T[0]:T[0];show(t);if(el&&el!==t)el.scrollIntoView();else scrollTo(0,Y[t.id]||0);if(f&&el===t)t.focus({preventScroll:true})};` +
  `D.forEach(a=>a.addEventListener("click",e=>{const t=document.getElementById(a.getAttribute("href").slice(1));if(!t)return;e.preventDefault();if(t===cur){Y[t.id]=0;scrollTo(0,0);return}history.replaceState(null,"","#"+t.id);show(t);scrollTo(0,Y[t.id]||0);t.focus({preventScroll:true})}));` +
  `addEventListener("hashchange",()=>go(1));go()})()`;

/** Opens [data-sheet] dialogs (Share prefers the system share sheet); an old #share/#donate link opens its sheet. */
/** Share sheets (dialog.sheet): openSheet(id) shows one; an old #share link opens it. Close by X, Escape or a backdrop tap. */
const sheetJs = `(()=>{const T=()=>document.querySelector(".toast"),o=id=>{const d=document.getElementById(id);if(d&&d.showModal&&!d.open){d.showModal();const t=T();if(t)d.append(t)}};window.openSheet=o;` +
  `document.querySelectorAll("dialog.sheet").forEach(d=>{d.querySelector(".no").onclick=()=>d.close();d.onclick=e=>{const r=d.getBoundingClientRect();if(e.target===d&&(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right))d.close()};d.onclose=()=>{const t=T();if(t)document.body.append(t);if(location.hash==="#"+d.id)history.replaceState(null,"",location.pathname+location.search)}});addEventListener("DOMContentLoaded",()=>{if(location.hash==="#share")o("share")})})();`;
export function nightPage(r: Range, x: Extras = {}): string {
  const sp = (x: Span) => (x.from.s === x.to.s ? ayahsText(x) : spanText(x));
  const tl = buildTimeline(r), secId = (g: Group) => `s${idx(g.span.from)}`;
  const groups = tl
    .map((g) => `<section id="${secId(g)}"><h3 class="sec">${esc(spanText(g.span))} <span class="mut">· ruku' ${g.n}</span></h3>${g.items
      .map((it) => `<div class="th"><h4>${it.theme ? `${esc(it.theme)} <span class="mut">${sp(it.span)}</span>` : `<span class="mut">${sp(it.span)}</span>`}${sajdahsIn(idx(it.span.from), idx(it.span.to))
        .map((x) => ` <span class="badge">${x.some ? "Sajdah for some imams" : "Sajdah"} · ayah ${x.a}</span>`).join("")}</h4>${summaryBlock(it.span)}</div>`)
      .join("")}</section>`)
    .join("");
  // One line per ruku': its range and every theme in it, linking to that section in Tafsir (a plain anchor, so Back returns to Intro).
  const recited = tl.flatMap((g) => { const ts = g.items.flatMap((i) => (i.theme ? [i.theme] : [])); return ts.length ? [`<li><a href="#${secId(g)}">${esc(spanText(g.span))}</a><span>${ts.map(esc).join(" · ")}</span></li>`] : []; });
  const chips = tl.map((g) => `<a href="#${secId(g)}">${esc(spanText(g.span))}</a>`).join("");
  const intros = x.intros ?? [], collapse = intros.length > 3;
  const pr = x.profile, card = pr && hasCard(pr);
  // Without JS the share sheet can't open, so its content sits at the end of Intro instead.
  const noJs = x.url ? `<noscript>${shareBlock(x.url)}</noscript>` : "";
  const tabs: Tab[] = [
    ["intro", "Intro", `<div id="top">${pr ? x.night ? `<p class="masjid">Night ${x.night}</p>` : "" : x.masjid ? `<p class="masjid"><bdi>${esc(x.masjid)}</bdi>${x.night ? ` · Night ${x.night}` : ""}</p>` : ""}<h1>${esc(title(r))}</h1>${overview(r)}</div>${sajdahCard(r)}
${x.note ? `<div class="imam"><b>Notes</b><p dir="auto">${esc(x.note)}</p></div>` : ""}${recited.length ? `<h2>What's recited</h2><ol class="recited">${recited.join("")}</ol>` : ""}${intros.length ? `<h2>About tonight's surah${intros.length > 1 ? "s" : ""}</h2>${intros.map((it) => introBlock(it, collapse)).join("")}` : ""}<p><a class="btn" href="#tafsir">Read tonight's tafsir</a></p>${noJs}`],
    ["tafsir", "Tafsir", `<h2 id="sections">What will be recited</h2><nav class="chips" aria-label="Sections">${chips}</nav>${groups}<p class="src">Explanations: Al-Mukhtasar (Abridged Explanation of the Quran), via QUL.</p>`],
  ];
  if (card) tabs.push(["donate", "Donate", donateCard(pr)]);
  // Share is a round button beside the dock (a page action, not a view) and acts in place: the system share sheet (the QR card for a stored night, as on the masjid page), else a sheet with the QR.
  const tid = x.url && /\/t\/([^/?#]+)$/.exec(x.url)?.[1];
  const sheet = (id: string, title: string, body: string) => `<dialog id="${id}" class="sheet" aria-labelledby="${id}-t"><div class="sh"><h2 id="${id}-t">${title}</h2><button type="button" class="x no" aria-label="Close"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>${body}</dialog>`;
  const icon = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/></svg>`; // Lucide share-2
  // Every night has a QR card: a stored night's from /t/<id>/card.svg, a link-only night's from /n/card.svg with the same query.
  const cardSrc = tid ? `/t/${tid}/card.svg` : x.url ? `/n/card.svg${new URL(x.url).search}` : "";
  const share = x.url ? shareBtn({ id: tid || "", night: x.night ?? null, r }, x.masjid || "Tonight's Tarawih", "sharec")
    .replace(" data-share ", ` data-share data-card="${esc(cardSrc)}" data-url="${esc(x.url)}" data-sheet="share" `).replace(">Share</button>", `>${icon}</button>`) : "";
  const sheets = x.url ? sheet("share", "Share tonight's page", `<img class="card" loading="lazy" src="${esc(cardSrc)}" alt="QR card for tonight's page" width="1080" height="1350">` +
    `<div class="btns sbtns"><button type="button" data-save data-card="${esc(cardSrc)}" data-n="${x.night ?? ""}" hidden>Save image</button><button type="button" class="btn-2" id="copy" hidden>Copy link</button></div>` +
    `<a class="link" href="${esc(x.url)}">${esc(x.url)}</a><script>${copyJs("copy", "dialog .link")}</script>`) : "";
  const up = pr ? `<a class="back" href="/m/${esc(pr.id)}">All nights at <bdi>${esc(pr.name)}</bdi></a>` : "";
  return up + tabs.map(([id, l, h]) => `<section class="tab" id="${id}" tabindex="-1" aria-label="${l}">${h}</section>`).join("") +
    `<div class="dockbar"><nav class="dock" aria-label="Tonight's page">${tabs.map(([id, l]) => `<a href="#${id}">${l}</a>`).join("")}</nav>${share}</div>${sheets}<script>${sheetJs}${x.url ? shareJs : ""}</script><script>${tabsJs}</script>`;
}

/** "Al-Baqarah has 286 ayahs." for a well-formed ref whose ayah doesn't exist; null otherwise. */
function outOfRange(label: string, v: string | null): string | null {
  const m = /^\s*(\d{1,3})\s*:\s*(\d{1,3})\s*$/.exec(v ?? "");
  const s = m ? +m[1] : 0, max = AYAH_COUNTS[s - 1];
  return m && max && +m[2] > max ? `${label} ayah ${+m[2]} doesn't exist: ${nm(s)} has ${max} ayahs.` : null;
}

/** Shared by /n (and the form route in M3): range plus optional name and note. */
export function validate(q: URLSearchParams, o: { stored?: boolean } = {}): Night | string {
  const to = q.get("to");
  const r = makeRange(parseRef(q.get("from")), to ? parseRef(to) : undefined);
  if (typeof r === "string") return outOfRange("Start", q.get("from")) ?? (to ? outOfRange("End", to) : null) ?? r;
  const masjid = (q.get("m") ?? "").trim(), note = (q.get("note") ?? "").replace(/\r\n?/g, "\n").trim(); // forms send CRLF
  if ([...masjid].length > LIMITS.name) return `Masjid name is over ${LIMITS.name} characters.`;
  const noteMax = o.stored ? LIMITS.longNote : LIMITS.note;
  if ([...note].length > noteMax) return `The note is over ${noteMax} characters.`;
  if (!o.stored) { // a stateless link carries everything in the URL, so it must fit the QR
    const over = new TextEncoder().encode(canonicalPath({ r, masjid, note })).length - LIMITS.path;
    if (over > 0) return `The link is ${over} bytes too long for a scannable QR code. Shorten the name or note (Arabic letters take more space).`;
  }
  return { r, masjid, note };
}

/** Intros for each surah the night touches (QF); null when any fails, so the page isn't cached without them. */
async function loadIntros(env: Env, r: Range): Promise<Intro[] | null> {
  const ss = Array.from({ length: r.to.s - r.from.s + 1 }, (_, i) => r.from.s + i);
  try {
    return await Promise.all(ss.map(async (s) => ({ s, ...(await getSurahIntro(env, s)) })));
  } catch (e) {
    console.error("QF failed", e);
    return null;
  }
}

const surahOptions = (sel: string | null) =>
  NAMES.map(([en, ar], i) => `<option value="${i + 1}"${sel === String(i + 1) ? " selected" : ""}>${i + 1}. ${esc(en)} · ${ar}</option>`).join("");

// Always 1..286: without JS the surah can change after load, and the server rejects ayahs past the surah's end.
const ayahOptions = (sel: string | null, blank?: string) => {
  const max = 286;
  let o = blank ? `<option value="">${blank}</option>` : "";
  for (let a = 1; a <= max; a++) o += `<option${sel === String(a) ? " selected" : ""}>${a}</option>`;
  return o;
};
/** A question's label text, marked "(optional)" when it is (GOV.UK: mark the optional ones, since most are required). */
const field = (label: string, optional = false) => `<span class="ql">${label}${optional ? ` <span class="opt-tag">(optional)</span>` : ""}</span>`;
/** Form errors (GOV.UK error message + summary): each validator message maps to the control it's about, per form. */
type FErr = { id: string; msg: string } | undefined;
type FErrs = { id?: string; msg: string }[];
export const NIGHT_ERRS: [RegExp, string][] = [[/^Choose which night|^Night must|^Night \d+ is already posted \(.*To swap/, "night"], [/^Choose a juz/, "sj"], [/^Enter a page/, "sp"], [/^Start/, "fs"],
  [/^Choose how much/, "amt"], [/^End|^That is \d+ ayahs/, "ts"], [/^The note|too long for a scannable/, "note"], [/^Masjid name/, "m"]];
export const MASJID_ERRS: [RegExp, string][] = [[/masjid's name|^Masjid name/, "name"], [/donation link/, "donate"], [/^The goal/, "goal"], [/^Amount raised/, "raised"], [/currency/, "currency"]];
export const errFor = (map: [RegExp, string][], msg?: string): FErr => { const id = msg ? map.find(([re]) => re.test(msg))?.[1] : undefined; return id ? { id, msg: msg! } : undefined; };
/** The message under a control's label or legend, and the control's id and aria attributes. */
const fe = (es: FErrs, id: string) => es.filter((x) => x.id === id).map((x) => `<p class="err" id="e-${id}"><span class="vh">Error: </span>${esc(x.msg)}</p>`).join("");
const fa = (es: FErrs, id: string) => `id="f-${id}"${es.some((x) => x.id === id) ? ` aria-invalid="true"` : ""}`;
const errsFor = (map: [RegExp, string][], msgs: string[]): FErrs => msgs.map((m) => ({ id: errFor(map, m)?.id, msg: m }));
/** The top message: a link to the field when there is one (the summary), else plain. */
const topErr = (es: FErrs) =>
  !es.length ? "" : `<div class="errsum" role="alert"><b>There is a problem</b>${es.map((x) => `<p class="err">${x.id ? `<a href="#f-${x.id}">${esc(x.msg)}</a>` : esc(x.msg)}</p>`).join("")}</div>`;
// Narrows each ayah list to its surah; keeps the pick when it still exists, else the last ayah; "" (Just this ayah) stays.
const formScript = `<script>(()=>{const C=${JSON.stringify(AYAH_COUNTS)};for(const p of["f","t"]){const s=document.querySelector("[name="+p+"s]"),a=document.querySelector("[name="+p+"a]");const fill=()=>{const n=C[s.value-1]||286,v=a.value,b=a.options[0]&&a.options[0].value===""?a.options[0].text:null;a.innerHTML=(b!==null?'<option value="">'+b+"</option>":"")+Array.from({length:n},(_,i)=>"<option>"+(i+1)+"</option>").join("");a.value=v===""&&b!==null?"":Math.min(+v||1,n)};s.addEventListener("change",fill);fill()}})()</script>`;

const DEMOS: [string, string, string][] = [
  ["from=1:1&to=2:141", "Night 1 · Juz 1", "Al-Fatihah 1 to Al-Baqarah 141"],
  ["from=2:142&to=2:252", "Night 2 · Juz 2", "Al-Baqarah 142–252"],
  ["from=2:253&to=3:92", "Night 3 · Juz 3", "Al-Baqarah 253 to Ali 'Imran 92"],
];
type Key = { mid: string; k: string };
type Cont = { label: string };
function home(q: URLSearchParams, error?: string, key?: Key, cont?: Cont, replacing = false): string {
  const val = (k: string) => esc(q.get(k) ?? "");
  const { sm, amt } = formModes(q);
  const confirm = replacing ? q.get("confirm") : null; // a replace prompt, not an input error
  const e: FErrs = confirm || !error ? [] : errsFor(NIGHT_ERRS, [error]);
  const ref = (p: "f" | "t", cls: string, w = p === "f" ? "Start" : "Last") => `<div class="ref ${cls}">
<label><span class="hint">Surah</span><select ${fa(e, p + "s")} name="${p}s" aria-label="${w} surah">${surahOptions(q.get(`${p}s`) ?? "1")}</select></label>
<label><span class="hint">Ayah</span><select name="${p}a" aria-label="${w} ayah">${ayahOptions(q.get(`${p}a`), p === "t" ? "One ayah only" : undefined)}</select></label></div>`;
  const mode = (v: string, label: string) => `<label><input type="radio" name="sm" value="${v}"${sm === v ? " checked" : ""}>${label}</label>`;
  const juzSel = Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}"${q.get("sj") === String(i + 1) ? " selected" : ""}>Juz ${i + 1}</option>`).join("");
  const rep = key ? q.get("replace") : null;
  const nightField = !key ? "" : `${rep ? `<input type="hidden" name="replace" value="${esc(rep)}">` : ""}<fieldset><legend>Which night is this?</legend>${fe(e, "night")}<label><span class="hint">Night</span><input ${fa(e, "night")} type="number" name="night" min="1" max="30" inputmode="numeric" value="${rep && !q.has("night") ? esc(rep) : val("night")}"></label>${
        q.get("confirm") ? `<input type="hidden" name="confirm" value="${val("confirm")}">` : ""}</fieldset>`;
  const back = key ? `/m/${esc(key.mid)}/edit/${esc(key.k)}#nights` : "";
  return `${key ? rep ? `<a class="back" href="${back}">Back to your masjid page</a><h1 id="post">Change Night ${esc(rep)}</h1><p class="mut">Same link as before: anyone who opens it sees the corrected night.</p>` : `<h2 id="post">Post tonight's page</h2><p class="mut">It gets its own short link and shows on your masjid page.</p>` : `<section class="hero"><h1>A short guide to tonight's Tarawih</h1><p>For imams and organisers: enter what you'll recite tonight and get a link and QR code to share with your congregation. They'll see what each surah is about and a simple explanation, to read before or after salah.</p><p class="start">Posting every night for a masjid? <a class="btn btn-2 btn-sm" href="/m">Make a masjid page</a></p></section>`}
${confirm ? `<p class="notice" role="alert">${esc(error!)}</p>` : topErr(e)}<form class="night" action="/go" method="post" novalidate>${key ? `<input type="hidden" name="mid" value="${esc(key.mid)}"><input type="hidden" name="k" value="${esc(key.k)}">` : ""}${nightField}
<fieldset><legend>Where does ${rep ? "this night" : "tonight"} start?</legend>${fe(e, "fs")}${cont ? `<p class="hint cont">${esc(cont.label)}</p>` : ""}
<div class="seg">${mode("juz", "Juz")}${mode("page", "Page")}${mode("ayah", "Ayah")}</div>
<label class="m-juz"><span class="hint">Juz</span>${fe(e, "sj")}<select ${fa(e, "sj")} name="sj">${juzSel}</select></label>
<label class="m-page"><span class="hint">Page number (1–604, Madani mushaf)</span>${fe(e, "sp")}<input ${fa(e, "sp")} type="number" name="sp" inputmode="numeric" value="${esc(q.get("sp") ?? "1")}"></label>
${ref("f", "m-ayah")}</fieldset>
<fieldset><legend>How much will be recited?</legend>${fe(e, "amt")}
<select ${fa(e, "amt")} name="amt" aria-label="How much will be recited">${AMOUNTS.map(([v, , l]) => `<option value="${v}"${amt === v ? " selected" : ""}>${l}</option>`).join("")}</select>
<div class="m-end"><span class="hint">Last ayah</span>${fe(e, "ts")}${ref("t", "")}</div></fieldset>
${key ? "" : `<label>${field("Masjid name", true)}${fe(e, "m")}<input ${fa(e, "m")} name="m" maxlength="${LIMITS.name}" placeholder="e.g. Masjid Al-Noor" value="${val("m")}"></label>`}
<label>${field("Notes for attendees", true)}${fe(e, "note")}<textarea ${fa(e, "note")} name="note" rows="3" maxlength="${LIMITS.longNote}" placeholder="e.g. Parking is behind the school. Tonight we finish Al-Baqarah.">${val("note")}</textarea><span class="hint">Up to ${LIMITS.longNote} characters.</span></label>${
  key ? `<input type="hidden" name="keepf" value="${esc(q.get("keepf") ?? (q.get("keep") ? "1" : "0"))}"><label class="chk"><input type="checkbox" name="keep" value="1"${q.get("keep") ? " checked" : ""}>Use this note for future nights</label>` : ""}
${rep ? `<div class="btns form-btns"><button type="submit">Save changes</button><a class="btn btn-2" href="${back}">Cancel</a></div>` : `${confirm ? `<div class="btns form-btns">` : ""}<button type="submit"${confirm ? ` class="btn-2 btn-danger"` : ""}>${confirm ? `Replace Night ${esc(confirm)}` : key ? "Post tonight's page" : "Make tonight's page"}</button>${confirm ? `<script>(()=>{const f=document.currentScript.closest("form"),b=f.querySelector("button[type=submit]"),n=f.elements.night;n.addEventListener("input",()=>{const r=+n.value===${JSON.stringify(+confirm)};b.textContent=r?"Replace Night ${+confirm}":"Post tonight's page";b.classList.toggle("btn-danger",r);b.classList.toggle("btn-2",r)})})()</script><a class="btn btn-2" href="${back}">Cancel</a></div>` : ""}`}</form>${formScript}${key ? "" : `
<h2>See an example</h2><div class="demos">${DEMOS.map(([q, n, t]) => `<a class="demo" href="/n?${q}"><b>${n}</b><span>${t}</span></a>`).join("")}</div>`}`;
}

const ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz"; // 31 chars, no 0/1/i/l/o; lowercase so a typed link works
const ID_RE = new RegExp(`^[${ID_ALPHABET}]{6}$`);
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");

/** Runs an INSERT with a fresh random id, drawing again (twice at most) when the id is taken. */
async function withNewId(insert: (id: string) => Promise<unknown>): Promise<string> {
  for (let i = 0; ; i++) {
    const id = newId();
    try {
      await insert(id);
      return id;
    } catch (e) {
      if (i < 2 && /UNIQUE|PRIMARY KEY/i.test(String(e))) continue; // id taken: draw again
      throw e;
    }
  }
}
/** A masjid night is keyed by (masjid, night number): posting an existing number updates that row and keeps its id and link. */
async function saveMasjidNight(env: Env, v: Night): Promise<string> {
  let rowId = "";
  await withNewId(async (id) => {
    const row = await env.DB.prepare(
      "INSERT INTO nights (id, from_ref, to_ref, masjid, note, created_at, masjid_id, night) VALUES (?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (masjid_id, night) WHERE masjid_id IS NOT NULL DO UPDATE SET from_ref = excluded.from_ref, to_ref = excluded.to_ref, masjid = excluded.masjid, note = excluded.note RETURNING id",
    ).bind(id, ref(v.r.from), ref(v.r.to), v.masjid, v.note, Date.now(), v.masjidId, v.night).first<{ id: string }>();
    rowId = row!.id;
  });
  return rowId;
}
const saveNight = (env: Env, v: Night) => v.masjidId ? saveMasjidNight(env, v) :
  withNewId((id) => env.DB.prepare("INSERT INTO nights (id, from_ref, to_ref, masjid, note, created_at, masjid_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(id, ref(v.r.from), ref(v.r.to), v.masjid, v.note, Date.now(), v.masjidId ?? null).run());

const description = (r: Range) => {
  const themes = buildTimeline(r).flatMap((g) => g.items.map((it) => it.theme ?? "")).filter((t) => t && t.length <= 60).slice(0, 2);
  const j1 = juzOf(idx(r.from)), j2 = juzOf(idx(r.to));
  return `${r.count} ayah${r.count === 1 ? "" : "s"} · Juz ${j1 === j2 ? j1 : `${j1}–${j2}`}${themes.length ? ` · ${themes.join(" · ")}` : ""}`;
};
const nightTitle = (v: Night) => (v.masjid ? `${v.masjid} · ` : "") + title(v.r);
function renderNight(env: Env, v: Night, url: string, intros: Intro[] | null, profile?: Profile) {
  return page(nightTitle(v), nightPage(v.r, { night: v.night, masjid: v.masjid, note: v.note, intros: intros ?? [], url, profile }), 200,
    !intros ? "no-store" : profile ? "no-cache" : "public, max-age=3600", { description: description(v.r), url, image: ogImage(env) });
}
const notFound = (msg: string, status = 404) => page("Not found", `<h1>${esc(msg)}</h1><p><a href="/">Make a night's page</a></p>`, status);

// ---- Masjid profile: no login, a private edit link whose token is stored only as a sha256 hash.
const MONEY_MAX = 1_000_000_000;
/** Pages that carry the edit token: never cached, indexed or sent as a referrer. */
function priv(res: Response): Response {
  res.headers.set("referrer-policy", "no-referrer");
  res.headers.set("x-robots-tag", "noindex");
  res.headers.set("cache-control", "no-store");
  return res;
}
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const toProfile = (r: Record<string, unknown>): Profile => ({
  id: String(r.id), name: String(r.name ?? ""), donate_url: String(r.donate_url ?? ""), goal: num(r.goal), raised: num(r.raised), currency: String(r.currency ?? ""), default_note: String(r.default_note ?? ""),
});
async function sha256hex(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, "-").replace(/\//g, "_");
const TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;
/** The masjid when id and token match; null otherwise. Comparing sha256 hex with === is safe: a guess can't steer the hash. */
async function checkKey(env: Env, mid: string, k: string): Promise<Profile | null> {
  if (!ID_RE.test(mid) || !TOKEN_RE.test(k)) return null;
  const row = await env.DB.prepare("SELECT * FROM masjids WHERE id = ?").bind(mid).first<Record<string, unknown>>();
  return row && row.edit_hash === (await sha256hex(k)) ? toProfile(row) : null;
}

type MasjidForm = Omit<Profile, "id" | "default_note">;
/** The masjid form, or every problem with it in field order (GOV.UK: list all errors at once). */
export function validateMasjid(q: URLSearchParams): MasjidForm | string[] {
  const errs: string[] = [];
  const name = (q.get("name") ?? "").trim();
  if (!name) errs.push("Enter the masjid's name.");
  else if ([...name].length > LIMITS.name) errs.push(`Masjid name is over ${LIMITS.name} characters.`);
  let donate_url = (q.get("donate") ?? "").trim();
  if (donate_url) {
    let u: URL | null = null;
    try { u = new URL(donate_url); } catch { errs.push("The donation link isn't a valid web address. It should start with https://"); }
    if (u && u.protocol !== "https:") errs.push("The donation link must start with https://");
    else if (u) {
      donate_url = u.href;
      if (donate_url.length > 300) errs.push("The donation link is too long (300 characters at most).");
    }
  }
  const whole = (k: string, label: string, min: number): number | null => {
    const v = (q.get(k) ?? "").replace(/[,\s]/g, "");
    if (!v) return null;
    if (!/^\d+$/.test(v) || +v < min || +v > MONEY_MAX) return errs.push(`${label} must be a whole number from ${min} to ${MONEY_MAX.toLocaleString("en")}.`), null;
    return +v;
  };
  const goal = whole("goal", "The goal", 1);
  const currency = q.get("currency") ?? "USD";
  if (!CURRENCIES.includes(currency)) errs.push("Pick a currency from the list.");
  const raised = whole("raised", "Amount raised", 0);
  return errs.length ? errs : { name, donate_url, goal, raised, currency };
}

/** Money fields: keep digits (and a typed decimal point, so the server can reject it rather than silently multiply by 100) only as they're typed and group thousands, keeping the caret after the same digit. The server still validates. */
const moneyJs = `document.querySelectorAll("[data-money]").forEach(function(f){f.addEventListener("input",function(e){var c=f.selectionStart==null?f.value.length:f.selectionStart,before=f.value.slice(0,c).replace(/[^\\d.]/g,"").length,raw=f.value.replace(/[^\\d.]/g,""),k=raw.indexOf("."),ip=(k<0?raw:raw.slice(0,k)).replace(/^0+(?=\\d)/,"").slice(0,10),v=ip.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",")+(k<0?"":raw.slice(k));if(v===f.value)return;f.value=v;var i=0,n=0;while(i<v.length&&n<before){if(v[i]!==",")n++;i++}if(e.inputType==="deleteContentForward"&&v[i]===",")i++;f.setSelectionRange(i,i)})});`;

/** The "Use this note for future nights" box: ticked saves this note as the standing note; unticking a box that was shown ticked clears it. Left unticked, nothing changes, so editing an old night with its own note leaves the standing note alone. Best effort: the night is saved either way. */
async function saveDefaultNote(env: Env, prof: Profile, q: URLSearchParams, note: string) {
  const dn = q.get("keep") ? note : q.get("keepf") === "1" ? "" : prof.default_note;
  if (dn === prof.default_note) return;
  await env.DB.prepare("UPDATE masjids SET default_note = ? WHERE id = ?").bind(dn, prof.id).run().catch((e) => console.error("default note save failed", e));
}

function profileForm(action: string, q: URLSearchParams, button: string, errors: string[] = [], cancelHref?: string): string {
  const val = (k: string) => esc(q.get(k) ?? "");
  const cur = q.get("currency") ?? "USD", e = errsFor(MASJID_ERRS, errors);
  return `${topErr(e)}<form${cancelHref ? ` class="details"` : ""} action="${esc(action)}" method="post" novalidate>
<label>${field("Masjid name")}${fe(e, "name")}<input ${fa(e, "name")} name="name" required maxlength="${LIMITS.name}" placeholder="e.g. Masjid Al-Noor" value="${val("name")}"></label>
<label>${field("Donation link", true)}${fe(e, "donate")}<input ${fa(e, "donate")} name="donate" type="url" inputmode="url" placeholder="https://…" value="${val("donate")}"><span class="hint">Your masjid's own donation page; attendees see where it goes before they tap.</span></label>
<fieldset class="ref"><legend>Ramadan goal <span class="opt-tag">(optional)</span></legend>${fe(e, "goal")}${fe(e, "currency")}
<label><span class="hint">Goal</span><input ${fa(e, "goal")} name="goal" inputmode="numeric" autocomplete="off" data-money value="${val("goal")}"></label>
<label><span class="hint">Currency</span><select ${fa(e, "currency")} name="currency">${CURRENCIES.map((c) => `<option${c === cur ? " selected" : ""}>${c}</option>`).join("")}</select></label></fieldset>
<label>${field("Raised so far", true)}${fe(e, "raised")}<input ${fa(e, "raised")} name="raised" inputmode="numeric" autocomplete="off" data-money value="${val("raised")}"><span class="hint">Update it as donations come in.</span></label>
${cancelHref ? `<div class="btns form-btns"><button type="submit">${button}</button><a class="btn btn-2" href="${esc(cancelHref)}">Cancel</a></div>` : `<button type="submit">${button}</button>`}</form><script>${moneyJs}</script>`;
}
const profileQuery = (p: MasjidForm) =>
  new URLSearchParams({ name: p.name, donate: p.donate_url, goal: p.goal?.toLocaleString("en") ?? "", raised: p.raised?.toLocaleString("en") ?? "", currency: CURRENCIES.includes(p.currency) ? p.currency : "USD" });

async function newMasjid(env: Env, m: MasjidForm): Promise<{ id: string; k: string }> {
  const k = newToken(), hash = await sha256hex(k);
  const id = await withNewId((id) => env.DB.prepare("INSERT INTO masjids (id, name, edit_hash, donate_url, goal, raised, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, m.name, hash, m.donate_url, m.goal, m.raised, m.currency, Date.now()).run());
  return { id, k };
}

type MNight = { id: string; night: number | null; r: Range; note: string };
/** A masjid's nights, highest number first; rows without a number (posted before numbering) last, newest first. */
async function listNights(env: Env, mid: string): Promise<MNight[]> {
  const { results } = await env.DB.prepare("SELECT id, night, from_ref, to_ref, note FROM nights WHERE masjid_id = ? ORDER BY night IS NULL, night DESC, created_at DESC LIMIT 60")
    .bind(mid).all<Record<string, string | number | null>>();
  return (results ?? []).flatMap((n) => {
    const r = makeRange(parseRef(String(n.from_ref)), parseRef(String(n.to_ref)));
    return typeof r === "string" ? [] : [{ id: String(n.id), night: n.night === null ? null : Number(n.night), r, note: String(n.note ?? "") }];
  });
}
/** The lowest night number from 1 to 30 that isn't posted (undefined if all 30 are posted). */
const freeNight = (ns: MNight[]) => { for (let i = 1; i <= 30; i++) if (!ns.some((n) => n.night === i)) return i; };
const nextNight = (ns: MNight[]) => Math.min(30, Math.max(0, ...ns.map((n) => n.night ?? 0)) + 1);
const rangeText = (r: Range) => title(r).replace(/^Tonight: /, "");
const nightLabel = (n: MNight) => (n.night ? `Night ${n.night} · ` : "") + rangeText(n.r);
/** The post form's fields to change an existing night: its range as start ayah + end ayah, and note. */
const changeQuery = (n: MNight) => new URLSearchParams({
  night: String(n.night), replace: String(n.night), sm: "ayah", fs: String(n.r.from.s), fa: String(n.r.from.a), amt: "end",
  ts: String(n.r.to.s), ta: n.r.count === 1 ? "" : String(n.r.to.a), note: n.note,
});

/** Form defaults: the next night number, starting after the highest-numbered night (none when it ended the Quran). */
function continuation(ns: MNight[]): { q: URLSearchParams; cont?: Cont } {
  const q = new URLSearchParams({ night: String(nextNight(ns)) }), top = ns[0];
  if (!top || idx(top.r.to) + 1 >= TOTAL) return { q };
  const next = fromIdx(idx(top.r.to) + 1);
  for (const [k, v] of Object.entries({ sm: "ayah", fs: String(next.s), fa: String(next.a), amt: "p20" })) q.set(k, v);
  const which = top.night ? `Night ${top.night}` : "your last night";
  return { q, cont: { label: `Filled in to start at ${nm(next.s)} ${next.a}, right after ${which}.` } };
}

const REMOVED = (v: string) => (v === "" ? "That night was already removed." : v === "x" ? "Removed that night." : `Removed Night ${v}.`);
/** Each Remove posts on its own; with JS a shared dialog confirms first (Cancel has focus, Escape closes). */
const removeJs = `(()=>{const d=document.getElementById("rmdlg");if(!d||!d.showModal)return;let f;document.querySelectorAll("form.rm").forEach(x=>x.addEventListener("submit",e=>{if(x.dataset.ok)return;e.preventDefault();f=x;d.querySelector("h3").textContent="Remove "+x.dataset.label+"?";d.showModal()}));d.querySelector(".no").onclick=()=>d.close();d.querySelector(".yes").onclick=()=>{f.dataset.ok=1;d.close();f.requestSubmit()}})()`;
const yourNights = (ns: MNight[], self: string, masjid: string, status = "") => !ns.length ? "" : `<h2 id="nights">Your nights</h2>${status}<ul class="mynights">${ns.map((n) => { const l = n.night ? `Night ${n.night}` : esc(rangeText(n.r)); return `<li><span class="nl">${esc(nightLabel(n))}</span><span class="acts">${shareBtn(n, masjid)}<a class="btn btn-2 btn-sm" href="/t/${n.id}" target="_blank" rel="noopener" aria-label="View ${l}">View</a>${
  n.night ? `<a class="btn btn-2 btn-sm" href="${esc(self)}/night/${n.night}" aria-label="Change Night ${n.night}">Change</a>` : ""}<form class="rm" method="post" action="${esc(self)}/remove" data-label="${n.night ? `Night ${n.night}` : "this night"}"><input type="hidden" name="nid" value="${n.id}"><button type="submit" class="btn-2 btn-danger btn-sm" aria-label="Remove ${l}">Remove</button></form></span></li>`; }).join("")}</ul>
<dialog id="rmdlg" aria-labelledby="rmt"><h3 id="rmt">Remove this night?</h3><p>Its link will stop working for anyone who has it. This can't be undone.</p><div class="btns"><button type="button" class="btn-2 no" autofocus>Cancel</button><button type="button" class="btn-danger yes">Remove</button></div></dialog><script>${removeJs}</script>`;

const postedUrl = (env: Env, mid: string, k: string, id: string, updated: boolean) => `${env.PUBLIC_ORIGIN}/m/${mid}/edit/${k}?posted=${id}${updated ? "&updated=1" : ""}#nights`;
/** Opens on arrival after posting: the next step is sharing, so Share is the primary action. Drops ?posted so a reload doesn't reopen it. */
const postedDialog = (n: MNight, msg: string, masjid: string) =>
  `<dialog id="postdlg" aria-labelledby="pdt"><h3 id="pdt">${esc(msg.replace(/\.$/, ""))}</h3><p>${esc(rangeText(n.r))}. Share it with your congregation, or preview what they'll see.</p><div class="btns"><button type="button" class="btn-2 no">Done</button><a class="btn btn-2" href="/t/${n.id}" target="_blank" rel="noopener">Preview</a>${shareBtn(n, masjid, "")}</div></dialog>` +
  `<script>(()=>{const d=document.getElementById("postdlg");history.replaceState(null,"",location.pathname+"#nights");if(!d.showModal)return;d.querySelector(".no").onclick=()=>d.close();d.showModal()})()</script>`;
/** Change masjid details: its own page (GOV.UK check answers: Change opens the question on its own page). On a failed save it's refilled with what was typed. */
function detailsPage(p: Profile, k: string, failed?: { errors: string[]; q: URLSearchParams }): Response {
  const self = `/m/${p.id}/edit/${k}`;
  const form = profileForm(self, failed?.q ?? profileQuery(p), "Save details", failed?.errors, `${self}#profile`);
  return priv(page(`Change details · ${p.name}`, `<a class="back" href="${esc(self)}#profile">Back to your masjid page</a><h1>Change masjid details</h1>${form}`, failed ? 400 : 200));
}
const moneyOr = (n: number | null, cur: string) => (n === null ? "Not set" : money(n, cur));
async function editPage(env: Env, p: Profile, k: string, saved?: string, posted?: { id: string; updated: boolean }, o: { isNew?: boolean; removed?: boolean } = {}): Promise<Response> {
  const { isNew = false, removed = false } = o;
  let ns: MNight[] = [];
  try { ns = await listNights(env, p.id); } catch (e) { console.error("D1 read failed", e); }
  const c = continuation(ns);
  const dn = p.default_note;
  if (dn) c.q.set("note", dn); // a new night starts from the masjid's standing note
  if (dn && c.q.get("note") === dn) c.q.set("keep", "1");
  const done = posted && ns.find((n) => n.id === posted.id);
  if (done) saved = `${done.night ? `Night ${done.night}` : "Your night"} is ${posted!.updated ? "updated" : "posted"}.`;
  const self = `/m/${p.id}/edit/${k}`, pub = `${env.PUBLIC_ORIGIN}/m/${p.id}`;
  const details = `<h2 id="profile">Masjid details</h2><dl class="summary"><div><dt>Name</dt><dd>${esc(p.name)}</dd></div><div><dt>Donation link</dt><dd>${p.donate_url ? esc(p.donate_url) : "Not set"}</dd></div><div><dt>Ramadan goal</dt><dd>${moneyOr(p.goal, p.currency)}</dd></div><div><dt>Raised so far</dt><dd>${moneyOr(p.raised, p.currency)}</dd></div></dl><a class="btn btn-2" href="${esc(self)}/details">Change details</a>`;
  // A status whose redirect lands at #nights shows under that heading (while there are nights to list); others under the h1.
  const status = saved ? `<p role="status"><b>${esc(saved)}</b></p>` : "", atNights = !!ns.length && (!!posted || removed);
  const box = `<div class="priv"><b>This is your private link.</b> Bookmark it: it's how you post nights and update your goal. Anyone with it can edit your masjid page, so share the <a href="#share-pub">public link</a> instead.<p><code id="plink">${esc(env.PUBLIC_ORIGIN + self)}</code></p><button type="button" class="btn-2" id="pcopy" hidden>Copy private link</button></div><script>${copyJs("pcopy", "#plink")}</script>`;
  const body = `<h1>${esc(p.name)}</h1>${atNights ? "" : status}${isNew ? box : ""}
${done ? postedDialog(done, saved!, p.name) : ""}${home(c.q, undefined, { mid: p.id, k }, c.cont)}${yourNights(ns, self, p.name, atNights ? status : "")}${isNew ? "" : box}${details}
${hasCard(p) ? `<h2>How attendees see it</h2>${donateCard(p, { heading: false })}` : ""}
<div id="share-pub">${shareBlock(pub, "Share your masjid page", "Show this code at the masjid or share the link. Scanning it opens your public masjid page, with every night's guide.", `QR code for ${p.name}'s page`)}</div><script>${shareJs}</script>`;
  return priv(page(`Edit · ${p.name}`, body));
}

async function masjidRoutes(req: Request, env: Env, u: URL): Promise<Response> {
  const post = req.method === "POST";
  const form = async () => new URLSearchParams((await req.formData().catch(() => new FormData())) as unknown as Record<string, string>);
  try {
    if (u.pathname === "/m") {
      if (!post) return page("Make a masjid page", `<h1>Make a masjid page</h1><p class="mut">One page for your masjid: what's recited each night and what it means, past nights, and your donation goal. No account needed: you get a private link to edit it.</p>${profileForm("/m", new URLSearchParams(), "Make masjid page")}`, 200, "no-store", { description: "One page for your masjid: what's recited each night and what it means, past nights and your donation goal.", url: `${env.PUBLIC_ORIGIN}/m`, image: ogImage(env) });
      const q = await form(), m = validateMasjid(q);
      if (Array.isArray(m)) return page("Make a masjid page", `<h1>Make a masjid page</h1>${profileForm("/m", q, "Make masjid page", m)}`, 400);
      const { id, k } = await newMasjid(env, m);
      return priv(new Response(null, { status: 303, headers: { location: `${env.PUBLIC_ORIGIN}/m/${id}/edit/${k}?new=1` } }));
    }
    const rm = /^\/m\/([^/]+)\/edit\/([^/]+)\/remove$/.exec(u.pathname);
    if (rm) {
      const p = post ? await checkKey(env, rm[1], rm[2]) : null;
      if (!p) return priv(notFound("This masjid link isn't valid"));
      const nid = (await form()).get("nid") ?? "";
      const row = ID_RE.test(nid) ? await env.DB.prepare("DELETE FROM nights WHERE id = ? AND masjid_id = ? RETURNING night").bind(nid, p.id).first<{ night: number | null }>() : null;
      return priv(new Response(null, { status: 303, headers: { location: `${env.PUBLIC_ORIGIN}/m/${p.id}/edit/${rm[2]}?removed=${row ? (row.night ?? "x") : ""}#nights` } }));
    }
    const dt = /^\/m\/([^/]+)\/edit\/([^/]+)\/details$/.exec(u.pathname);
    if (dt) {
      const p = post ? null : await checkKey(env, dt[1], dt[2]);
      return p ? detailsPage(p, dt[2]) : priv(notFound("This masjid link isn't valid"));
    }
    const cn = /^\/m\/([^/]+)\/edit\/([^/]+)\/night\/([^/]+)$/.exec(u.pathname);
    if (cn) { // Change one night: its own page, back to the private page on Save or Cancel
      const p = post ? null : await checkKey(env, cn[1], cn[2]);
      if (!p) return priv(notFound("This masjid link isn't valid"));
      const n = (await listNights(env, p.id)).find((x) => x.night !== null && String(x.night) === cn[3]);
      if (!n) return priv(notFound("That night isn't posted"));
      const q = changeQuery(n);
      if (p.default_note && q.get("note") === p.default_note) q.set("keep", "1");
      return priv(page(`Change Night ${n.night} · ${p.name}`, home(q, undefined, { mid: p.id, k: cn[2] })));
    }
    const e = /^\/m\/([^/]+)\/edit\/([^/]+)$/.exec(u.pathname);
    if (e) {
      const p = await checkKey(env, e[1], e[2]);
      if (!p) return priv(notFound("This masjid link isn't valid"));
      const sp = u.searchParams;
      if (!post && sp.get("night")) return priv(new Response(null, { status: 301, headers: { location: `${env.PUBLIC_ORIGIN}/m/${p.id}/edit/${e[2]}/night/${encodeURIComponent(sp.get("night")!)}` } })); // old Change links
      if (!post) return editPage(env, p, e[2], sp.has("new") ? "Your masjid page is ready." : sp.has("saved") ? "Saved." : sp.has("removed") ? REMOVED(sp.get("removed")!) : undefined,
        sp.get("posted") ? { id: sp.get("posted")!, updated: sp.has("updated") } : undefined, { isNew: sp.has("new"), removed: sp.has("removed") });
      const q = await form(), m = validateMasjid(q);
      if (Array.isArray(m)) return detailsPage(p, e[2], { errors: m, q });
      await env.DB.prepare("UPDATE masjids SET name = ?, donate_url = ?, goal = ?, raised = ?, currency = ? WHERE id = ?")
        .bind(m.name, m.donate_url, m.goal, m.raised, m.currency, p.id).run();
      return priv(new Response(null, { status: 303, headers: { location: `${env.PUBLIC_ORIGIN}/m/${p.id}/edit/${e[2]}?saved=1#profile` } }));
    }
    const m = /^\/m\/([^/]+)$/.exec(u.pathname);
    if (!m || !ID_RE.test(m[1])) return notFound("No masjid at this link");
    const row = await env.DB.prepare("SELECT * FROM masjids WHERE id = ?").bind(m[1]).first<Record<string, unknown>>();
    if (!row) return notFound("No masjid at this link");
    const p = toProfile(row);
    const [top, ...rest] = await listNights(env, p.id);
    const pub = `${env.PUBLIC_ORIGIN}/m/${p.id}`;
    const body = `<h1>${esc(p.name)}</h1>${top ? `<h2>Nights</h2><a class="demo" href="/t/${top.id}"><b>${esc(nightLabel(top))}</b><span>${top.r.count} ayah${top.r.count === 1 ? "" : "s"} · what's recited and what it means</span></a>${
      rest.length ? `<div class="nights">${rest.map((n) => `<a href="/t/${n.id}">${esc(nightLabel(n))}</a>`).join("")}</div>` : ""}` : `<p class="mut">No nights posted yet.</p>`}
${hasCard(p) ? donateCard(p) : ""}${shareBlock(pub, "Share this page", "Send this page to family and friends: they can scan the code or open the link, with every night's guide.", `QR code for ${p.name}'s page`)}`;
    return page(p.name, body, 200, "no-cache", { description: `What's recited each night at ${p.name}, what it means, and past nights.`, url: pub, image: ogImage(env) });
  } catch (err) {
    console.error("D1 failed", err);
    return priv(notFound("Couldn't load this page. Please try again.", 503));
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.pathname === "/n/card.svg") { // the QR card for a link-only night, as /t/<id>/card.svg is for a stored one
      const v = validate(u.searchParams);
      if (typeof v === "string") return notFound("No night at this link");
      return new Response(cardSvg(canonicalUrl(env.PUBLIC_ORIGIN, v), v.masjid || "Tonight's Tarawih", rangeText(v.r)),
        { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400", "x-robots-tag": "noindex" } });
    }
    if (u.pathname === "/n") {
      const v = validate(u.searchParams);
      if (typeof v === "string") return page("Not a valid night", `<h1>Not a valid night</h1><p>${esc(v)}</p><p><a href="/">Back</a></p>`, 400);
      return renderNight(env, v, canonicalUrl(env.PUBLIC_ORIGIN, v), await loadIntros(env, v.r));
    }
    const cd = /^\/t\/([^/]+)\/card\.svg$/.exec(u.pathname);
    if (cd && ID_RE.test(cd[1])) {
      const n = await env.DB.prepare("SELECT n.from_ref, n.to_ref, n.night, n.masjid, m.name AS m_name FROM nights n LEFT JOIN masjids m ON m.id = n.masjid_id WHERE n.id = ?")
        .bind(cd[1]).first<Record<string, string | number | null>>().catch((e) => { console.error("D1 read failed", e); return undefined; });
      if (n === undefined) return notFound("Couldn't load this card. Please try again.", 503);
      const r = n && makeRange(parseRef(String(n.from_ref)), parseRef(String(n.to_ref)));
      if (!r || typeof r === "string") return notFound("No night at this link");
      const who = String(n!.m_name ?? n!.masjid ?? "") || "Tonight's Tarawih";
      return new Response(cardSvg(`${env.PUBLIC_ORIGIN}/t/${cd[1]}`, who, (n!.night ? `Night ${n!.night} · ` : "") + rangeText(r)),
        { headers: { "content-type": "image/svg+xml", "cache-control": "no-cache", "x-robots-tag": "noindex" } });
    }
    const t = /^\/t\/([^/]+)$/.exec(u.pathname);
    if (t) {
      if (!ID_RE.test(t[1])) return notFound("No night at this link");
      let row: Record<string, string> | null;
      try {
        row = await env.DB.prepare(
          "SELECT n.from_ref, n.to_ref, n.night, n.masjid, n.note, m.id AS mid, m.name AS m_name, m.donate_url, m.goal, m.raised, m.currency FROM nights n LEFT JOIN masjids m ON m.id = n.masjid_id WHERE n.id = ?",
        ).bind(t[1]).first();
      } catch (e) {
        console.error("D1 read failed", e);
        return notFound("Couldn't load tonight's page. Please try again.", 503);
      }
      if (!row) return notFound("No night at this link");
      const r = makeRange(parseRef(row.from_ref), parseRef(row.to_ref));
      if (typeof r === "string") return notFound("No night at this link");
      const profile = row.mid ? toProfile({ ...row, id: row.mid, name: row.m_name }) : undefined;
      const v: Night = { r, night: profile && row.night ? Number(row.night) : undefined, masjid: profile?.name ?? row.masjid, note: row.note };
      return renderNight(env, v, `${env.PUBLIC_ORIGIN}/t/${t[1]}`, await loadIntros(env, r), profile);
    }
    if (u.pathname === "/go") {
      const post = req.method === "POST";
      const q = post ? new URLSearchParams((await req.formData().catch(() => new FormData())) as unknown as Record<string, string>) : u.searchParams;
      const f = new URLSearchParams();
      for (const k of ["m", "note"]) f.set(k, q.get(k) ?? "");
      const mid = post ? q.get("mid") : null, key = mid !== null ? { mid, k: q.get("k") ?? "" } : undefined;
      const form = (err: string, status: number, replacing = false) => (key ? priv(page(q.get("replace") ? `Change Night ${q.get("replace")}` : "Post tonight's page", home(q, err, key, undefined, replacing), status)) : page("Tonight's Tarawih", home(q, err), status));
      let prof: Profile | null = null;
      if (key) {
        try {
          prof = await checkKey(env, key.mid, key.k);
        } catch (e) {
          console.error("D1 read failed", e);
          return form("Couldn't check your masjid link. Please try again.", 503);
        }
        if (!prof) return form("This masjid link isn't valid. Open your private masjid link again.", 403);
        f.set("m", prof.name);
      }
      const rf = resolveForm(q);
      if (typeof rf === "string") return form(rf, 400);
      f.set("from", rf.from);
      if (rf.to) f.set("to", rf.to);
      const v = validate(f, { stored: post });
      if (typeof v === "string") return form(v, 400);
      let replaced = false; // an existing night was overwritten: the dialog says "updated"
      if (prof) {
        let ns: MNight[];
        try {
          ns = await listNights(env, prof.id);
        } catch (e) {
          console.error("D1 read failed", e);
          return form("Couldn't save tonight's page. Please try again.", 503);
        }
        const raw = (q.get("night") ?? "").trim(), n = Number(raw), rep = q.get("replace");
        if (!raw) {
          q.set("night", rep ?? String(nextNight(ns)));
          return form("Choose which night this is.", 400);
        }
        if (!/^\d{1,2}$/.test(raw) || n < 1 || n > 30) return form("Night must be a number from 1 to 30.", 400);
        const ex = ns.find((x) => x.night === n);
        if (rep && rep !== String(n)) { // Change a night with a new number: renumber the same row, so its link stays
          const same = ex && ref(ex.r.from) === ref(v.r.from) && ref(ex.r.to) === ref(v.r.to) && ex.note === v.note;
          const cur = ns.find((x) => String(x.night) === rep);
          if (!cur && same) return await saveDefaultNote(env, prof, q, v.note), priv(new Response(null, { status: 303, headers: { location: postedUrl(env, prof.id, key!.k, ex!.id, true) } })); // a double tap after renumbering
          const taken = (x: MNight) => form(`Night ${n} is already posted (${rangeText(x.r)}).${freeNight(ns) ? ` To swap them, first move one to a free number, like Night ${freeNight(ns)}.` : " To swap them, remove one and post it again with the other number."}`, 409);
          if (ex) return taken(ex);
          if (!cur) return form(`Night ${rep} isn't posted anymore. Go back to your masjid page to see your nights.`, 404);
          let row: { id: string } | null;
          try {
            row = await env.DB.prepare("UPDATE nights SET night = ?, from_ref = ?, to_ref = ?, note = ?, masjid = ? WHERE id = ? AND masjid_id = ? RETURNING id") // by id, so a second Save racing the first is harmless
              .bind(n, ref(v.r.from), ref(v.r.to), v.note, v.masjid, cur.id, prof.id).first<{ id: string }>();
          } catch (e) {
            if (/UNIQUE/i.test(String(e))) return taken((await listNights(env, prof.id).catch(() => [])).find((x) => x.night === n) ?? cur);
            console.error("D1 write failed", e);
            return form("Couldn't save tonight's page. Please try again.", 503);
          }
          if (!row) return form(`Night ${rep} isn't posted anymore. Go back to your masjid page to see your nights.`, 404);
          await saveDefaultNote(env, prof, q, v.note);
          return priv(new Response(null, { status: 303, headers: { location: postedUrl(env, prof.id, key!.k, row.id, true) } }));
        }
        if (ex && ref(ex.r.from) === ref(v.r.from) && ref(ex.r.to) === ref(v.r.to) && ex.note === v.note)
          return await saveDefaultNote(env, prof, q, v.note), priv(new Response(null, { status: 303, headers: { location: postedUrl(env, prof.id, key!.k, ex.id, !!rep) } })); // a double tap: it's already posted
        if (ex && rep !== String(n) && q.get("confirm") !== String(n)) {
          q.set("confirm", String(n));
          return form(`Night ${n} is already posted (${rangeText(ex.r)}). Replace it (people with its link will see the new range), or change the night number.`, 409, true);
        }
        v.masjidId = prof.id;
        v.night = n;
        replaced = !!ex;
      }
      if (post) {
        try {
          const id = await saveNight(env, v);
          if (prof) await saveDefaultNote(env, prof, q, v.note);
          // A masjid night goes back to the private page, which confirms it and offers Preview and Share.
          return priv(new Response(null, { status: 303, headers: { location: prof ? postedUrl(env, prof.id, key!.k, id, replaced) : `${env.PUBLIC_ORIGIN}/t/${id}` } }));
        } catch (e) {
          console.error("D1 write failed", e);
          // Fall back to the stateless link only when it carries everything the imam typed.
          const plain = validate(f);
          if (key || typeof plain === "string") return form("Couldn't save tonight's page. Please try again.", 503);
          return new Response(null, { status: 302, headers: { location: canonicalUrl(env.PUBLIC_ORIGIN, plain) } });
        }
      }
      return new Response(null, { status: 302, headers: { location: canonicalUrl(env.PUBLIC_ORIGIN, v) } });
    }
    if (u.pathname === "/m" || u.pathname.startsWith("/m/")) return masjidRoutes(req, env, u);
    if (u.pathname !== "/") return notFound("Page not found");
    return page("Tonight's Tarawih", home(new URLSearchParams()), 200, "no-store", {
      description: "For imams: enter what you'll recite tonight and get a link and QR code to share with your congregation. They'll see what each surah is about and a simple explanation, to read before or after salah.",
      url: `${env.PUBLIC_ORIGIN}/`, image: ogImage(env) });
  },
};
