import { afterEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import worker, { donateCard, validateMasjid, errFor, NIGHT_ERRS, MASJID_ERRS, nightPage, type Env } from "../src/index";
import { makeRange, parseRef, type Range } from "../src/range";
import { idx } from "../src/quran";
import { _resetToken } from "../src/qf";

/** Real SQL: in-memory SQLite with the repo's migrations, behind D1's prepare/bind/first/all/run. */
const MIGRATIONS = ["0001_nights.sql", "0002_masjid_nights_index.sql", "0003_night_numbers.sql", "0004_default_note.sql", "0005_drop_questions.sql"];
function sqliteDb(upto = MIGRATIONS.length) {
  const db = new Database(":memory:");
  for (const f of MIGRATIONS.slice(0, upto)) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  const d1 = {
    sql: db,
    prepare: (sql: string) => {
      const st = db.prepare(sql);
      const ops = (a: unknown[]) => ({
        first: async () => (st.get(...a) as Record<string, unknown>) ?? null,
        all: async () => ({ results: st.all(...a) }),
        run: async () => (st.run(...a), {}),
      });
      return { bind: (...a: unknown[]) => ops(a), ...ops([]) };
    },
  };
  return d1;
}
const mkEnv = (DB: unknown): Env => ({
  PUBLIC_ORIGIN: "https://x.test", QF_CLIENT_ID: "id", QF_CLIENT_SECRET: "s",
  QF_AUTH_BASE: "https://auth.test", QF_API_BASE: "https://api.test", DB: DB as D1Database,
});
const ok = (url: string) =>
  url.includes("/oauth2/token")
    ? Response.json({ access_token: "tok", expires_in: 3600 })
    : Response.json({ chapter_info: { source: "S", text: "<p>Intro text that is long enough to show up as a paragraph here.</p>" } });
afterEach(() => { vi.unstubAllGlobals(); _resetToken(); });
const req = (e: Env, path: string, body?: Record<string, string>) =>
  worker.fetch(new Request(`https://x.test${path}`, body ? { method: "POST", body: new URLSearchParams(body) } : {}), e);
const externals = (html: string) =>
  [...html.replace(/<footer>.*<\/footer>/s, "").matchAll(/href="(https?:[^"]+)"/g)].map((m) => m[1]).filter((h) => !h.startsWith("https://x.test"));

/** Where a post landed: a masjid post returns to the private page with ?posted=<night id>. */
const nightOf = (r: Response) => { const u = new URL(r.headers.get("location")!); return u.searchParams.has("posted") ? `/t/${u.searchParams.get("posted")}` : u.pathname; };
const profile = { name: "Masjid Al-Noor", donate: "https://give.example.org/noor", goal: "50,000", raised: "12000", currency: "CAD" };
async function create(e: Env, body: Record<string, string> = profile) {
  const r = await req(e, "/m", body);
  expect(r.status).toBe(303);
  expect(r.headers.get("referrer-policy")).toBe("no-referrer");
  const loc = new URL(r.headers.get("location")!);
  const [, , id, , k] = loc.pathname.split("/");
  return { id, k, edit: loc.pathname };
}

describe("masjid profile", () => {
  it("creates a masjid, stores only the token's hash, and the edit page is private", async () => {
    const db = sqliteDb(), e = mkEnv(db);
    const { id, k, edit } = await create(e);
    const row = db.sql.prepare("SELECT * FROM masjids WHERE id = ?").get(id) as Record<string, unknown>;
    expect(row.edit_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(k);
    expect(row.goal).toBe(50000);
    const page = await req(e, edit);
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(page.headers.get("x-robots-tag")).toBe("noindex");
    const html = await page.text();
    expect(html).toContain(`name="mid" value="${id}"`);
    expect(html).toContain(`name="k" value="${k}"`);
    expect(html).toContain("This is your private link");
  });
  it("a wrong or malformed token is a 404", async () => {
    const e = mkEnv(sqliteDb());
    const { id } = await create(e);
    expect((await req(e, `/m/${id}/edit/${"A".repeat(24)}`)).status).toBe(404);
    expect((await req(e, `/m/${id}/edit/nope`)).status).toBe(404);
    expect((await req(e, `/m/${id}/edit/${"A".repeat(24)}`, profile)).status).toBe(404);
    expect((await req(e, `/m/${id}/edit/${"A".repeat(24)}/details`)).status).toBe(404);
  });
  it("saving details updates the row", async () => {
    const db = sqliteDb(), e = mkEnv(db);
    const { id, edit } = await create(e);
    const r = await req(e, edit, { ...profile, name: "Al-Noor Centre", raised: "20000" });
    expect(r.status).toBe(303);
    expect(db.sql.prepare("SELECT name, raised FROM masjids WHERE id = ?").get(id)).toEqual({ name: "Al-Noor Centre", raised: 20000 });
  });
  it("a failed save keeps what was typed and shows the error first", async () => {
    const e = mkEnv(sqliteDb());
    const { edit } = await create(e);
    const r = await req(e, edit, { ...profile, name: "New Name", raised: "12500.75" });
    expect(r.status).toBe(400);
    const h = await r.text();
    expect(h).toContain('value="New Name"');
    expect(h).toContain("Change masjid details");
    expect(h).not.toContain("Post tonight");
    expect((await req(e, `${edit}/details`)).status).toBe(200);
    expect(h).toContain(`<a class="btn btn-2" href="${edit}#profile">Cancel</a>`);
  });
  it("the browser doesn't block an empty name: the app's own error shows, with what was typed kept; no example values in the money fields", async () => {
    const e = mkEnv(sqliteDb());
    const form = await (await req(e, "/m")).text();
    expect(form).toContain('method="post" novalidate>');
    expect(form).not.toMatch(/placeholder="(50|12),000"/);
    const r = await req(e, "/m", { ...profile, name: "" });
    expect(r.status).toBe(400);
    const h = await r.text();
    expect(h).toContain('<div class="errsum" role="alert"><b>There is a problem</b><p class="err"><a href="#f-name">Enter the masjid&#39;s name.</a></p>');
    expect(h).toContain('value="https://give.example.org/noor"');
  });

  it("home offers the masjid page before the night form, once", async () => {
    const e = mkEnv(sqliteDb());
    const h = await (await req(e, "/")).text();
    expect(h.indexOf('href="/m"')).toBeLessThan(h.indexOf('<form class="night"'));
    expect(h.match(/href="\/m"/g)).toHaveLength(1);
  });

  it("retries when a masjid id is taken", async () => {
    let taken = 1;
    const rows: unknown[] = [];
    const db = { prepare: () => ({ bind: (...a: unknown[]) => ({ run: async () => { if (taken-- > 0) throw new Error("D1_ERROR: UNIQUE constraint failed: masjids.id"); rows.push(a); return {}; } }) }) };
    expect((await req(mkEnv(db), "/m", profile)).status).toBe(303);
    expect(rows.length).toBe(1);
  });
});

describe("validateMasjid", () => {
  const v = (o: Record<string, string>) => validateMasjid(new URLSearchParams({ name: "N", ...o }));
  it("accepts https only and normalises", () => {
    expect(String(v({ donate: "javascript:alert(1)" }))).toMatch(/https/);
    expect(String(v({ donate: "http://a.org" }))).toMatch(/https/);
    expect(String(v({ donate: "not a url" }))).toMatch(/valid/);
    expect((v({ donate: "https://A.org" }) as { donate_url: string }).donate_url).toBe("https://a.org/");
  });
  it("goal is 1+ or empty, raised 0+ or empty, currency from the list", () => {
    expect(String(v({ goal: "0" }))).toMatch(/goal/i);
    expect(String(v({ goal: "-5" }))).toMatch(/goal/i);
    expect(String(v({ raised: "1.5" }))).toMatch(/raised/i);
    expect(v({ goal: "", raised: "" })).toMatchObject({ goal: null, raised: null, currency: "USD" });
    expect(String(v({ currency: "XXX" }))).toMatch(/currency/);
    expect(validateMasjid(new URLSearchParams({ name: " " }))).toEqual(["Enter the masjid's name."]);
  });
});

describe("donation card", () => {
  it("survives an empty currency and no goal, and shows where the link goes", () => {
    const h = donateCard({ id: "abcdef", name: "N", donate_url: "https://give.example.org/x", goal: null, raised: null, currency: "", default_note: "" });
    expect(h).toContain("Donate at give.example.org");
    expect(h).not.toContain("NaN");
    expect(h).not.toContain('class="bar"');
    const g = donateCard({ id: "abcdef", name: "N", donate_url: "", goal: 100, raised: 250, currency: "", default_note: "" });
    expect(g).toContain("width:100.0%");
    expect(g).toContain("$250");
    expect(g).not.toContain("<a class=\"btn\"");
  });
});

describe("nights attached to a masjid", () => {
  it("posting from the edit page attaches the night; the night shows the card and Donate in the dock; the masjid page lists it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(u)));
    const db = sqliteDb(), e = mkEnv(db);
    const { id, k } = await create(e);
    const r = await req(e, "/go", { mid: id, k, night: "1", sm: "ayah", amt: "end", fs: "2", fa: "1", ts: "2", ta: "20", m: "ignored" });
    expect(r.status).toBe(303);
    const night = nightOf(r);
    const n = await req(e, night);
    expect(n.headers.get("cache-control")).toBe("no-cache");
    const html = await n.text();
    expect(html).toContain(`<a class="back" href="/m/${id}">All nights at <bdi>Masjid Al-Noor</bdi></a><section class="tab" id="intro"`);
    expect(html).toContain('<p class="masjid">Night 1</p>');
    expect(html).toMatch(/<a href="#tafsir">Tafsir<\/a><a href="#donate">Donate<\/a><\/nav><button type="button" class="sharec" data-share[^>]*><svg/);
    expect(html).toMatch(/<section class="tab" id="donate"[^>]*><h2>Support Masjid Al-Noor<\/h2>/);
    expect(html.match(/id="donate"/g)).toHaveLength(1);
    expect(html).toContain("CA$12,000");
    expect(html).toContain(`href="/m/${id}"`);
    expect(externals(html)).toEqual(["https://give.example.org/noor"]);
    expect(html).toContain('rel="noopener noreferrer"');
    // a rename shows the new name on old nights
    db.sql.prepare("UPDATE masjids SET name = 'Renamed' WHERE id = ?").run(id);
    expect(await (await req(e, night)).text()).toContain('All nights at <bdi>Renamed</bdi></a>');
    await req(e, "/go", { mid: id, k, night: "2", sm: "ayah", amt: "end", fs: "2", fa: "21", ts: "2", ta: "40" });
    const mr = await req(e, `/m/${id}`);
    expect(mr.headers.get("cache-control")).toBe("no-cache");
    const m = await mr.text();
    expect(m).not.toMatch(/Latest night|Earlier nights/);
    expect(m).toContain("Night 2 · Al-Baqarah 21–40");
    expect(m.indexOf("Night 2 · Al-Baqarah 21–40")).toBeLessThan(m.indexOf("Night 1 · Al-Baqarah 1–20"));
    expect(externals(m)).toEqual(["https://give.example.org/noor"]);
  });
  it("an unattached shortlink still loads through the LEFT JOIN, with no card", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(u)));
    const e = mkEnv(sqliteDb());
    const r = await req(e, "/go", { fs: "1", fa: "1", ts: "1", ta: "7" });
    const n = await req(e, new URL(r.headers.get("location")!).pathname);
    expect(n.status).toBe(200);
    const html = await n.text();
    expect(html).not.toContain('id="donate"');
    expect(externals(html)).toEqual([]);
  });
  it("the edit page continues after the latest night, or starts at juz 1", async () => {
    const db = sqliteDb(), e = mkEnv(db);
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(String(u))));
    const { id, k } = await create(e);
    let html = await (await req(e, `/m/${id}/edit/${k}`)).text();
    expect(html).toContain('value="juz" checked');
    expect(html).not.toContain("Filled in to start");
    expect(html).toContain('name="night" min="1" max="30" inputmode="numeric" value="1"');
    await req(e, "/go", { mid: id, k, night: "1", sm: "juz", sj: "1", amt: "p20" });
    html = await (await req(e, `/m/${id}/edit/${k}`)).text();
    expect(html).toContain("Filled in to start at Al-Baqarah 142, right after Night 1.");
    expect(html).not.toContain("Fix Night");
    expect(html).toContain(`href="/m/${id}/edit/${k}/night/1"`);
    expect(html).toContain('inputmode="numeric" value="2"');
    expect(html).toContain('value="ayah" checked');
    expect(html).toMatch(/<option value="2" selected>2\. Al-Baqarah/);
    expect(html).toContain("<option selected>142</option>");
    db.sql.prepare("UPDATE nights SET to_ref = '114:6'").run();
    html = await (await req(e, `/m/${id}/edit/${k}`)).text();
    expect(html).not.toContain("Filled in to start");
  });
  it("errors keep mid/k in the form, never fall back to /n, and a bad key is refused", async () => {
    const db = sqliteDb(), e = mkEnv(db);
    const { id, k } = await create(e);
    const bad = await req(e, "/go", { mid: id, k, night: "1", fs: "1", fa: "9", ts: "", ta: "" });
    expect(bad.status).toBe(400);
    expect(bad.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await bad.text()).toContain(`name="k" value="${k}"`);
    expect((await req(e, "/go", { mid: id, k: "A".repeat(24), fs: "1", fa: "1", ts: "", ta: "" })).status).toBe(403);
    expect((await req(e, "/go", { mid: id, fs: "1", fa: "1", ts: "", ta: "" })).status).toBe(403);
    // write failure: read works, insert throws
    const flaky = { prepare: (sql: string) => (sql.startsWith("INSERT INTO nights") ? { bind: () => ({ first: async () => { throw new Error("D1_ERROR: quota"); } }) } : db.prepare(sql)) };
    const w = await req(mkEnv(flaky), "/go", { mid: id, k, night: "1", fs: "1", fa: "1", ts: "1", ta: "7" });
    expect(w.status).toBe(503);
    expect(await w.text()).toContain(`name="mid" value="${id}"`);
  });
  it("the public masjid page with no nights, and unknown masjids", async () => {
    const e = mkEnv(sqliteDb());
    const { id } = await create(e, { name: "Quiet" });
    const h = await (await req(e, `/m/${id}`)).text();
    expect(h).toContain("No nights posted yet");
    expect(h).not.toContain('id="donate"');
    expect((await req(e, "/m/zzzzzz")).status).toBe(404);
    expect((await req(e, "/m/bad!")).status).toBe(404);
    expect((await req(e, "/m")).status).toBe(200);
  });
});

