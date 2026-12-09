import { describe, expect, it } from "vitest";
import { PAGES, JUZ, resolveForm, pageOf } from "../src/range";
import { idx } from "../src/quran";

const r = (o: Record<string, string>) => resolveForm(new URLSearchParams(o));

describe("page data", () => {
  it("has 604 increasing page starts from 1:1 to 112:1", () => {
    expect(PAGES.length).toBe(604);
    expect(PAGES[0]).toBe(0);
    expect(PAGES[603]).toBe(idx({ s: 112, a: 1 }));
    expect(PAGES.every((p, i) => i === 0 || p > PAGES[i - 1])).toBe(true);
    expect(pageOf(idx({ s: 2, a: 142 }))).toBe(22);
  });
});

describe("resolveForm", () => {
  it("whole juz from a juz start ends on the juz boundary", () => {
    expect(r({ sm: "juz", sj: "1", amt: "p20" })).toEqual({ from: "1:1", to: "2:141" });
    expect(r({ sm: "juz", sj: "3", amt: "p20" })).toEqual({ from: "2:253", to: "3:92" });
    expect(r({ sm: "juz", sj: "30", amt: "p20" })).toEqual({ from: "78:1", to: "114:6" });
    expect(r({ sm: "juz", sj: "29", amt: "p40" })).toEqual({ from: "67:1", to: "114:6" });
    expect(r({ sm: "juz", sj: "10", amt: "p20" })).toEqual({ from: "8:41", to: "9:92" });
  });
  it("pages count from the start's page and snap to a nearby juz start", () => {
    expect(r({ sm: "page", sp: "1", amt: "p5" })).toEqual({ from: "1:1", to: "2:29" });
    expect(r({ sm: "page", sp: "600", amt: "p20" })).toEqual({ from: "100:6", to: "114:6" });
    expect(r({ sm: "page", sp: "62", amt: "p20" })).toEqual({ from: expect.any(String), to: "4:23" });
  });
  it("a mid-hizb ayah start still gets about the amount asked", () => {
    const x = r({ sm: "ayah", fs: "2", fa: "201", amt: "p20" }) as { from: string; to: string };
    expect(x.from).toBe("2:201");
    const [s, a] = x.to.split(":").map(Number);
    expect(idx({ s, a })).toBeGreaterThan(idx({ s: 2, a: 252 }));
  });
  it("end mode keeps the old behaviour", () => {
    expect(r({ fs: "2", fa: "1", ts: "2", ta: "5" })).toEqual({ from: "2:1", to: "2:5" });
    expect(r({ sm: "ayah", fs: "2", fa: "1", amt: "end", ta: "" })).toEqual({ from: "2:1", to: null });
  });
  it("rejects bad input", () => {
    expect(r({ sm: "page", sp: "605", amt: "p5" })).toMatch(/page from 1 to 604/);
    expect(r({ sm: "page", sp: "0", amt: "p5" })).toMatch(/page/);
    expect(r({ sm: "juz", sj: "31", amt: "p5" })).toMatch(/juz/);
    expect(r({ sm: "juz", sj: "1", amt: "p7" })).toMatch(/how much/);
  });
  it("every juz start resolves", () => {
    JUZ.forEach((_, i) => expect(typeof r({ sm: "juz", sj: String(i + 1), amt: "p20" })).toBe("object"));
  });
});
