import { RUKU, THEMES, fromIdx, idx, type Ref, type Theme } from "./quran";
import type { Range } from "./range";

export type Span = { from: Ref; to: Ref };
export type Item = { span: Span; theme?: string }; // no theme = gap
export type Group = { span: Span; n: number; items: Item[] };

const span = (a: number, b: number): Span => ({ from: fromIdx(a), to: fromIdx(b) });

/** Ruku' groups clipped to the range, each with themes that start inside it (clipped) and gap items. */
export function buildTimeline(r: Range): Group[] {
  const lo = idx(r.from), hi = idx(r.to);
  const themes = THEMES.filter((t) => t.to >= lo && t.from <= hi);
  const groups: Group[] = [];
  for (const k of RUKU) {
    if (k.to < lo || k.from > hi) continue;
    const gLo = Math.max(k.from, lo), gHi = Math.min(k.to, hi);
    // a theme belongs to the group holding its (clipped) start
    const mine = themes.filter((t) => {
      const start = Math.max(t.from, lo);
      return start >= gLo && start <= gHi;
    });
    // ayahs at the top of this ruku' already covered by a theme listed in an earlier ruku'
    const carried = themes.filter((t) => Math.max(t.from, lo) < gLo && t.to >= gLo);
    const start = Math.max(gLo, ...carried.map((t) => Math.min(t.to, hi) + 1));
    groups.push({ span: span(gLo, gHi), n: k.n, items: withGaps(mine, start, gHi, lo, hi) });
  }
  return groups;
}

function withGaps(ts: Theme[], gLo: number, gHi: number, lo: number, hi: number): Item[] {
  const items: Item[] = [];
  let cur = gLo;
  for (const t of ts) {
    const f = Math.max(t.from, lo), e = Math.min(t.to, hi);
    if (f > cur) items.push({ span: span(cur, f - 1) });
    items.push({ span: span(f, e), theme: t.text });
    cur = Math.max(cur, e + 1);
  }
  if (cur <= gHi) items.push({ span: span(cur, gHi) });
  return items;
}
