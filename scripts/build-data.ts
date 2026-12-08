// One-off: turns QUL downloads in data-src/ into the JSON the Worker bundles.
// Run: npx tsx scripts/build-data.ts
import Database from "better-sqlite3";
import { readFileSync, writeFileSync } from "node:fs";

type RukuSrc = { ruku_number: number; first_verse_key: string; last_verse_key: string };
const key = (k: string) => k.split(":").map(Number) as [number, number];

const rukuSrc: Record<string, RukuSrc> = JSON.parse(readFileSync("data-src/quran-metadata-ruku.json", "utf8"));
const ruku = Object.values(rukuSrc)
  .sort((a, b) => a.ruku_number - b.ruku_number)
  .map((r) => [...key(r.first_verse_key), ...key(r.last_verse_key)]); // [s1,a1,s2,a2]

const ayahCounts = new Array<number>(114).fill(0);
for (const [, , s2, a2] of ruku) ayahCounts[s2 - 1] = Math.max(ayahCounts[s2 - 1], a2);

const db = new Database("data-src/ayah-themes.db", { readonly: true });
const rows = db
  .prepare("SELECT DISTINCT theme, surah_number s, ayah_from f, ayah_to t FROM themes ORDER BY s, f")
  .all() as { theme: string; s: number; f: number; t: number }[];
const themes = rows.map((r) => [r.s, r.f, r.t, r.theme.trim()]);

writeFileSync("data/ruku.json", JSON.stringify(ruku));
writeFileSync("data/ayah-counts.json", JSON.stringify(ayahCounts));
writeFileSync("data/themes.json", JSON.stringify(themes));
console.log({ ruku: ruku.length, themes: themes.length, ayahs: ayahCounts.reduce((a, b) => a + b, 0) });
