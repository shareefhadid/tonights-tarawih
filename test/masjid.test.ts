import { afterEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import worker, { donateCard, validateMasjid, type Env } from "../src/index";
import { _resetToken } from "../src/qf";

/** Real SQL: in-memory SQLite with the repo's migrations, behind D1's prepare/bind/first/all/run. */
function sqliteDb() {
  const db = new Database(":memory:");
  for (const f of ["0001_nights.sql", "0002_masjid_nights_index.sql"]) db.exec(readFileSync(`migrations/${f}`, "utf8"));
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
    expect(h.indexOf('role="alert"')).toBeLessThan(h.indexOf("Post tonight"));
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
    expect(v({ donate: "javascript:alert(1)" })).toMatch(/https/);
    expect(v({ donate: "http://a.org" })).toMatch(/https/);
    expect(v({ donate: "not a url" })).toMatch(/valid/);
    expect((v({ donate: "https://A.org" }) as { donate_url: string }).donate_url).toBe("https://a.org/");
  });
  it("goal is 1+ or empty, raised 0+ or empty, currency from the list", () => {
    expect(v({ goal: "0" })).toMatch(/goal/i);
    expect(v({ goal: "-5" })).toMatch(/goal/i);
    expect(v({ raised: "1.5" })).toMatch(/raised/i);
    expect(v({ goal: "", raised: "" })).toMatchObject({ goal: null, raised: null, currency: "USD" });
    expect(v({ currency: "XXX" })).toMatch(/currency/);
    expect(validateMasjid(new URLSearchParams({ name: " " }))).toMatch(/name/);
  });
});

describe("donation card", () => {
  it("survives an empty currency and no goal, and shows where the link goes", () => {
    const h = donateCard({ id: "abcdef", name: "N", donate_url: "https://give.example.org/x", goal: null, raised: null, currency: "" });
    expect(h).toContain("Donate at give.example.org");
    expect(h).not.toContain("NaN");
    expect(h).not.toContain('class="bar"');
    const g = donateCard({ id: "abcdef", name: "N", donate_url: "", goal: 100, raised: 250, currency: "" });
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
    const r = await req(e, "/go", { mid: id, k, fs: "2", fa: "1", ts: "2", ta: "20", m: "ignored" });
    expect(r.status).toBe(303);
    const night = new URL(r.headers.get("location")!).pathname;
    const n = await req(e, night);
    expect(n.headers.get("cache-control")).toBe("public, max-age=300");
    const html = await n.text();
    expect(html).toContain('<p class="masjid">Masjid Al-Noor</p>');
    expect(html).toContain('<a href="#donate">Donate</a><a href="#share">Share</a></nav>');
    expect(html.match(/id="donate"/g)).toHaveLength(1);
    expect(html).toContain("CA$12,000");
    expect(html).toContain(`href="/m/${id}"`);
    expect(externals(html)).toEqual(["https://give.example.org/noor"]);
    expect(html).toContain('rel="noopener noreferrer"');
    // a rename shows the new name on old nights
    db.sql.prepare("UPDATE masjids SET name = 'Renamed' WHERE id = ?").run(id);
    expect(await (await req(e, night)).text()).toContain('<p class="masjid">Renamed</p>');
    await req(e, "/go", { mid: id, k, fs: "2", fa: "21", ts: "2", ta: "40" });
    const m = await (await req(e, `/m/${id}`)).text();
    expect(m).toContain("Latest night");
    expect(m.indexOf("Al-Baqarah 21")).toBeLessThan(m.indexOf("Al-Baqarah 1–20"));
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
    expect(html).not.toContain("Continues after");
    await req(e, "/go", { mid: id, k, sm: "juz", sj: "1", amt: "p20" });
    html = await (await req(e, `/m/${id}/edit/${k}`)).text();
    expect(html).toContain("Continues after your last night, which ended at Al-Baqarah 141.");
    expect(html).toContain('value="ayah" checked');
    expect(html).toMatch(/<option value="2" selected>2\. Al-Baqarah/);
    expect(html).toContain("<option selected>142</option>");
    db.sql.prepare("UPDATE nights SET to_ref = '114:6'").run();
    html = await (await req(e, `/m/${id}/edit/${k}`)).text();
    expect(html).not.toContain("Continues after");
  });
  it("errors keep mid/k in the form, never fall back to /n, and a bad key is refused", async () => {
    const db = sqliteDb(), e = mkEnv(db);
    const { id, k } = await create(e);
    const bad = await req(e, "/go", { mid: id, k, fs: "1", fa: "9", ts: "", ta: "" });
    expect(bad.status).toBe(400);
    expect(bad.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await bad.text()).toContain(`name="k" value="${k}"`);
    expect((await req(e, "/go", { mid: id, k: "A".repeat(24), fs: "1", fa: "1", ts: "", ta: "" })).status).toBe(403);
    expect((await req(e, "/go", { mid: id, fs: "1", fa: "1", ts: "", ta: "" })).status).toBe(403);
    // write failure: read works, insert throws
    const flaky = { prepare: (sql: string) => (sql.startsWith("INSERT INTO nights") ? { bind: () => ({ run: async () => { throw new Error("D1_ERROR: quota"); } }) } : db.prepare(sql)) };
    const w = await req(mkEnv(flaky), "/go", { mid: id, k, fs: "1", fa: "1", ts: "1", ta: "7" });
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
