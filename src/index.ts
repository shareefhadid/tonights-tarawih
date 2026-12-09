import { makeRange, parseRef, type Range } from "./range";
import { buildTimeline, type Span } from "./timeline";
import { getAyah, type Ayah, type QfEnv } from "./qf";
import names from "../data/surah-names.json";
import { encode } from "uqr";
import { AYAH_COUNTS } from "./quran";

export interface Env extends QfEnv { PUBLIC_ORIGIN: string }

export const LIMITS = { name: 60, note: 140, path: 450 }; // path: 500-byte QR budget minus a fixed 50-byte origin allowance

type Night = { r: Range; masjid: string; note: string };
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
const title = (r: Range) => `Tonight: ${nm(r.from.s)} ${r.from.a}${r.count > 1 ? ` to ${nm(r.to.s)} ${r.to.a}` : ""}`;
const spanText = (sp: Span) =>
  sp.from.s === sp.to.s
    ? `${nm(sp.from.s)} ${sp.from.a === sp.to.a ? `${sp.from.a}` : `${sp.from.a}–${sp.to.a}`}`
    : `${nm(sp.from.s)} ${sp.from.a} – ${nm(sp.to.s)} ${sp.to.a}`;
const ayahsText = (sp: Span) => (sp.from.a === sp.to.a ? `ayah ${sp.from.a}` : `ayahs ${sp.from.a}–${sp.to.a}`);

