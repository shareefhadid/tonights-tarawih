import counts from "../data/ayah-counts.json";
import rukuData from "../data/ruku.json";
import themeData from "../data/themes.json";

export type Ref = { s: number; a: number };
export const AYAH_COUNTS = counts as number[];

const offsets: number[] = [];
AYAH_COUNTS.reduce((acc, n, i) => ((offsets[i] = acc), acc + n), 0);

/** 0-based position of an ayah in the whole Quran. */
export const idx = (r: Ref) => offsets[r.s - 1] + r.a - 1;
export const fromIdx = (i: number): Ref => {
  let s = 1;
  while (s < 114 && offsets[s] <= i) s++;
  return { s, a: i - offsets[s - 1] + 1 };
};

export type Ruku = { from: number; to: number; n: number }; // inclusive idx; n = ruku' number within its surah
export const RUKU: Ruku[] = (rukuData as number[][]).map(([s1, a1, s2, a2, n]) => ({
  n,
  from: idx({ s: s1, a: a1 }),
  to: idx({ s: s2, a: a2 }),
}));

export type Theme = { from: number; to: number; text: string };
export const THEMES: Theme[] = (themeData as [number, number, number, string][]).map(([s, f, t, text]) => ({
  from: idx({ s, a: f }),
  to: idx({ s, a: t }),
  text,
}));
