import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { validate, type Env } from "../src/index";
import { _resetToken } from "../src/qf";

const env: Env = {
  PUBLIC_ORIGIN: "https://x.test", QF_CLIENT_ID: "id", QF_CLIENT_SECRET: "s",
  QF_AUTH_BASE: "https://auth.test", QF_API_BASE: "https://api.test",
  DB: undefined as unknown as D1Database,
};
const info = (s: string) => ({
  chapter_info: { source: "Adapted from Tafsir Ibn Ashur", text: `<p><strong>Themes and purpose:</strong></p><p><em>Surah ${s} establishes the truth &amp; completeness of the message for everyone who reads it.</em></p><p>More detail.</p>` },
});

function mockFetch(handler: (url: string) => Response) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => (calls.push(u), handler(u))));
  return calls;
}
const ok = (url: string) =>
  url.includes("/oauth2/token")
    ? Response.json({ access_token: "tok", expires_in: 3600 })
    : Response.json(info(url.split("/chapters/")[1].split("/")[0]));
const gz = async (s: string) => (await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()).byteLength;
const get = (q: string) => worker.fetch(new Request(`https://x.test/n?${q}`), env);

afterEach(() => { vi.unstubAllGlobals(); _resetToken(); });

describe("night page", () => {
  it("shows each surah's intro with 1 token call and one info call per surah", async () => {
    const calls = mockFetch(ok);
    const res = await get("from=2:253&to=3:92");
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age");
    expect(html).toContain("About Al-Baqarah");
    expect(html).toContain("Surah 3 establishes the truth &amp; completeness");
    expect(html).not.toContain("<em>");
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(1);
    expect(calls.filter((c) => c.includes("/info"))).toHaveLength(2);
  });
  it("shows the Al-Mukhtasar explanation under each theme, with the rest folded", async () => {
    mockFetch(ok);
    const html = await (await get("from=2:255&to=2:257")).text();
    expect(html).toContain("Allah&#39;s attributes");
    expect(html).toContain("Allah is the One Who alone deserves to be worshipped.");
    expect(html).toContain("Read the full explanation");
    expect(html).toContain("<b>256.</b>");
  });
  it("a grouped passage appears once", async () => {
    mockFetch(ok);
    const html = await (await get("from=2:3&to=2:4")).text();
    expect(html.match(/<b>3\.<\/b> They believe in the revelation/g)).toHaveLength(1);
    expect(html).not.toContain("<b>4.</b>");
  });
  it("a night starting mid-group still shows that group's explanation", async () => {
    mockFetch(ok);
    expect(await (await get("from=2:4&to=2:5")).text()).toContain("They believe in the revelation");
  });
  it("explanations are plain text", async () => {
    const { default: m } = await import("../data/mukhtasar.json");
    expect((m as string[]).filter((x) => /[<>]/.test(x))).toEqual([]);
  });
  it("Juz Amma gets an intro for every surah", async () => {
    mockFetch(ok);
    const html = await (await get("from=78:1&to=114:6")).text();
    expect(html.match(/<summary>About /g)).toHaveLength(37);
    const tafsir = html.slice(html.indexOf('id="tafsir"'));
    expect(tafsir).not.toContain("About ");
  });
  it("parallel 401s share one token refresh", async () => {
    let rejected = 0;
    const calls = mockFetch((u) => (u.includes("/info") && rejected < 2 ? (rejected++, new Response("", { status: 401 })) : ok(u)));
    expect(await (await get("from=2:253&to=3:92")).text()).toContain("About Ali");
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(2);
  });
  it("refetches the token once on 401", async () => {
    let first = true;
    const calls = mockFetch((u) => (u.includes("/info") && first ? ((first = false), new Response("", { status: 401 })) : ok(u)));
    expect(await (await get("from=1:1")).text()).toContain("About Al-Fatihah");
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(2);
  });
  it("a hanging token call times out and the page renders without intros", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) =>
      new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason)))));
    const html = await (await get("from=1:1")).text();
    expect(html).not.toContain("About Al-Fatihah");
    expect(html).toContain("I begin by calling on Allah");
  }, 10000);
  it("QF down: page still renders with summaries and no long cache", async () => {
    mockFetch((u) => (u.includes("token") ? ok(u) : new Response("", { status: 503 })));
    const res = await get("from=2:253&to=3:92");
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(html).toContain("ruku' 34");
    expect(html).not.toContain("About Al-Baqarah");
  });
  it("escapes masjid name and note everywhere", async () => {
    mockFetch(ok);
    const evil = `"><script>alert(1)</script>`;
    const html = await (await get(`from=1:1&m=${encodeURIComponent(evil)}&note=${encodeURIComponent(evil)}`)).text();
    expect(html.match(/<script/g)?.length ?? 0).toBe(6); // beacon + share block (sheet and noscript) + sheets + tabs + toast
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("<b>Notes</b>");
  });
  it("bad input is a 400 and makes no QF calls", async () => {
    const calls = mockFetch(ok);
    expect((await get("from=2:253&to=3:999")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("validate limits", () => {
  const q = (o: Record<string, string>) => new URLSearchParams({ from: "1:1", ...o });
  it("allows 60 Latin + 140 Latin characters", () =>
    expect(typeof validate(q({ m: "a".repeat(60), note: "b".repeat(140) }))).toBe("object"));
  it("allows about 70 Arabic characters across name and note", () =>
    expect(typeof validate(q({ m: "م".repeat(30), note: "ن".repeat(40) }))).toBe("object"));
  it("rejects Arabic that would make the QR too dense, saying by how much", () =>
    expect(validate(q({ m: "م".repeat(60), note: "ن".repeat(140) }))).toMatch(/\d+ bytes too long/));
  it("rejects over-long name and note", () => {
    expect(validate(q({ m: "a".repeat(61) }))).toMatch(/Masjid/);
    expect(validate(q({ note: "a".repeat(141) }))).toMatch(/note/);
  });
});

import { encode } from "uqr";
import { canonicalPath } from "../src/index";

describe("form, link and QR", () => {
  const go = (q: string) => worker.fetch(new Request(`https://x.test/go?${q}`), env);
  it("form submit redirects to the canonical link, dropping empty fields", async () => {
    const res = await go("fs=2&fa=253&ts=3&ta=92&m=&note=");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://x.test/n?from=2:253&to=3:92");
  });
  it("blank end ayah means a single ayah", async () =>
    expect((await go("fs=40&fa=61&ts=1&ta=")).headers.get("location")).toBe("https://x.test/n?from=40:61"));
  it("start by juz or page plus an amount redirects to the resolved range", async () => {
    expect((await go("sm=juz&sj=1&amt=p20")).headers.get("location")).toBe("https://x.test/n?from=1:1&to=2:141");
    expect((await go("sm=page&sp=1&amt=p5")).headers.get("location")).toBe("https://x.test/n?from=1:1&to=2:29");
    expect((await go("sm=juz&sj=2&amt=end&fs=9&fa=9&ts=2&ta=150")).headers.get("location")).toBe("https://x.test/n?from=2:142&to=2:150");
  });
  it("a bad page keeps the chosen mode, page and amount", async () => {
    const res = await go("sm=page&sp=605&amt=p10");
    const html = await res.text();
    expect(res.status).toBe(400);
    expect(html).toContain("Enter a page from 1 to 604.");
    expect(html).toContain('value="page" checked');
    expect(html).toContain('name="sp" inputmode="numeric" value="605"');
    expect(html).toContain('<option value="p10" selected>');
  });
  it("home defaults to Juz 1, 1 juz, with optional fields shown and marked", async () => {
    const html = await (await worker.fetch(new Request("https://x.test/"), env)).text();
    expect(html).toContain('value="juz" checked');
    expect(html).toContain('<option value="p20" selected>');
    expect(html).not.toContain("<details");
    expect(html).toContain('<span class="ql">Masjid name <span class="opt-tag">(optional)</span>');
    expect(html).toContain('<span class="ql">Notes for attendees <span class="opt-tag">(optional)</span>');
    expect(html).not.toContain('name="q"');
  });
  it("a rejected form keeps every typed value, escaped", async () => {
    const res = await go(`fs=1&fa=200&ts=3&ta=5&m=${encodeURIComponent('A"<b>')}&note=keep%20me`);
    const html = await res.text();
    expect(res.status).toBe(400);
    expect(html).toContain("<option selected>200</option>");
    expect(html).toContain('value="A&quot;&lt;b&gt;"');
    expect(html).toContain(">keep me</textarea>");
    expect(html).toMatch(/<option value="1" selected>/);
    expect(html).toContain("Start ayah 200 doesn&#39;t exist: Al-Fatihah has 7 ayahs.");
  });
  it("over-long Arabic is rejected with values refilled", async () => {
    const html = await (await go(`fs=1&fa=1&m=${encodeURIComponent("م".repeat(60))}&note=${encodeURIComponent("ن".repeat(100))}`)).text();
    expect(html).toMatch(/bytes too long/);
    expect(html).toContain("ن".repeat(100));
  });
  it("the QR and link field use the rebuilt canonical URL, ignoring stray params and the request host", async () => {
    mockFetch(ok);
    const html = await (await worker.fetch(new Request("https://preview.test/n?utm=x&to=3:92&from=2:253"), env)).text();
    expect(html).toContain('class="link" href="https://x.test/n?from=2:253&amp;to=3:92"');
    expect(html).toContain("<svg");
    expect(html).not.toContain("preview.test");
  });
  it("worst-case allowed link stays at QR version 15 or lower", () => {
    const night = validate(new URLSearchParams({ from: "2:253", to: "3:92", m: "م".repeat(30), note: "ن".repeat(40) }));
    if (typeof night === "string") throw new Error(night);
    const path = canonicalPath(night);
    expect(new TextEncoder().encode(path).length).toBeGreaterThan(400); // near the 450 cap, so this is a real worst case
    const url = "https://tonights-tarawih.shareefhadid.workers.dev" + path;
    expect(new TextEncoder().encode(url).length).toBeLessThanOrEqual(500);
    expect(encode(url, { ecc: "L" }).version).toBeLessThanOrEqual(15);
  });
  it("/n also says which ayah doesn't exist; start is reported first", async () => {
    expect(await (await get("from=2:999")).text()).toContain("Start ayah 999 doesn&#39;t exist: Al-Baqarah has 286 ayahs.");
    expect(await (await go("fs=2&fa=999&ts=3&ta=999")).text()).toContain("Start ayah 999");
    expect(await (await go("fs=2&fa=abc")).text()).toContain("Start ayah is not valid.");
  });
  it("a 140-character note with CRLF line breaks is accepted and stored as LF", async () => {
    const note = "a".repeat(69) + "\r\n" + "b".repeat(69);
    const res = await go(`fs=1&fa=1&note=${encodeURIComponent(note)}`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("%0A");
    expect(res.headers.get("location")).not.toContain("%0D");
  });
  it("worst-case 486-ayah night: small QR, page under 120 KB gzipped, link field matches the go Location", async () => {
    mockFetch(ok);
    const res = await go(`fs=2&fa=1&ts=3&ta=200&m=${encodeURIComponent("م".repeat(30))}&note=${encodeURIComponent("ن".repeat(40))}`);
    const loc = res.headers.get("location")!;
    const html = await (await worker.fetch(new Request(loc), env)).text();
    // 486 ayahs plus a version-15 QR: the QR stays small, and the page is well under budget once compressed
    const svg = html.slice(html.indexOf("<svg"), html.indexOf("</svg>"));
    expect(svg.length).toBeLessThan(25_000);
    expect(await gz(html)).toBeLessThan(120_000);
    expect(html).toContain(`class="link" href="${loc.replace(/&/g, "&amp;")}"`);
  });
  it("a typical one-juz night with a full Arabic note is under 40 KB gzipped", async () => {
    mockFetch(ok);
    const loc = (await go(`fs=2&fa=253&ts=3&ta=92&m=${encodeURIComponent("م".repeat(30))}&note=${encodeURIComponent("ن".repeat(40))}`)).headers.get("location")!;
    expect(await gz(await (await worker.fetch(new Request(loc), env)).text())).toBeLessThan(40_000);
  });
  it("home page renders the form and demo links", async () => {
    const html = await (await worker.fetch(new Request("https://x.test/"), env)).text();
    expect(html).toContain('action="/go"');
    expect(html).toContain("Night 3 · Juz 3");
  });
});

import { nightPage, preview } from "../src/index";
import { makeRange, parseRef } from "../src/range";
describe("night page layout", () => {
  const r = makeRange(parseRef("1:1"), parseRef("2:141")) as Exclude<ReturnType<typeof makeRange>, string>;
  const html = nightPage(r, { intros: [{ s: 2, paras: ["Themes and purpose:", "INTRO2 ".repeat(20)], source: "Ibn Ashur" }], url: "https://x.test/n?from=1:1&to=2:141" });
  it("tabs in order, intros in Intro (expanded for few surahs), each id once", () => {
    const ids = [...html.matchAll(/<section class="tab" id="(\w+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(["intro", "tafsir"]);
    expect(html.indexOf("<h3>About Al-Baqarah")).toBeLessThan(html.indexOf('id="tafsir"'));
    for (const id of ["intro", "tafsir", "share", "sections", "top"]) expect(html.match(new RegExp(`id="${id}"`, "g"))).toHaveLength(1);
  });
  it("a link-only night names its masjid as plain text, with no link to a masjid page", () => {
    expect(html).not.toContain('class="back"');
  });
  it("overview shows juz, counts and progress; chips link to every section", () => {
    expect(html).toContain('<span class="pill">Juz 1</span>');
    expect(html).toContain('<span class="pill">148 ayahs</span>');
    expect(html).toContain("Tonight ends in Juz 1 of 30.");
    const chips = html.match(/<a href="#s(\d+)">/g)!.map((a) => a.match(/\d+/)![0]);
    for (const c of chips) expect(html).toContain(`<section id="s${c}">`);
    expect(html).toMatch(/<nav class="dock"[^>]*><a href="#intro">Intro<\/a><a href="#tafsir">Tafsir<\/a><\/nav><button type="button" class="sharec" data-share data-card="\/n\/card\.svg\?from=[^"]+" data-url="[^"]+" data-sheet="share" [^>]*hidden><svg/);
    expect(html).toContain('</svg></button></div><dialog id="share" class="sheet"');
    expect(html.match(/id="share"/g)).toHaveLength(1);
    expect(html.match(/About Al-Baqarah/g)).toHaveLength(1);
  });
  it("has copy and share controls and no external links outside the footer", () => {
    expect(html).toContain('id="copy" hidden');
    expect(html).toContain('id="native" hidden');
    expect(html.split("<footer>")[0]).not.toMatch(/href="https?:\/\/(?!x\.test)/);
  });
});

describe("overview edges", () => {
  const R = (a: string, b: string) => makeRange(parseRef(a), parseRef(b)) as Exclude<ReturnType<typeof makeRange>, string>;
  it("labels juz ranges and never says 0%", () => {
    expect(nightPage(R("2:141", "2:142"))).toContain('<span class="pill">Juz 1–2</span>');
    expect(nightPage(R("78:1", "114:6"))).toContain('<span class="pill">Juz 30</span>');
    expect(nightPage(R("1:1", "1:7"))).toContain("Tonight ends in Juz 1 of 30.");
    expect(nightPage(R("78:1", "114:6"))).toContain("Tonight ends in Juz 30 of 30.");
    // the bar is sized by mushaf page, so it ends in the juz the sentence names
    for (const [a, b, j] of [["18:1", "18:74", 15], ["1:1", "1:7", 1], ["78:1", "114:6", 30]] as const) {
      const m = /<i class="now" style="left:min\(([\d.]+)%,calc\(100% - 4px\)\);width:max\(4px,([\d.]+)%\)"/.exec(nightPage(R(a, b)))!;
      const end = +m[1] + +m[2];
      expect(end).toBeGreaterThanOrEqual(((j - 1) / 30) * 100 - 1);
      expect(end).toBeLessThanOrEqual((j / 30) * 100 + 1);
    }
  });
});

describe("preview", () => {
  it("cuts at a sentence end, or a word with an ellipsis", () => {
    const s = "First sentence is long enough to matter here, honestly. " + "x ".repeat(200);
    expect(preview(s)).toBe("First sentence is long enough to matter here, honestly.");
    expect(preview("word ".repeat(100))).toMatch(/word…$/);
  });
});

/** Minimal D1 fake: one nights table keyed by id. */
function fakeDb(opts: { failInsert?: boolean; failSelect?: boolean; taken?: number } = {}) {
  const rows = new Map<string, Record<string, string>>();
  let taken = opts.taken ?? 0;
  const db = {
    rows,
    prepare: (sql: string) => ({
      bind: (...a: unknown[]) => ({
        run: async () => {
          if (opts.failInsert) throw new Error("D1_ERROR: quota");
          if (taken-- > 0) throw new Error("D1_ERROR: UNIQUE constraint failed: nights.id");
          rows.set(a[0] as string, { from_ref: a[1], to_ref: a[2], masjid: a[3], note: a[4] } as Record<string, string>);
          return {};
        },
        first: async () => {
          if (opts.failSelect) throw new Error("D1_ERROR: down");
          expect(sql).toMatch(/^SELECT/);
          return rows.get(a[0] as string) ?? null;
        },
      }),
    }),
  };
  return db;
}
const post = (e: Env, body: Record<string, string>) =>
  worker.fetch(new Request("https://x.test/go", { method: "POST", body: new URLSearchParams(body) }), e);

describe("link-only night card", () => {
  it("/n/card.svg draws the QR card with the masjid (or the app name) and the range", async () => {
    const res = await worker.fetch(new Request("https://x.test/n/card.svg?from=2:1&to=2:20&m=Al-Noor"), env);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    const svg = await res.text();
    expect(svg).toContain(">Al-Noor</text>");
    expect(svg).toContain(">Al-Baqarah 1–20</text>");
    const anon = await (await worker.fetch(new Request("https://x.test/n/card.svg?from=2:1&to=2:20"), env)).text();
    expect(anon).toContain(">Tonight's Tarawih</text>");
    expect((await worker.fetch(new Request("https://x.test/n/card.svg?from=999:1"), env)).status).toBe(404);
  });
});

describe("shortlinks", () => {
  const arabicName = "م".repeat(60), arabicNote = ("ب".repeat(139) + "\r\n").repeat(2).slice(0, 280);
  it("POST saves the night and the shortlink page shows everything, with its QR and preview tags", async () => {
    mockFetch(ok);
    const db = fakeDb(), e = { ...env, DB: db as unknown as D1Database };
    const res = await post(e, { fs: "2", fa: "255", ts: "", ta: "", m: arabicName, note: arabicNote });
    expect(res.status).toBe(303);
    const loc = res.headers.get("location")!;
    expect(loc).toMatch(/^https:\/\/x\.test\/t\/[23456789abcdefghjkmnpqrstuvwxyz]{6}$/);
    const page = await worker.fetch(new Request(loc), e);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain(arabicName);
    expect(html).toContain("1 ayah");
    expect(html).not.toContain('id="reflect"');
    expect(html).toContain(`data-share data-card="/t/${loc.slice(-6)}/card.svg" data-url="${loc}" data-sheet="share" data-id="${loc.slice(-6)}"`); // Share in the dock sends the QR card
    expect(html).toContain('<meta property="og:image" content="https://x.test/og.jpg">');
    expect(html).toMatch(/<meta property="og:description" content="1 ayah · Juz \d+[^"]*">/);
  });
  it("retries when an id is taken", async () => {
    const db = fakeDb({ taken: 1 }), e = { ...env, DB: db as unknown as D1Database };
    expect((await post(e, { fs: "1", fa: "1", ts: "1", ta: "7" })).status).toBe(303);
    expect(db.rows.size).toBe(1);
  });
  it("a failed save falls back to the plain link when it carries everything, else re-renders the form", async () => {
    const e = { ...env, DB: fakeDb({ failInsert: true }) as unknown as D1Database };
    const a = await post(e, { fs: "1", fa: "1", ts: "1", ta: "7", m: "Noor" });
    expect(a.status).toBe(302);
    expect(a.headers.get("location")).toBe("https://x.test/n?from=1:1&to=1:7&m=Noor");
    const b = await post(e, { fs: "1", fa: "1", ts: "", ta: "", note: "x".repeat(200) });
    expect(b.status).toBe(503);
    expect(await b.text()).toContain("Couldn&#39;t save");
  });
  it("unknown, malformed and unreadable ids", async () => {
    const e = { ...env, DB: fakeDb() as unknown as D1Database };
    expect((await worker.fetch(new Request("https://x.test/t/abcdef"), e)).status).toBe(404);
    expect((await worker.fetch(new Request("https://x.test/t/" + "a".repeat(600)), e)).status).toBe(404);
    const down = { ...env, DB: fakeDb({ failSelect: true }) as unknown as D1Database };
    const r = await worker.fetch(new Request("https://x.test/t/abcdef"), down);
    expect(r.status).toBe(503);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});

describe("form selects", () => {
  it("lists ayahs for the chosen surah and offers Just this ayah for the end", async () => {
    const html = await (await worker.fetch(new Request("https://x.test/"), env)).text();
    expect(html).toMatch(/<select name="fa" aria-label="Start ayah">(<option>\d+<\/option>){286}<\/select>/);
    expect(html).toContain('const C=[7,286,200,');
    expect(html).toContain('<select name="ta" aria-label="Last ayah"><option value="">One ayah only</option>');
    expect(html).toContain('method="post"');
  });
});

describe("edges", () => {
  it("POST without a form body is a 400 with the form, and unknown paths 404", async () => {
    const r = await worker.fetch(new Request("https://x.test/go", { method: "POST" }), env);
    expect(r.status).toBe(400);
    expect((await worker.fetch(new Request("https://x.test/og.png"), env)).status).toBe(404);
  });
});

describe("sajdah and revelation", () => {
  const R = (a: string, b: string) => makeRange(parseRef(a), parseRef(b)) as Exclude<ReturnType<typeof makeRange>, string>;
  const card = (h: string) => h.match(/<div class="sajdah">.*?<\/div>/s)?.[0] ?? "";
  it("data: 14 QF sajdah keys, 114 revelation rows with orders 1..114", async () => {
    const { default: k } = await import("../data/sajdah.json");
    const { default: rv } = await import("../data/revelation.json");
    expect(k).toHaveLength(14);
    for (const x of k as string[]) expect(parseRef(x)).not.toBeNull();
    expect((rv as [number, string, number][]).map((r) => r[2]).sort((a, b) => a - b)).toEqual(Array.from({ length: 114 }, (_, i) => i + 1));
  });
  it("edges: 7:1–205 has nothing, 7:206–8:5 has card, pill and badge", () => {
    const none = nightPage(R("7:1", "7:205"));
    expect(none).not.toContain('class="sajdah"');
    expect(none).not.toContain(">Sajdah<");
    expect(none).not.toContain('class="badge"');
    const h = nightPage(R("7:206", "8:5"));
    expect(card(h)).toContain("Al-A&#39;raf 206");
    expect(card(h)).toContain("straight down to sujud");
    expect(card(h)).not.toMatch(/\bwill\b/);
    expect(h).toContain('<span class="pill">Sajdah</span>');
    expect(h).toContain('<span class="badge">Sajdah · ayah 206</span>');
  });
  it("lists several in order, and a single ayah on a sajdah", () => {
    expect(card(nightPage(R("78:1", "114:6")))).toMatch(/Al-Inshiqaq 21, Al-&#39;Alaq 19/);
    expect(card(nightPage(R("32:15", "32:15")))).toContain("As-Sajdah 15");
  });
  it("Al-Hajj 77 alone triggers the card with the note, instruction, pill and its own badge", () => {
    const both = card(nightPage(R("22:1", "22:78")));
    expect(both).toContain("Al-Hajj 18");
    expect(both).toContain("Many imams also prostrate at Al-Hajj 77");
    const h = nightPage(R("22:19", "22:78"));
    expect(card(h)).toContain("Many imams prostrate at Al-Hajj 77");
    expect(card(h)).toContain("straight down to sujud");
    expect(card(h)).not.toContain("Al-Hajj 18");
    expect(h).toContain('<span class="pill">Sajdah</span>');
    expect(h).toContain("Sajdah for some imams · ayah 77");
    expect(h).not.toContain('<span class="badge">Sajdah · ayah');
  });
  it("ordinals", async () => {
    const { revealed } = await import("../src/index");
    expect([68, 73, 93, 92, 103, 112].map((s) => revealed(s).order)).toEqual(["2nd", "3rd", "11th", "9th", "13th", "22nd"]);
  });
  it("intro tags: place and ordinal", () => {
    const i = (s: number) => ({ s, paras: ["P ".repeat(40)], source: "S" });
    const h = nightPage(R("2:1", "2:5"), { intros: [i(2)] });
    expect(h).toContain("Medinan · 87th revealed");
    expect(nightPage(R("96:1", "96:5"), { intros: [i(96)] })).toContain("Meccan · 1st revealed");
    const amma = nightPage(R("78:1", "114:6"), { intros: Array.from({ length: 37 }, (_, k) => i(78 + k)) });
    expect(amma.match(/<summary>About [^<]+<span class="mut">· (Meccan|Medinan)<\/span>/g)).toHaveLength(37);
  });
});

describe("analytics beacon on rendered pages", () => {
  it("the home page carries the beacon with the site token", async () => {
    const html = await (await worker.fetch(new Request("https://x.test/"), env)).text();
    expect(html).toContain("static.cloudflareinsights.com/beacon.min.js");
    expect(html).toContain('{"token":"c0206015288b441087dc971ae0c108a8"}');
  });
});
