import { describe, expect, it } from "vitest";
import { AYAH_COUNTS, RUKU, THEMES, idx } from "../src/quran";
import { makeRange, parseRef } from "../src/range";
import { buildTimeline } from "../src/timeline";

const R = (a: string, b?: string) => {
  const r = makeRange(parseRef(a), b ? parseRef(b) : undefined);
  if (typeof r === "string") throw new Error(r);
  return r;
};
const key = (x: { s: number; a: number }) => `${x.s}:${x.a}`;

describe("data", () => {
  it("has 6236 ayahs, 558 ruku', 1049 themes", () => {
    expect(AYAH_COUNTS.reduce((a, b) => a + b)).toBe(6236);
    expect(RUKU.length).toBe(558);
    expect(THEMES.length).toBe(1049);
  });
  it("ruku' tile the Quran with no gaps", () => {
    RUKU.forEach((k, i) => expect(k.from).toBe(i ? RUKU[i - 1].to + 1 : 0));
    expect(RUKU.at(-1)!.to).toBe(6235);
  });
});

describe("range", () => {
  it("parses a cross-surah range", () => {
    const r = R("2:253", "3:92");
    expect(r.count).toBe(126);
  });
  it("single ayah when end missing", () => expect(R("40:61").count).toBe(1));
  it("end of the Quran", () => expect(R("113:1", "114:6").count).toBe(11));
  it.each(["0:1", "115:1", "1:8", "2:0", "2.253", "abc", ""])("rejects %s", (v) =>
    expect(parseRef(v)).toBeNull());
  it("rejects an invalid end instead of making a one-ayah night", () =>
    expect(makeRange(parseRef("2:253"), parseRef("3:999"))).toMatch(/End/));
  it("rejects end before start", () => expect(makeRange(parseRef("3:1"), parseRef("2:5"))).toMatch(/after/));
  it("rejects over the cap", () => expect(makeRange(parseRef("1:1"), parseRef("10:1"))).toMatch(/most/));
  it("allows juz 29-30", () => expect(typeof makeRange(parseRef("67:1"), parseRef("114:6"))).toBe("object"));
});

describe("timeline", () => {
  // every ayah in range appears exactly once across all items
  const coverage = (a: string, b: string) => {
    const r = R(a, b);
    const seen: number[] = [];
    for (const g of buildTimeline(r)) for (const it of g.items)
      for (let i = idx(it.span.from); i <= idx(it.span.to); i++) seen.push(i);
    const want = Array.from({ length: r.count }, (_, i) => idx(r.from) + i);
    expect(seen).toEqual(want);
  };
  it.each([["1:1", "2:141"], ["26:1", "26:33"], ["26:5", "26:12"], ["2:253", "3:92"], ["54:40", "55:78"], ["67:1", "114:6"], ["2:100", "2:110"]])(
    "covers %s-%s exactly once", coverage);

  it("gap 2:134 shows as an untitled item", () => {
    const items = buildTimeline(R("2:130", "2:140")).flatMap((g) => g.items);
    const gap = items.find((i) => !i.theme)!;
    expect(key(gap.span.from)).toBe("2:134");
    expect(key(gap.span.to)).toBe("2:134");
  });
  it("theme crossing a ruku' boundary (26:1-10) is listed once, under the first ruku'", () => {
    const g = buildTimeline(R("26:1", "26:33"));
    expect(g.map((x) => x.n)).toEqual([1, 2]);
    expect(g[0].items.at(-1)!.span.to).toEqual({ s: 26, a: 10 });
    expect(key(g[1].items[0].span.from)).toBe("26:11");
  });
  it.each([["54:45", "54:55"], ["55:56", "55:78"]])("gap %s-%s is untitled", (a, b) => {
    const items = buildTimeline(R("54:40", "55:78")).flatMap((g) => g.items);
    expect(items.some((i) => !i.theme && key(i.span.from) === a && key(i.span.to) === b)).toBe(true);
  });
  it("40:61 alone is a gap only", () => {
    const g = buildTimeline(R("40:61"));
    expect(g).toHaveLength(1);
    expect(g[0].items).toEqual([{ span: { from: { s: 40, a: 61 }, to: { s: 40, a: 61 } } }]);
  });
  it("clips themes that start before or end after the range", () => {
    const t = THEMES.find((t) => t.to - t.from >= 4)!;
    const items = buildTimeline({ ...R("1:1"), from: fromRef(t.from + 1), to: fromRef(t.to - 1), count: t.to - t.from - 1 })
      .flatMap((g) => g.items);
    expect(items).toHaveLength(1);
    expect(items[0].theme).toBe(t.text);
  });
  it("groups across a surah boundary", () => {
    const g = buildTimeline(R("2:280", "3:5"));
    expect(key(g[0].span.from)).toBe("2:280");
    expect(g.at(-1)!.span.to.s).toBe(3);
  });
});

import { fromIdx as fromRef } from "../src/quran";
