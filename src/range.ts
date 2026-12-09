import { AYAH_COUNTS, fromIdx, idx, type Ref } from "./quran";
import pagesData from "../data/pages.json";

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

/** Juz start positions (idx). Matches QF `verses/by_juz` (checked 2026-12-09). */
export const JUZ = ["1:1","2:142","2:253","3:93","4:24","4:148","5:82","6:111","7:88","8:41","9:93","11:6","12:53","15:1","17:1","18:75","21:1","23:1","25:21","27:56","29:46","33:31","36:28","39:32","41:47","46:1","51:31","58:1","67:1","78:1"]
  .map((k) => idx(parseRef(k)!));
export const juzOf = (i: number) => JUZ.filter((j) => j <= i).length;
/** First ayah (idx) of each of the 604 pages of the Madani mushaf, from QF `verses/by_page`. */
export const PAGES = (pagesData as string[]).map((k) => idx(parseRef(k)!));
export const TOTAL = AYAH_COUNTS.reduce((a, b) => a + b, 0);
export const pageOf = (i: number) => PAGES.filter((p) => p <= i).length;

/** Last ayah (idx) of `k` pages counted from the page holding `start`. If a juz starts on the end page or the next one, end just before it, so page counts line up with juz even where a juz starts mid-page. */
export function pagesEnd(start: number, k: number): number {
  const p = pageOf(start), end = p + k - 1 < PAGES.length ? PAGES[p + k - 1] - 1 : TOTAL - 1, pe = pageOf(end);
  const j = JUZ.find((j) => j > start && (pageOf(j) === pe || pageOf(j) === pe + 1));
  return j === undefined ? end : j - 1;
}

/** Form amounts: value, pages (0 = explicit end ayah), label. */
export const AMOUNTS: [string, number, string][] = [["p5", 5, "5 pages"], ["p10", 10, "½ juz (10 pages)"], ["p20", 20, "1 juz (20 pages)"], ["p30", 30, "1½ juz (30 pages)"], ["p40", 40, "2 juz (40 pages)"], ["end", 0, "Up to a specific ayah"]];

/** Start mode and amount; a request with only the old fs/fa/ts/ta fields means "this ayah to that ayah". */
export const formModes = (q: URLSearchParams) => {
  const legacy = !q.has("sm") && !q.has("amt") && q.has("fs");
  return { sm: q.get("sm") ?? (legacy ? "ayah" : "juz"), amt: q.get("amt") ?? (legacy ? "end" : "p20") };
};

/** Turn the start/amount form fields into from/to refs ("s:a"); to is null for a single ayah. */
export function resolveForm(q: URLSearchParams): { from: string; to: string | null } | string {
  const { sm, amt } = formModes(q), amount = AMOUNTS.find(([v]) => v === amt);
  if (!amount) return "Choose how much will be recited.";
  const k = amount[1], to = q.get("ta") ? `${q.get("ts") ?? ""}:${q.get("ta")}` : null;
  let start: number;
  if (sm === "juz") {
    const n = Number(q.get("sj"));
    if (!Number.isInteger(n) || n < 1 || n > 30) return "Choose a juz from 1 to 30.";
    start = JUZ[n - 1];
  } else if (sm === "page") {
    const n = Number(q.get("sp"));
    if (!Number.isInteger(n) || n < 1 || n > PAGES.length) return `Enter a page from 1 to ${PAGES.length}.`;
    start = PAGES[n - 1];
  } else {
    const raw = `${q.get("fs") ?? ""}:${q.get("fa") ?? ""}`, r = parseRef(raw);
    if (!r) return k ? "Start ayah is not valid." : { from: raw, to }; // validate() then says which ayah doesn't exist
    start = idx(r);
  }
  const key = (i: number) => { const r = fromIdx(i); return `${r.s}:${r.a}`; };
  if (!k) return { from: key(start), to };
  // From a juz start, whole juz end on the juz boundary: juz 1 is 21 pages and juz 30 is 23.
  const j = JUZ.indexOf(start), n = k / 20;
  const end = j >= 0 && Number.isInteger(n) ? (j + n < JUZ.length ? JUZ[j + n] - 1 : TOTAL - 1) : pagesEnd(start, k);
  return { from: key(start), to: key(end) };
}