describe("previews and noindex", () => {
  it("every page carries noindex in the header and the meta", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(u)));
    const db = sqliteDb(), e = mkEnv(db);
    const { edit } = await create(e);
    const r = await req(e, "/go", { fs: "1", fa: "1", ts: "1", ta: "7" });
    const t = new URL(r.headers.get("location")!).pathname;
    const down = mkEnv({ prepare: () => ({ bind: () => ({ first: async () => { throw new Error("D1_ERROR: down"); } }) }) });
    const cases: [Env, string, Record<string, string>?][] = [
      [e, "/"], [e, "/m"], [e, "/m", { name: "" }], [e, "/n?from=1:1&to=1:7"], [e, "/n?from=1:999"], [e, t], [down, "/t/abcdef"],
      [e, "/go", { fs: "1", fa: "999", ts: "", ta: "" }], [e, "/nope"], [e, edit],
    ];
    for (const [env, path, body] of cases) {
      const res = await req(env, path, body);
      expect(res.headers.get("x-robots-tag"), path).toBe("noindex");
      expect(await res.text(), path).toContain('<meta name="robots" content="noindex">');
    }
  });
  it("home and /m have preview tags, icons and theme colours", async () => {
    const e = mkEnv(sqliteDb());
    for (const path of ["/", "/m"]) {
      const h = await (await req(e, path)).text();
      expect(h).toMatch(/<meta name="description" content="[^"]+">/);
      expect(h).toContain(`<meta property="og:url" content="https://x.test${path}">`);
      expect(h).toContain('<meta property="og:image" content="https://x.test/og.jpg">');
      expect(h).toContain('<meta name="twitter:card" content="summary_large_image">');
      expect(h).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
      expect(h).toContain('<meta name="theme-color" content="#141414" media="(prefers-color-scheme: dark)">');
    }
  });
});

