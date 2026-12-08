import { AYAH_COUNTS, idx, type Ref } from "./quran";

export const MAX_AYAHS = 1000;

export function parseRef(v: string | null | undefined): Ref | null {
  const m = /^\s*(\d{1,3})\s*:\s*(\d{1,3})\s*$/.exec(v ?? "");
  if (!m) return null;
  const s = +m[1], a = +m[2];
  if (s < 1 || s > 114 || a < 1 || a > AYAH_COUNTS[s - 1]) return null;
  return { s, a };
}

export type Range = { from: Ref; to: Ref; count: number };

/** `to` undefined means a single ayah; null means it was given but invalid. */
export function makeRange(from: Ref | null, to?: Ref | null): Range | string {
  if (!from) return "Start ayah is not valid.";
  if (to === null) return "End ayah is not valid.";
  to ??= from;
  const n = idx(to) - idx(from) + 1;
  if (n < 1) return "End must come after start.";
  if (n > MAX_AYAHS) return `That is ${n} ayahs; the most is ${MAX_AYAHS}.`;
  return { from, to, count: n };
}
