import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { validate, type Env } from "../src/index";
import { _resetToken, plainTranslation } from "../src/qf";

const env: Env = {
  PUBLIC_ORIGIN: "https://x.test", QF_CLIENT_ID: "id", QF_CLIENT_SECRET: "s",
  QF_AUTH_BASE: "https://auth.test", QF_API_BASE: "https://api.test", QF_TRANSLATION_ID: "20",
};
const verse = (k: string) => ({
  verse: { verse_key: k, text_qpc_hafs: `نص ${k}`, translations: [{ text: `Text of ${k}<sup foot_note=123>1</sup> end.` }] },
});

function mockFetch(handler: (url: string) => Response) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => (calls.push(u), handler(u))));
  return calls;
}
const ok = (url: string) =>
  url.includes("/oauth2/token")
    ? Response.json({ access_token: "tok", expires_in: 3600 })
    : Response.json(verse(decodeURIComponent(url.split("/by_key/")[1].split("?")[0])));
const get = (q: string) => worker.fetch(new Request(`https://x.test/n?${q}`), env);

afterEach(() => { vi.unstubAllGlobals(); _resetToken(); });

describe("translation text", () => {
  it("drops the footnote element, not just its tags", () =>
    expect(plainTranslation("Allah<sup foot_note=1>1</sup> is <i>One</i>.")).toBe("Allah is One."));
});

describe("night page", () => {
  it("shows both ayahs with 1 token call and 2 verse calls", async () => {
    const calls = mockFetch(ok);
    const res = await get("from=2:253&to=3:92");
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age");
    expect(html).toContain("نص 2:253");
    expect(html).toContain("Text of 3:92 end.");
    expect(html).not.toContain("<sup");
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(1);
    expect(calls.filter((c) => c.includes("by_key"))).toHaveLength(2);
  });
  it("a single-ayah night makes one verse call and shows it once", async () => {
    const calls = mockFetch(ok);
    const html = await (await get("from=40:61")).text();
    expect(calls.filter((c) => c.includes("by_key"))).toHaveLength(1);
    expect(html.match(/نص 40:61/g)).toHaveLength(1);
    expect(html).toContain("<title>Tonight: Ghafir 61</title>");
  });
  it("refetches the token once on 401", async () => {
    let first = true;
    const calls = mockFetch((u) => (u.includes("by_key") && first ? ((first = false), new Response("", { status: 401 })) : ok(u)));
    const res = await get("from=1:1");
    expect(await res.text()).toContain("نص 1:1");
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(2);
  });
  it("parallel 401s on a two-ayah night share one token refresh", async () => {
    let rejected = 0;
    const calls = mockFetch((u) => (u.includes("by_key") && rejected < 2 ? (rejected++, new Response("", { status: 401 })) : ok(u)));
    const html = await (await get("from=2:253&to=3:92")).text();
    expect(html).toContain("نص 3:92");
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(2);
  });
  it("a hanging token call times out to the notice", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) =>
      new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(init.signal!.reason)))));
    const html = await (await get("from=1:1")).text();
    expect(html).toContain("couldn't be loaded");
  }, 10000);
  it("QF down: page still renders, with a notice and no long cache", async () => {
    mockFetch((u) => (u.includes("token") ? ok(u) : new Response("", { status: 503 })));
    const res = await get("from=2:253&to=3:92");
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(html).toContain("couldn't be loaded");
    expect(html).toContain("ruku' 34");
  });
  it("escapes masjid name and note everywhere", async () => {
    mockFetch(ok);
    const evil = `"><script>alert(1)</script>`;
    const html = await (await get(`from=1:1&m=${encodeURIComponent(evil)}&note=${encodeURIComponent(evil)}`)).text();
    expect(html).not.toContain("<script>");
    expect(html).toContain("From the imam");
  });
  it("bad input is a 400 and makes no QF calls", async () => {
    const calls = mockFetch(ok);
    expect((await get("from=2:253&to=3:999")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("validate limits", () => {
  const q = (o: Record<string, string>) => new URLSearchParams({ from: "1:1", ...o });
  it("allows 60-char name and 140-char Arabic note", () =>
    expect(typeof validate(q({ m: "م".repeat(60), note: "ن".repeat(140) }))).toBe("object"));
  it("rejects over-long name and note", () => {
    expect(validate(q({ m: "a".repeat(61) }))).toMatch(/Masjid/);
    expect(validate(q({ note: "a".repeat(141) }))).toMatch(/note/);
  });
});