describe("numbered nights: fix, replace, remove", () => {
  const post = (e: Env, id: string, k: string, night: string, fa: string, ta: string, extra: Record<string, string> = {}) =>
    req(e, "/go", { mid: id, k, night, sm: "ayah", amt: "end", fs: "2", fa, ts: "2", ta, ...extra });
  const loc = nightOf;
  const count = (db: ReturnType<typeof sqliteDb>, id: string) => (db.sql.prepare("SELECT COUNT(*) AS c FROM nights WHERE masjid_id = ?").get(id) as { c: number }).c;
  const setup = async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(String(u))));
    const db = sqliteDb(), e = mkEnv(db);
    return { db, e, ...(await create(e)) };
  };

  it("a kept note pre-fills the next night until it's unticked", async () => {
    const { db, e, id, k, edit } = await setup();
    await post(e, id, k, "1", "1", "20", { note: "Park behind the school.", keepf: "0", keep: "1" });
    const dn = () => (db.sql.prepare("SELECT default_note AS d FROM masjids WHERE id = ?").get(id) as { d: string }).d;
    expect(dn()).toBe("Park behind the school.");
    let h = await (await req(e, edit)).text();
    expect(h).toContain(">Park behind the school.</textarea>");
    expect(h).toMatch(/name="keep" value="1" checked>Use this note for future nights/);
    await post(e, id, k, "2", "21", "25", { note: "Park behind the gym.", keepf: "1", keep: "1" }); // edited, box left ticked
    expect(dn()).toBe("Park behind the gym.");
    await post(e, id, k, "2", "21", "30", { note: "Guest speaker tonight.", keepf: "0", replace: "2" }); // own note, box left unticked
    await post(e, id, k, "2", "21", "40", { note: "Guest speaker tonight.", keepf: "0", replace: "2" }); // Change it
    expect(dn()).toBe("Park behind the gym.");
    await post(e, id, k, "3", "41", "50", { note: "Park behind the gym.", keepf: "1" }); // unticked
    expect(dn()).toBe("");
    h = await (await req(e, edit)).text();
    expect(h).not.toContain(">Park behind the school.</textarea>");
    expect(h).toContain("Notes for attendees");
  });

  it("a ticked keep box survives an error re-render and still saves the default", async () => {
    const { db, e, id, k } = await setup();
    const bad = await (await post(e, id, k, "", "1", "20", { note: "Iftar after Isha.", keepf: "0", keep: "1" })).text();
    expect(bad).toContain('name="keepf" value="0"');
    await post(e, id, k, "1", "1", "20", { note: "Iftar after Isha.", keepf: "0", keep: "1" });
    expect((db.sql.prepare("SELECT default_note AS d FROM masjids WHERE id = ?").get(id) as { d: string }).d).toBe("Iftar after Isha.");
  });

  it("Change updates the night in place: same link, new range, one row", async () => {
    const { db, e, id, k, edit } = await setup();
    const first = await post(e, id, k, "1", "1", "20");
    const bad = await req(e, `/m/${id}/edit/${"A".repeat(24)}/night/1`);
    expect(bad.status).toBe(404);
    expect(bad.headers.get("cache-control")).toContain("no-store");
    const old = await req(e, `${edit}?night=1`);
    expect(old.status).toBe(301);
    expect(old.headers.get("location")).toContain(`${edit}/night/1`);
    const h = await (await req(e, `${edit}/night/1`)).text();
    expect(h).toContain("Change Night 1");
    expect(h).toContain('<input type="hidden" name="replace" value="1">');
    expect(h).toContain('name="night" min="1" max="30" inputmode="numeric" value="1"');
    expect(h).toContain("Save changes");
    expect(h).toContain('<option selected>20</option>');
    const fixed = await post(e, id, k, "1", "1", "30", { replace: "1" });
    expect(fixed.status).toBe(303);
    expect(loc(fixed)).toBe(loc(first));
    expect(count(db, id)).toBe(1);
    expect(await (await req(e, loc(first))).text()).toContain("Al-Baqarah 1–30");
  });

  it("posting an existing number warns first; the second post replaces; changing the number posts a new night", async () => {
    const { db, e, id, k } = await setup();
    const first = await post(e, id, k, "4", "1", "20");
    const warn = await post(e, id, k, "4", "21", "40");
    expect(warn.status).toBe(409);
    const w = await warn.text();
    expect(w).toContain("Night 4 is already posted (Al-Baqarah 1–20)");
    expect(w).toContain('<input type="hidden" name="confirm" value="4">');
    expect(w).toContain('name="night" min="1"'); // still editable
    expect(count(db, id)).toBe(1);
    const five = await post(e, id, k, "5", "21", "40", { confirm: "4" });
    expect(five.status).toBe(303);
    expect(loc(five)).not.toBe(loc(first));
    expect(count(db, id)).toBe(2);
    expect(await (await req(e, loc(first))).text()).toContain("Al-Baqarah 1–20");
    const again = await post(e, id, k, "4", "41", "60", { confirm: "4" });
    expect(loc(again)).toBe(loc(first));
    expect(await (await req(e, loc(first))).text()).toContain("Al-Baqarah 41–60");
  });

  it("a double tap lands on the same night; Change can renumber a night and keep its link", async () => {
    const { db, e, id, k } = await setup();
    const a = await post(e, id, k, "1", "1", "20", { note: "Hi" });
    const b = await post(e, id, k, "1", "1", "20", { note: "Hi" });
    expect(b.status).toBe(303);
    expect(loc(b)).toBe(loc(a));
    const re = await post(e, id, k, "3", "1", "25", { replace: "1", note: "Hi" });
    expect(re.status).toBe(303);
    expect(loc(re)).toBe(loc(a));
    expect(re.headers.get("location")).toContain("&updated=1");
    expect(count(db, id)).toBe(1);
    const edit = `/m/${id}/edit/${k}`;
    expect((await req(e, `${edit}/night/3`)).status).toBe(200);
    expect((await req(e, `${edit}/night/1`)).status).toBe(404);
    expect(await (await req(e, loc(a))).text()).toContain("Night 3");
    // the same Save tapped again after the renumber lands on the same night
    const again = await post(e, id, k, "3", "1", "25", { replace: "1", note: "Hi" });
    expect(again.status).toBe(303);
    expect(loc(again)).toBe(loc(a));
  });

  it("renumbering onto a taken night is refused with a way out, and changes nothing", async () => {
    const { db, e, id, k } = await setup();
    await post(e, id, k, "1", "1", "20");
    await post(e, id, k, "2", "21", "40");
    const re = await post(e, id, k, "2", "1", "30", { replace: "1" });
    expect(re.status).toBe(409);
    const h = await re.text();
    expect(h).toContain("Night 2 is already posted (Al-Baqarah 21–40). To swap them, first move one to a free number, like Night 3.");
    expect(h).not.toContain('name="confirm"');
    expect(h).toContain('<option selected>30</option>'); // what was typed is kept
    const rows = db.sql.prepare("SELECT night, to_ref FROM nights WHERE masjid_id = ? ORDER BY night").all(id);
    expect(rows).toEqual([{ night: 1, to_ref: "2:20" }, { night: 2, to_ref: "2:40" }]);
    // the same range as the taken night is still refused, not taken for a double tap
    expect((await post(e, id, k, "2", "21", "40", { replace: "1" })).status).toBe(409);
    // a night removed in another tab
    expect((await post(e, id, k, "5", "1", "20", { replace: "4" })).status).toBe(404);
    expect(count(db, id)).toBe(2);
  });

  it("a renumber that loses a race to another post is refused as taken, not a server error", async () => {
    const { db, e, id, k } = await setup();
    await post(e, id, k, "1", "1", "20");
    const prep = e.DB.prepare.bind(e.DB);
    const racy = { ...e, DB: { ...e.DB, prepare: (q: string) => q.startsWith("UPDATE nights SET night") ? { bind: () => ({ first: async () => { db.sql.prepare("INSERT INTO nights (id, from_ref, to_ref, masjid, note, created_at, masjid_id, night) VALUES ('zzzzzz', '2:50', '2:60', '', '', 0, ?, 5)").run(id); throw new Error("D1_ERROR: UNIQUE constraint failed: nights.masjid_id, nights.night"); } }) } : prep(q) } } as typeof e;
    const r = await post(racy, id, k, "5", "1", "20", { replace: "1" });
    expect(r.status).toBe(409);
    expect(await r.text()).toContain("Night 5 is already posted (Al-Baqarah 50–60).");
    expect(count(db, id)).toBe(2);
  });

  it("all 30 nights posted: the taken message offers a way that works", async () => {
    const { e, id, k } = await setup();
    for (let n = 1; n <= 30; n++) await post(e, id, k, String(n), String(n), String(n));
    const r = await post(e, id, k, "2", "1", "1", { replace: "1" });
    expect(r.status).toBe(409);
    expect(await r.text()).toContain("To swap them, remove one and post it again with the other number.");
  });

  it("renumbering honours the standing-note box", async () => {
    const { db, e, id, k } = await setup();
    await post(e, id, k, "1", "1", "20", { note: "Parking at the back" });
    await post(e, id, k, "4", "1", "20", { replace: "1", note: "Parking at the back", keep: "1" });
    expect((db.sql.prepare("SELECT default_note FROM masjids WHERE id = ?").get(id) as { default_note: string }).default_note).toBe("Parking at the back");
  });

  it("a cleared number in Change mode is refilled with the night being changed", async () => {
    const { e, id, k } = await setup();
    await post(e, id, k, "1", "1", "20");
    await post(e, id, k, "2", "21", "40");
    const r = await post(e, id, k, "", "1", "20", { replace: "1" });
    expect(r.status).toBe(400);
    expect(await r.text()).toContain('inputmode="numeric" value="1"');
  });

  it("night is required (filled in for you) and 1 to 30; errors in Change mode stay in Change mode", async () => {
    const { e, id, k } = await setup();
    await post(e, id, k, "1", "1", "20");
    await post(e, id, k, "2", "21", "40");
    const miss = await req(e, "/go", { mid: id, k, sm: "ayah", amt: "end", fs: "2", fa: "41", ts: "2", ta: "60" });
    expect(miss.status).toBe(400);
    expect(await miss.text()).toContain('inputmode="numeric" value="3"');
    for (const bad of ["0", "31", "abc", "2.5"]) expect((await post(e, id, k, bad, "41", "60")).status, bad).toBe(400);
    const badAyah = await post(e, id, k, "1", "1", "999", { replace: "1" });
    expect(badAyah.status).toBe(400);
    const h = await badAyah.text();
    expect(h).toContain('name="replace" value="1"');
    expect(h).toContain("Save changes");
    expect(h).toContain(`<a class="btn btn-2" href="/m/${id}/edit/${k}#nights">Cancel</a>`);
    // key is checked before the night
    expect((await req(e, "/go", { mid: id, k: "A".repeat(24), fs: "1", fa: "1" })).status).toBe(403);
  });

  it("masjids don't share numbers", async () => {
    const { db, e, id, k } = await setup();
    const b = await create(e, { name: "Other" });
    await post(e, id, k, "1", "1", "20");
    await post(e, b.id, b.k, "1", "21", "40");
    expect(count(db, id)).toBe(1);
    expect(count(db, b.id)).toBe(1);
    expect((await post(e, b.id, b.k, "1", "41", "60")).status).toBe(409);
  });

  it("remove deletes only your own night, says so, and the link stops working", async () => {
    const { db, e, id, k, edit } = await setup();
    const b = await create(e, { name: "Other" });
    const n1 = loc(await post(e, id, k, "1", "1", "20"));
    const nid = n1.split("/")[2];
    const list = await (await req(e, edit)).text();
    expect(list).toContain("Your nights");
    expect(list).toContain(`name="nid" value="${nid}"`);
    expect(list).toContain('<button type="submit" class="btn-2 btn-danger btn-sm" aria-label="Remove Night 1">Remove</button>');
    expect(list).toContain('data-label="Night 1"');
    expect(list).toContain('<dialog id="rmdlg"');
    expect(list).not.toContain("<summary>Remove");
    expect((await req(e, `/m/${b.id}/edit/${b.k}/remove`, { nid })).status).toBe(303);
    expect(count(db, id)).toBe(1); // another masjid's key can't remove it
    expect((await req(e, `/m/${id}/edit/${"A".repeat(24)}/remove`, { nid })).status).toBe(404);
    expect((await req(e, `${edit}/remove`)).status).toBe(404); // GET
    const r1 = await req(e, `${edit}/remove`, { nid });
    expect(r1.headers.get("location")).toContain("?removed=1#nights");
    expect(await (await req(e, new URL(r1.headers.get("location")!).pathname + "?removed=1")).text()).toContain("Removed Night 1.");
    expect((await req(e, n1)).status).toBe(404);
    const r2 = await req(e, `${edit}/remove`, { nid });
    expect(r2.headers.get("location")).toContain("?removed=#nights");
    expect(await (await req(e, `${edit}?removed=`)).text()).toContain("That night was already removed.");
  });

  it("nights without a number (posted before numbering) are listed last and removable", async () => {
    const { db, e, id, k, edit } = await setup();
    await post(e, id, k, "1", "1", "20");
    db.sql.prepare("INSERT INTO nights (id, from_ref, to_ref, created_at, masjid_id) VALUES ('nunum2', '3:1', '3:5', 1, ?)").run(id);
    const pub = await (await req(e, `/m/${id}`)).text();
    expect(pub.indexOf("Night 1 · ")).toBeLessThan(pub.indexOf("Ali &#39;Imran 1–5"));
    const r = await req(e, `${edit}/remove`, { nid: "nunum2" });
    expect(r.headers.get("location")).toContain("?removed=x");
    expect(await (await req(e, `${edit}?removed=x`)).text()).toContain("Removed that night.");
  });

  it("Change prefill: single ayah and across surahs; a stale or bad ?night shows the normal form", async () => {
    const { e, id, k, edit } = await setup();
    await req(e, "/go", { mid: id, k, night: "1", sm: "ayah", amt: "end", fs: "2", fa: "255", ts: "", ta: "" });
    await req(e, "/go", { mid: id, k, night: "2", sm: "ayah", amt: "end", fs: "2", fa: "256", ts: "3", ta: "10" });
    const one = await (await req(e, `${edit}/night/1`)).text();
    expect(one).toContain('<option value="">One ayah only</option>'); // end left blank = just this ayah
    expect(one).not.toMatch(/name="ta" aria-label="Last ayah"><option value="">One ayah only<\/option>[^<]*(<option>[^<]*<\/option>)*<option selected>/);
    const resubmit = await req(e, "/go", { mid: id, k, night: "1", replace: "1", sm: "ayah", amt: "end", fs: "2", fa: "255", ts: "2", ta: "" });
    expect(resubmit.status).toBe(303);
    const two = await (await req(e, `${edit}/night/2`)).text();
    expect(two).toMatch(/<option value="3" selected>3\. Ali/);
    for (const q of ["9", "abc", "0"]) {
      const h = await (await req(e, `${edit}/night/${q}`)).text();
      expect(h, q).toContain("That night isn&#39;t posted");
    }
  });

  it("retries a taken id on the masjid path", async () => {
    const { db, e, id, k } = await setup();
    let taken = 1;
    const shim = { prepare: (sql: string) => {
      const st = db.prepare(sql);
      if (!sql.startsWith("INSERT INTO nights")) return st;
      return { bind: (...a: unknown[]) => ({ first: async () => { if (taken-- > 0) throw new Error("D1_ERROR: UNIQUE constraint failed: nights.id"); return st.bind(...a).first(); } }) };
    } };
    const r = await post(mkEnv(shim), id, k, "1", "1", "20");
    expect(r.status).toBe(303);
    expect(count(db, id)).toBe(1);
  });

  it("a plain night has no number and keeps the long cache", async () => {
    const { e } = await setup();
    const r = await req(e, "/go", { fs: "1", fa: "1", ts: "1", ta: "7" });
    const n = await req(e, loc(r));
    expect(n.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(await n.text()).not.toContain("· Night");
  });
});

