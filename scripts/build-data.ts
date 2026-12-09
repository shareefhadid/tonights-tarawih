// One-off: turns QUL downloads in data-src/ into the JSON the Worker bundles.
// Run: npx tsx scripts/build-data.ts
import Database from "better-sqlite3";
import { readFileSync, writeFileSync } from "node:fs";

type RukuSrc = { ruku_number: number; surah_ruku_number: number; first_verse_key: string; last_verse_key: string };
const key = (k: string) => k.split(":").map(Number) as [number, number];

const rukuSrc: Record<string, RukuSrc> = JSON.parse(readFileSync("data-src/quran-metadata-ruku.json", "utf8"));
const ruku = Object.values(rukuSrc)
  .sort((a, b) => a.ruku_number - b.ruku_number)
  .map((r) => [...key(r.first_verse_key), ...key(r.last_verse_key), r.surah_ruku_number]); // [s1,a1,s2,a2,n]

const ayahCounts = new Array<number>(114).fill(0);
for (const [, , s2, a2] of ruku) ayahCounts[s2 - 1] = Math.max(ayahCounts[s2 - 1], a2);

const db = new Database("data-src/ayah-themes.db", { readonly: true });
const rows = db
  .prepare("SELECT DISTINCT theme, surah_number s, ayah_from f, ayah_to t FROM themes ORDER BY s, f")
  .all() as { theme: string; s: number; f: number; t: number }[];
// Typo fixes for QUL headings, applied everywhere; each must match at least once so a source update can't silently skip one.
const fixes: Record<string, string> = JSON.parse(readFileSync("scripts/theme-fixes.json", "utf8"));
const used = new Set<string>();
const clean = (t: string) => {
  t = t.replace(/\s+/g, " ").trim();
  for (const [from, to] of Object.entries(fixes)) if (t.includes(from)) { t = t.replaceAll(from, to); used.add(from); }
  return t;
};
const themes = rows.map((r) => [r.s, r.f, r.t, clean(r.theme)]);
const unused = Object.keys(fixes).filter((k) => !used.has(k));
if (unused.length) throw new Error(`theme fixes matched nothing: ${unused.join(" | ")}`);

writeFileSync("data/ruku.json", JSON.stringify(ruku));
writeFileSync("data/ayah-counts.json", JSON.stringify(ayahCounts));
writeFileSync("data/themes.json", JSON.stringify(themes));

// Surah names (from Quran Foundation chapters); counts must agree with the ruku' data.
const chapters: [number, string, string, number][] = JSON.parse(readFileSync("data-src/chapters.json", "utf8"));
if (chapters.some((c, i) => c[3] !== ayahCounts[i])) throw new Error("chapters.json counts disagree with ruku' data");
writeFileSync("data/surah-names.json", JSON.stringify(chapters.map((c) => [c[1], c[2]])));
console.log({ ruku: ruku.length, themes: themes.length, ayahs: ayahCounts.reduce((a, b) => a + b, 0) });

// Al-Mukhtasar (QUL tafsir 266, English): one explanation per ayah, or per group (stored on the group's first ayah;
// the others point at it with a string and get "" here, so a range never repeats a passage).
type Mukh = Record<string, string | { text: string; ayah_keys?: string[] }>;
const mukh: Mukh = JSON.parse(readFileSync("data-src/mukhtasar.json", "utf8"));
const explanations: string[] = [];
ayahCounts.forEach((n, i) => {
  for (let a = 1; a <= n; a++) {
    const v = mukh[`${i + 1}:${a}`];
    if (v === undefined) throw new Error(`Al-Mukhtasar has no entry for ${i + 1}:${a}`);
    explanations.push(typeof v === "string" ? "" : v.text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
  }
});
writeFileSync("data/mukhtasar.json", JSON.stringify(explanations));
console.log({ mukhtasar: explanations.length, empty: explanations.filter((x) => !x).length });