function page(t: string, body: string, status = 200, cache = "no-store") {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t)}</title><style>
@font-face{font-family:Hafs;src:url(/fonts/UthmanicHafs_V22.woff2) format("woff2");font-display:swap}
:root{color-scheme:light dark;--fg:#1b1b1b;--bg:#fbfaf7;--mut:#6b6b6b;--line:#e4e1da;--card:#f2efe8}
@media (prefers-color-scheme:dark){:root{--fg:#ece9e2;--bg:#141414;--mut:#9a968e;--line:#2c2b29;--card:#1e1d1b}}
body{margin:0 auto;max-width:40rem;padding:1rem;font:16px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
h1{font-size:1.35rem;line-height:1.3;margin:.5rem 0}h2{font-size:1.2rem;line-height:1.3;margin:2rem 0 .75rem;padding-bottom:.4rem;border-bottom:2px solid var(--fg)}.mut{color:var(--mut)}a{color:inherit}
.masjid{margin:0;font-weight:600;color:var(--mut)}
.imam{background:var(--card);border-radius:.5rem;padding:.75rem 1rem;margin:1rem 0}.imam b{display:block;font-size:.8rem;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.imam p{margin:.25rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
.ayah{margin:.75rem 0 1.25rem}.ayah .k{font-weight:600}details summary{cursor:pointer;font-weight:600;padding:.5rem 0}
.ar{font-family:Hafs,serif;font-size:1.75rem;line-height:2.2;direction:rtl;text-align:right;margin:.25rem 0}
.tr{margin:0}
ol{list-style:none;padding:0;margin:0}li.g{border-top:1px solid var(--line);padding:.75rem 0}li.g:first-child{border-top:0;padding-top:0}li.g>b{font-size:1.05rem}li.g ul{padding-left:1.1rem;margin:.3rem 0}
li.g li{margin:.2rem 0}li.g li .mut{font-size:.85rem;white-space:nowrap}
.share{display:flex;flex-direction:column;gap:.75rem;align-items:flex-start}.qr{width:min(220px,60vw);background:#fff;padding:.5rem;border-radius:.5rem}.qr svg{display:block;width:100%;height:auto}
.share .link{word-break:break-all;font-size:.9rem}.btns{display:flex;gap:.5rem}.btns button{padding:.55rem 1rem;cursor:pointer}#copied{margin:0;min-height:1.2em;font-size:.9rem}
form input,form select,form textarea{font:inherit;width:100%;box-sizing:border-box;padding:.5rem;border:1px solid var(--line);border-radius:.4rem;background:var(--bg);color:var(--fg)}
form{display:grid;gap:.9rem}form fieldset{border:0;padding:0;margin:0;display:grid;grid-template-columns:1fr 6rem;gap:.5rem}form legend{font-weight:600;margin-bottom:.3rem}form label{display:grid;gap:.25rem}.hint{font-size:.85rem;color:var(--mut)}
button{font:inherit;font-weight:600;padding:.7rem 1rem;border:0;border-radius:.4rem;background:var(--fg);color:var(--bg)}.err{color:#b3261e}@media (prefers-color-scheme:dark){.err{color:#f2b8b5}}
footer{margin-top:2rem;padding-top:1rem;border-top:1px solid var(--line);font-size:.85rem;color:var(--mut)}</style>
<body>${body}<footer>Quran text and translation: <a href="https://quran.foundation">Quran Foundation</a>. Ayah themes and ruku' divisions: <a href="https://qul.tarteel.ai">Quranic Universal Library (QUL)</a> by Tarteel. Arabic font: <a href="https://qurancomplex.gov.sa/en/techquran/dev/">KFGQPC Uthmanic Script Hafs</a>. Surah names: Quran Foundation.</footer>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache } });
}

/** QR as one path of horizontal runs (uqr's renderSVG draws every module, ~3x larger). */
function qrSvg(url: string): string {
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code for this night's link"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const shareBlock = (url: string) =>
  `<h2 id="share">Share tonight's link</h2><div class="share"><div class="qr">${qrSvg(url)}</div><a class="link" href="${esc(url)}">${esc(url)}</a><div class="btns"><button type="button" id="copy" hidden>Copy link</button><button type="button" id="native" hidden>Share…</button></div><p id="copied" role="status"></p></div>` +
  `<script>(()=>{const c=document.getElementById("copy"),n=document.getElementById("native"),s=document.getElementById("copied"),l=document.querySelector(".share .link"),u=l.href;c.hidden=false;` +
  `c.onclick=async()=>{try{await navigator.clipboard.writeText(u);s.textContent="Copied!"}catch{const r=document.createRange();r.selectNodeContents(l);const g=getSelection();g.removeAllRanges();g.addRange(r);s.textContent="Link selected, copy it from the menu"}setTimeout(()=>s.textContent="",3000)};` +
  `if(navigator.share){n.hidden=false;n.onclick=()=>navigator.share({title:document.title,url:u}).catch(()=>{})}})()</script>`;

const ayahBlock = (label: string, a: Ayah) =>
  `<div class="ayah"><div class="k">${label} · ${esc(a.key)}</div><p class="ar" lang="ar">${esc(a.arabic)}</p><p class="tr">${esc(a.translation)}</p></div>`;

export type Extras = { masjid?: string; note?: string; ayahs?: [Ayah, Ayah] | null; url?: string };

export function nightPage(r: Range, x: Extras = {}): string {
  const sp = (x: Span) => (x.from.s === x.to.s ? ayahsText(x) : spanText(x));
  const groups = buildTimeline(r)
    .map((g) => `<li class="g"><b>${nm(g.span.from.s)}, ruku' ${g.n}</b> <span class="mut">${g.span.from.s === g.span.to.s ? ayahsText(g.span) : spanText(g.span)}</span><ul>${g.items
      .map((it) => `<li>${it.theme ? `${esc(it.theme)} <span class="mut">${sp(it.span)}</span>` : `<span class="mut">${sp(it.span)}</span>`}</li>`)
      .join("")}</ul></li>`)
    .join("");
  const ayahs =
    x.ayahs === null
      ? ""
      : x.ayahs
        ? ayahBlock(r.count > 1 ? "Opens with" : "Ayah", x.ayahs[0]) + (r.count > 1 ? ayahBlock("Closes with", x.ayahs[1]) : "")
        : "";
  return `${x.masjid ? `<p class="masjid">${esc(x.masjid)}</p>` : ""}<h1>${esc(title(r))}</h1><p class="mut">${r.count} ayah${r.count === 1 ? "" : "s"}${x.url ? ` · <a href="#share">QR code and link</a>` : ""}</p>
${x.note ? `<div class="imam"><b>From the imam</b><p>${esc(x.note)}</p></div>` : ""}<h2>What will be recited</h2><ol>${groups}</ol>${x.url ? shareBlock(x.url) : ""}${ayahs ? `<details><summary>${r.count > 1 ? "Opening and closing ayahs" : "The ayah"}</summary>${ayahs}</details>` : ""}`;
}

/** "Al-Baqarah has 286 ayahs." for a well-formed ref whose ayah doesn't exist; null otherwise. */
function outOfRange(label: string, v: string | null): string | null {
  const m = /^\s*(\d{1,3})\s*:\s*(\d{1,3})\s*$/.exec(v ?? "");
  const s = m ? +m[1] : 0, max = AYAH_COUNTS[s - 1];
  return m && max && +m[2] > max ? `${label} ayah ${+m[2]} doesn't exist: ${nm(s)} has ${max} ayahs.` : null;
}

/** Shared by /n (and the form route in M3): range plus optional name and note. */
export function validate(q: URLSearchParams): Night | string {
  const to = q.get("to");
  const r = makeRange(parseRef(q.get("from")), to ? parseRef(to) : undefined);
  if (typeof r === "string") return outOfRange("Start", q.get("from")) ?? (to ? outOfRange("End", to) : null) ?? r;
  const masjid = (q.get("m") ?? "").trim(), note = (q.get("note") ?? "").replace(/\r\n?/g, "\n").trim(); // forms send CRLF
  if ([...masjid].length > LIMITS.name) return `Masjid name is over ${LIMITS.name} characters.`;
  if ([...note].length > LIMITS.note) return `Imam's note is over ${LIMITS.note} characters.`;
  const over = new TextEncoder().encode(canonicalPath({ r, masjid, note })).length - LIMITS.path;
  if (over > 0) return `The link is ${over} bytes too long for a scannable QR code. Shorten the name or note (Arabic letters take more space).`;
  return { r, masjid, note };
}

async function loadAyahs(env: Env, r: Range): Promise<[Ayah, Ayah] | null> {
  try {
    const first = getAyah(env, ref(r.from));
    const last = r.count > 1 ? getAyah(env, ref(r.to)) : first;
    return await Promise.all([first, last]);
  } catch (e) {
    console.error("QF failed", e);
    return null;
  }
}

const surahOptions = (sel: string | null) =>
  NAMES.map(([en, ar], i) => `<option value="${i + 1}"${sel === String(i + 1) ? " selected" : ""}>${i + 1}. ${esc(en)} · ${ar}</option>`).join("");

function home(q: URLSearchParams, error?: string): string {
  const val = (k: string) => esc(q.get(k) ?? "");
  const end = (p: "f" | "t", legend: string, required: boolean) => `<fieldset><legend>${legend}</legend>
<label><span class="hint">Surah</span><select name="${p}s">${surahOptions(q.get(`${p}s`) ?? (p === "f" ? "1" : null))}</select></label>
<label><span class="hint">Ayah</span><input name="${p}a" inputmode="numeric" pattern="[0-9]*" ${required ? "required" : ""} value="${val(`${p}a`)}"></label></fieldset>`;
  return `<h1>Tonight's Tarawih</h1><p class="mut">Make a link and QR code that shows your congregation what will be recited tonight.</p>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}<form action="/go" method="get">
${end("f", "Starts at", true)}${end("t", "Ends at", false)}<p class="hint" style="margin:-.5rem 0 0">Leave the end ayah empty for a single ayah.</p>
<label>Masjid name (optional)<input name="m" maxlength="${LIMITS.name}" value="${val("m")}"></label>
<label>Note from the imam (optional)<textarea name="note" rows="3" maxlength="${LIMITS.note}">${val("note")}</textarea><span class="hint">Up to ${LIMITS.note} characters. Arabic uses more of the link: name and note together fit about 70 Arabic characters.</span></label>
<button type="submit">Make tonight's link</button></form>
<h2>Demo nights</h2><ul><li><a href="/n?from=1:1&to=2:141">Night 1 (juz 1)</a></li><li><a href="/n?from=2:142&to=2:252">Night 2 (juz 2)</a></li><li><a href="/n?from=2:253&to=3:92">Night 3 (juz 3)</a></li></ul>`;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.pathname === "/n") {
      const v = validate(u.searchParams);
      if (typeof v === "string") return page("Not a valid night", `<h1>Not a valid night</h1><p>${esc(v)}</p><p><a href="/">Back</a></p>`, 400);
      const ayahs = await loadAyahs(env, v.r);
      const url = canonicalUrl(env.PUBLIC_ORIGIN, v);
      return page(title(v.r), nightPage(v.r, { masjid: v.masjid, note: v.note, ayahs, url }), 200, ayahs ? "public, max-age=3600" : "no-store");
    }
    if (u.pathname === "/go") {
      const q = u.searchParams, f = new URLSearchParams();
      f.set("from", `${q.get("fs") ?? ""}:${q.get("fa") ?? ""}`);
      if (q.get("ta")) f.set("to", `${q.get("ts") ?? ""}:${q.get("ta")}`);
      for (const k of ["m", "note"]) f.set(k, q.get(k) ?? "");
      const v = validate(f);
      if (typeof v === "string") {
        return page("Tonight's Tarawih", home(q, v), 400);
      }
      return new Response(null, { status: 302, headers: { location: canonicalUrl(env.PUBLIC_ORIGIN, v) } });
    }
    return page("Tonight's Tarawih", home(new URLSearchParams()));
  },
};