describe("migration 0005: questions move into notes", () => {
  it("appends questions under a heading, and leaves nights without questions alone", () => {
    const db = sqliteDb(4);
    db.sql.exec("INSERT INTO nights (id, from_ref, to_ref, masjid, note, questions, created_at) VALUES ('aaaaaa','1:1','1:7','','Park out back.','Why?\nHow?',1),('bbbbbb','1:1','1:7','','','Q1',1),('cccccc','1:1','1:7','','Just a note','',1)");
    db.sql.exec(readFileSync("migrations/0005_drop_questions.sql", "utf8"));
    const get = (id: string) => db.sql.prepare("SELECT note, questions FROM nights WHERE id = ?").get(id);
    expect(get("aaaaaa")).toEqual({ note: "Park out back.\n\nQuestions to reflect on:\nWhy?\nHow?", questions: "" });
    expect(get("bbbbbb")).toEqual({ note: "Questions to reflect on:\nQ1", questions: "" });
    expect(get("cccccc")).toEqual({ note: "Just a note", questions: "" });
  });
});

describe("migration 0003 backfill", () => {
  it("numbers existing masjid nights by created order, rowid breaking ties, and leaves others alone", () => {
    const db = sqliteDb(2);
    const ins = db.sql.prepare("INSERT INTO nights (id, from_ref, to_ref, created_at, masjid_id) VALUES (?, '1:1', '1:7', ?, ?)");
    ins.run("aaaaaa", 5, "mmmmmm"); ins.run("bbbbbb", 5, "mmmmmm"); ins.run("cccccc", 3, "mmmmmm"); ins.run("dddddd", 1, "nnnnnn"); ins.run("eeeeee", 1, null);
    db.sql.exec(readFileSync("migrations/0003_night_numbers.sql", "utf8"));
    expect(db.sql.prepare("SELECT id, night FROM nights ORDER BY id").all()).toEqual([
      { id: "aaaaaa", night: 2 }, { id: "bbbbbb", night: 3 }, { id: "cccccc", night: 1 }, { id: "dddddd", night: 1 }, { id: "eeeeee", night: null },
    ]);
  });
});

