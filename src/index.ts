import { makeRange, parseRef, type Range } from "./range";
import { buildTimeline, type Span } from "./timeline";
import names from "../data/surah-names.json";

const nm = (s: number) => (names as string[][])[s - 1][0];

export interface Env { PUBLIC_ORIGIN: string }

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ref = (r: { s: number; a: number }) => `${r.s}:${r.a}`;
const spanText = (sp: Span) =>
  sp.from.s === sp.to.s
    ? `${nm(sp.from.s)} ${sp.from.a === sp.to.a ? `${sp.from.a}` : `${sp.from.a}–${sp.to.a}`}`
    : `${nm(sp.from.s)} ${sp.from.a} – ${nm(sp.to.s)} ${sp.to.a}`;
const link = (sp: Span) => `https://quran.com/${sp.from.s}/${sp.from.a}${sp.from.s === sp.to.s && sp.to.a !== sp.from.a ? `-${sp.to.a}` : ""}`;

function page(title: string, body: string, status = 200, cache = "no-store") {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
:root{color-scheme:light dark;--fg:#1b1b1b;--bg:#fbfaf7;--mut:#6b6b6b;--line:#e4e1da}
@media (prefers-color-scheme:dark){:root{--fg:#ece9e2;--bg:#141414;--mut:#9a968e;--line:#2c2b29}}
body{margin:0 auto;max-width:40rem;padding:1rem;font:16px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
h1{font-size:1.3rem;margin:.5rem 0}.mut{color:var(--mut)}a{color:inherit}
ol{list-style:none;padding:0}li.g{border-top:1px solid var(--line);padding:.6rem 0}li.g ul{padding-left:1rem;margin:.3rem 0}
footer{margin-top:2rem;font-size:.85rem;color:var(--mut)}</style>
<body>${body}<footer>Ayah themes: <a href="https://qul.tarteel.ai">Quranic Universal Library (QUL)</a> by Tarteel. Ruku' divisions: QUL Quran metadata. Surah names: Quran Foundation.</footer>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache } });
}

export function nightPage(r: Range): string {
  const groups = buildTimeline(r)
    .map((g) => `<li class="g"><b>${nm(g.span.from.s)}, ruku' ${g.n}</b> <span class="mut">${g.span.from.s === g.span.to.s ? `ayahs ${g.span.from.a}–${g.span.to.a}`.replace(/ayahs (\d+)–\1$/, "ayah $1") : spanText(g.span)}</span><ul>${g.items
      .map((it) => `<li><a href="${link(it.span)}">${it.theme ? esc(it.theme) : `<span class="mut">${spanText(it.span)}</span>`}</a></li>`)
      .join("")}</ul></li>`)
    .join("");
  return `<h1>Tonight: ${nm(r.from.s)} ${r.from.a} to ${nm(r.to.s)} ${r.to.a}</h1><p class="mut">${r.count} ayahs</p><ol>${groups}</ol>`;
}

export default {
  async fetch(req: Request, _env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.pathname === "/n") {
      const to = u.searchParams.get("to");
      const r = makeRange(parseRef(u.searchParams.get("from")), to ? parseRef(to) : undefined);
      if (typeof r === "string") return page("Not a valid night", `<h1>Not a valid night</h1><p>${esc(r)}</p>`, 400);
      return page(`Tonight: ${nm(r.from.s)} ${r.from.a} to ${nm(r.to.s)} ${r.to.a}`, nightPage(r), 200, "public, max-age=3600");
    }
    return page("Tonight's Tarawih", `<h1>Tonight's Tarawih</h1><p>Demo nights:</p><ul>
<li><a href="/n?from=1:1&to=2:141">Night 1 (juz 1)</a></li><li><a href="/n?from=2:142&to=2:252">Night 2 (juz 2)</a></li><li><a href="/n?from=2:253&to=3:92">Night 3 (juz 3)</a></li></ul>`);
  },
};
