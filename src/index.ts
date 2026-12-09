import { makeRange, parseRef, type Range } from "./range";
import { buildTimeline, type Span } from "./timeline";
import { getAyah, type Ayah, type QfEnv } from "./qf";
import names from "../data/surah-names.json";

export interface Env extends QfEnv { PUBLIC_ORIGIN: string }

export const LIMITS = { name: 60, note: 140 };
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
const link = (sp: Span) =>
  `https://quran.com/${sp.from.s}/${sp.from.a}${sp.from.s === sp.to.s && sp.to.a !== sp.from.a ? `-${sp.to.a}` : ""}`;

function page(t: string, body: string, status = 200, cache = "no-store", preloadFont = false) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t)}</title>${preloadFont ? `<link rel="preload" href="/fonts/UthmanicHafs_V22.woff2" as="font" type="font/woff2" crossorigin>` : ""}<style>
@font-face{font-family:Hafs;src:url(/fonts/UthmanicHafs_V22.woff2) format("woff2");font-display:swap}
:root{color-scheme:light dark;--fg:#1b1b1b;--bg:#fbfaf7;--mut:#6b6b6b;--line:#e4e1da;--card:#f2efe8}
@media (prefers-color-scheme:dark){:root{--fg:#ece9e2;--bg:#141414;--mut:#9a968e;--line:#2c2b29;--card:#1e1d1b}}
body{margin:0 auto;max-width:40rem;padding:1rem;font:16px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
h1{font-size:1.35rem;line-height:1.3;margin:.5rem 0}h2{font-size:1rem;margin:1.5rem 0 .5rem}.mut{color:var(--mut)}a{color:inherit}
.masjid{margin:0;font-weight:600;color:var(--mut)}
.imam{background:var(--card);border-radius:.5rem;padding:.75rem 1rem;margin:1rem 0}.imam b{display:block;font-size:.8rem;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
.imam p{margin:.25rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
.ayah{margin:.75rem 0 1.25rem}.ayah .k{font-size:.85rem;color:var(--mut)}
.ar{font-family:Hafs,serif;font-size:1.75rem;line-height:2.2;direction:rtl;text-align:right;margin:.25rem 0}
.tr{margin:0}
ol{list-style:none;padding:0;margin:0}li.g{border-top:1px solid var(--line);padding:.6rem 0}li.g ul{padding-left:1.1rem;margin:.3rem 0}
li.g li{margin:.15rem 0}li.g a{text-decoration-color:var(--line);text-underline-offset:.2em}
footer{margin-top:2rem;padding-top:1rem;border-top:1px solid var(--line);font-size:.85rem;color:var(--mut)}</style>
<body>${body}<footer>Quran text and translation: <a href="https://quran.foundation">Quran Foundation</a>. Ayah themes and ruku' divisions: <a href="https://qul.tarteel.ai">Quranic Universal Library (QUL)</a> by Tarteel. Arabic font: <a href="https://qurancomplex.gov.sa/en/techquran/dev/">KFGQPC Uthmanic Script Hafs</a>. Surah names: Quran Foundation.</footer>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache } });
}

const ayahBlock = (label: string, a: Ayah) =>
  `<div class="ayah"><div class="k">${label} · ${esc(a.key)}</div><p class="ar" lang="ar">${esc(a.arabic)}</p><p class="tr">${esc(a.translation)}</p></div>`;

export type Extras = { masjid?: string; note?: string; ayahs?: [Ayah, Ayah] | null };

export function nightPage(r: Range, x: Extras = {}): string {
  const groups = buildTimeline(r)
    .map((g) => `<li class="g"><b>${nm(g.span.from.s)}, ruku' ${g.n}</b> <span class="mut">${g.span.from.s === g.span.to.s ? ayahsText(g.span) : spanText(g.span)}</span><ul>${g.items
      .map((it) => `<li><a href="${link(it.span)}">${it.theme ? esc(it.theme) : `<span class="mut">${spanText(it.span)}</span>`}</a></li>`)
      .join("")}</ul></li>`)
    .join("");
  const ayahs =
    x.ayahs === null
      ? `<p class="mut">The opening and closing ayahs couldn't be loaded right now.</p>`
      : x.ayahs
        ? ayahBlock(r.count > 1 ? "Opens with" : "Ayah", x.ayahs[0]) + (r.count > 1 ? ayahBlock("Closes with", x.ayahs[1]) : "")
        : "";
  return `${x.masjid ? `<p class="masjid">${esc(x.masjid)}</p>` : ""}<h1>${esc(title(r))}</h1><p class="mut">${r.count} ayah${r.count === 1 ? "" : "s"}</p>
${x.note ? `<div class="imam"><b>From the imam</b><p>${esc(x.note)}</p></div>` : ""}${ayahs}<h2>What will be recited</h2><ol>${groups}</ol>`;
}

/** Shared by /n (and the form route in M3): range plus optional name and note. */
export function validate(q: URLSearchParams): { r: Range; masjid: string; note: string } | string {
  const to = q.get("to");
  const r = makeRange(parseRef(q.get("from")), to ? parseRef(to) : undefined);
  if (typeof r === "string") return r;
  const masjid = (q.get("m") ?? "").trim(), note = (q.get("note") ?? "").trim();
  if ([...masjid].length > LIMITS.name) return `Masjid name is over ${LIMITS.name} characters.`;
  if ([...note].length > LIMITS.note) return `Imam's note is over ${LIMITS.note} characters.`;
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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.pathname === "/n") {
      const v = validate(u.searchParams);
      if (typeof v === "string") return page("Not a valid night", `<h1>Not a valid night</h1><p>${esc(v)}</p><p><a href="/">Back</a></p>`, 400);
      const ayahs = await loadAyahs(env, v.r);
      return page(title(v.r), nightPage(v.r, { masjid: v.masjid, note: v.note, ayahs }), 200, ayahs ? "public, max-age=3600" : "no-store", true);
    }
    return page("Tonight's Tarawih", `<h1>Tonight's Tarawih</h1><p>Demo nights:</p><ul>
<li><a href="/n?from=1:1&to=2:141">Night 1 (juz 1)</a></li><li><a href="/n?from=2:142&to=2:252">Night 2 (juz 2)</a></li><li><a href="/n?from=2:253&to=3:92">Night 3 (juz 3)</a></li></ul>`);
  },
};