describe("after posting: back to the private page, posted dialog, share card", () => {
  it("a masjid post returns to the private page with a Night N is posted dialog; Preview and Share", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(String(u))));
    const e = mkEnv(sqliteDb());
    const { id, k, edit } = await create(e);
    const r = await req(e, "/go", { mid: id, k, night: "3", sm: "ayah", amt: "end", fs: "2", fa: "1", ts: "2", ta: "20" });
    expect(r.status).toBe(303);
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    const u = new URL(r.headers.get("location")!);
    expect(u.pathname).toBe(edit);
    const nid = u.searchParams.get("posted")!;
    const h = await (await req(e, u.pathname + u.search)).text();
    expect(h).toContain('<h3 id="pdt">Night 3 is posted</h3>');
    expect(h).toContain(`<a class="btn btn-2" href="/t/${nid}" target="_blank" rel="noopener">Preview</a>`);
    expect(h).toMatch(new RegExp(`<button type="button" class="" data-share data-id="${nid}" data-n="3" data-text="Masjid Al-Noor · Night 3: Al-Baqarah 1–20\\.`));
    expect(h).toContain('aria-label="Share Night 3"');
    expect(h).toContain(`aria-label="View Night 3"`);
    // a fix says updated; without ?posted there's no dialog
    const fix = await req(e, "/go", { mid: id, k, night: "3", replace: "3", sm: "ayah", amt: "end", fs: "2", fa: "1", ts: "2", ta: "25" });
    const fu = new URL(fix.headers.get("location")!);
    expect(fu.searchParams.get("posted")).toBe(nid);
    expect(await (await req(e, fu.pathname + fu.search)).text()).toContain("Night 3 is updated");
    expect(await (await req(e, edit)).text()).not.toContain('id="postdlg"');
    // a 409 warning, then a new number: that's a new night, so "posted"
    await req(e, "/go", { mid: id, k, night: "3", sm: "ayah", amt: "end", fs: "2", fa: "1", ts: "2", ta: "30" });
    const four = await req(e, "/go", { mid: id, k, night: "4", confirm: "3", sm: "ayah", amt: "end", fs: "2", fa: "1", ts: "2", ta: "30" });
    const ku = new URL(four.headers.get("location")!);
    expect(ku.searchParams.has("updated")).toBe(false);
    expect(await (await req(e, ku.pathname + ku.search)).text()).toContain("Night 4 is posted");
    expect(await (await req(e, `${edit}?posted=zzzzzz`)).text()).not.toContain('id="postdlg"');
  });

  it("the share card is an SVG with the masjid, night, range and a QR for the night's link", async () => {
    const db = sqliteDb(), e = mkEnv(db);
    const { id, k } = await create(e);
    const nid = new URL((await req(e, "/go", { mid: id, k, night: "2", sm: "ayah", amt: "end", fs: "2", fa: "142", ts: "2", ta: "252" })).headers.get("location")!).searchParams.get("posted");
    const c = await req(e, `/t/${nid}/card.svg`);
    expect(c.status).toBe(200);
    expect(c.headers.get("content-type")).toBe("image/svg+xml");
    const svg = await c.text();
    expect(svg).toContain(">Masjid Al-Noor</text>");
    expect(svg).toContain(">Night 2 · Al-Baqarah 142–252</text>");
    expect(svg).toContain('<svg x="330" y="500" width="420" height="420" viewBox=');
    expect((await req(e, "/t/zzzzzz/card.svg")).status).toBe(404);
    const down = mkEnv({ prepare: () => ({ bind: () => ({ first: async () => { throw new Error("D1_ERROR: down"); } }) }) });
    expect((await req(down, `/t/${nid}/card.svg`)).status).toBe(503);
    db.sql.prepare("UPDATE masjids SET name = ? WHERE id = ?").run('A <b>&"', id);
    expect(await (await req(e, `/t/${nid}/card.svg`)).text()).toContain(">A &lt;b&gt;&amp;&quot;</text>");
  });

  it("a plain night still goes straight to its page", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ok(String(u))));
    const e = mkEnv(sqliteDb());
    const r = await req(e, "/go", { fs: "1", fa: "1", ts: "1", ta: "7" });
    expect(new URL(r.headers.get("location")!).pathname).toMatch(/^\/t\/[a-z0-9]{6}$/);
  });
});

describe("M13: field errors, Intro overview, QR caption, private page order", () => {
  const ids = (h: string) => new Set([...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  it("maps one message per field, per form", () => {
    const n = (m: string) => errFor(NIGHT_ERRS, m)?.id, mj = (m: string) => errFor(MASJID_ERRS, m)?.id;
    expect(mj("Masjid name is over 60 characters.")).toBe("name");
    expect(n("Masjid name is over 60 characters.")).toBe("m");
    expect(mj("Enter the masjid's name.")).toBe("name");
    expect(mj("The donation link must start with https://")).toBe("donate");
    expect(mj("The goal must be a whole number from 1 to 10,000,000.")).toBe("goal");
    expect(mj("Amount raised must be a whole number from 0 to 10,000,000.")).toBe("raised");
    expect(mj("Pick a currency from the list.")).toBe("currency");
    expect(n("Choose which night this is.")).toBe("night");
    expect(n("Night must be a number from 1 to 30.")).toBe("night");
    expect(n("Night 2 is already posted (Al-Baqarah 21–40). To swap them, first move one to a free number, like Night 3.")).toBe("night");
    expect(n("Choose a juz from 1 to 30.")).toBe("sj");
    expect(n("Enter a page from 1 to 604.")).toBe("sp");
    expect(n("Start ayah is not valid.")).toBe("fs");
    expect(n("Choose how much will be recited.")).toBe("amt");
    expect(n("End must come after start.")).toBe("ts");
    expect(n("The note is over 280 characters.")).toBe("note");
    expect(n("Couldn't save tonight's page. Please try again.")).toBeUndefined();
  });
  it("shows the error by its field and links to it", async () => {
    const e = mkEnv(sqliteDb());
    const h = await (await req(e, "/m", { ...profile, goal: "abc" })).text();
    expect(h).toContain('<a href="#f-goal">');
    expect(h).toContain('id="e-goal"><span class="vh">Error: </span>The goal');
    expect(h).toContain('id="f-goal" aria-invalid="true" aria-describedby="e-goal"');
    expect(ids(h).has("f-goal")).toBe(true);
    const p = await (await req(e, "/go", { sm: "page", sp: "999", amt: "p20" })).text();
    expect(p).toContain('<a href="#f-sp">');
    expect(p).toContain('id="f-sp" aria-invalid="true"');
  });
  it("lists every masjid form error at once, each by its field", async () => {
    const h = await (await req(mkEnv(sqliteDb()), "/m", { ...profile, name: "", donate: "http://x.org", goal: "abc" })).text();
    for (const f of ["name", "donate", "goal"]) {
      expect(h).toContain(`<a href="#f-${f}">`);
      expect(h).toContain(`id="f-${f}" aria-invalid="true"`);
    }
    expect(h.indexOf("#f-name")).toBeLessThan(h.indexOf("#f-donate"));
  });
  it("the replace prompt is a notice with a Replace button, not an error", async () => {
    const e = mkEnv(sqliteDb());
    const { id, k } = await create(e);
    const body = (fa: string) => ({ mid: id, k, night: "4", sm: "ayah", fs: "2", fa, amt: "end", ts: "2", ta: String(+fa + 9), note: "" });
    await req(e, "/go", body("1"));
    const w = await (await req(e, "/go", body("21"))).text();
    expect(w).toContain('<p class="notice" role="alert">Night 4 is already posted');
    expect(w).toContain('class="btn-2 btn-danger">Replace Night 4</button>');
    expect(w).toContain(`<a class="btn btn-2" href="/m/${id}/edit/${k}#nights">Cancel</a>`);
    expect(w).not.toContain('aria-invalid="true"');
  });
  it("the Intro lists every ruku' of the night with all its themes, each linking to its section in Tafsir", () => {
    const r = makeRange(parseRef("2:142")!, parseRef("2:252")!) as Range;
    const h = nightPage(r);
    const intro = h.slice(h.indexOf('id="intro"'), h.indexOf('id="tafsir"'));
    const links = [...intro.matchAll(/<li><a href="#(s\d+)">/g)].map((m) => m[1]);
    expect(links.length).toBe(17);
    for (const t of links) expect(ids(h).has(t)).toBe(true);
    expect(+links.at(-1)!.slice(1)).toBeGreaterThan(idx(parseRef("2:142")!) + 0.75 * (r.count - 1));
    expect(intro).toContain("<h2>What's recited</h2>");
  });
  it("captions the masjid QR on the public and private pages", async () => {
    const e = mkEnv(sqliteDb());
    const { id, edit } = await create(e);
    const pub = await (await req(e, `/m/${id}`)).text();
    expect(pub).toContain("Send this page to family and friends");
    expect(pub).toContain('aria-label="QR code for Masjid Al-Noor&#39;s page"');
    expect(await (await req(e, edit)).text()).toContain("Scanning it opens your public masjid page");
  });
  it("the private page leads with the post form; the private link box moves below the nights except on first arrival", async () => {
    const e = mkEnv(sqliteDb());
    const { id, k, edit } = await create(e);
    await req(e, "/go", { mid: id, k, night: "1", sm: "juz", sj: "1", amt: "p20", note: "" });
    const h = await (await req(e, edit)).text();
    expect(h.indexOf('id="post"')).toBeLessThan(h.indexOf('id="nights"'));
    expect(h.indexOf('class="priv"')).toBeGreaterThan(h.indexOf('id="nights"'));
    const n = await (await req(e, `${edit}?new=1`)).text();
    expect(n.indexOf('class="priv"')).toBeLessThan(n.indexOf('id="post"'));
    const rm = await (await req(e, `${edit}?removed=1`)).text();
    expect(rm.indexOf("Removed Night 1.")).toBeGreaterThan(rm.indexOf('id="nights"'));
  });
});
