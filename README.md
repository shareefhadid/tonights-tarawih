# Tonight's Tarawih

A per-night page and QR code that summarise what a masjid will recite in Tarawih. It is a Cloudflare Worker with a D1 database for short links (`/t/<id>`); the app uses no AI.

Local D1: run `npx wrangler d1 migrations apply tonights-tarawih --local` once before `npm run dev`. The remote database was created and migrated through the Cloudflare connector, because the deploy token has no D1 permission.

- `npm run dev` starts it locally at http://localhost:8787. Try `/n?from=2:253&to=3:92`.
- `npm test` runs the tests.
- Deploys run from GitHub Actions on every push to `main`. They need these repo secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `QF_CLIENT_ID` and `QF_CLIENT_SECRET`. The QF pair is copied into the Worker on each deploy, and a deploy fails if either is missing.
- `npm run build-data` regenerates `data/*.json` from `data-src/`, which is gitignored. Put these files there first:
  - `ayah-themes.db`: QUL Ayah Theme (SQLite).
  - `quran-metadata-ruku.json`: QUL Quran metadata, ruku' section.
  - `chapters.json`: `[id, name_simple, name_arabic, verses_count]` for each surah, from the Quran Foundation chapters endpoint.
  - `mukhtasar.json`: QUL tafsir 266 (Al-Mukhtasar, English), JSON keyed by `s:a`.

Data sources: [Quranic Universal Library](https://qul.tarteel.ai) (themes, ruku' and Al-Mukhtasar explanations) and [Quran Foundation](https://quran.foundation) (surah names, revelation order and sajdah ayahs; surah introductions fetched at runtime). The plan is in the project files (`plan/v1-plan.md`).

`data/sajdah.json` and `data/revelation.json` are maintained by hand (build-data doesn't touch them): run the QF probe workflow and copy the keys from its SAJDAH line and the rows from its REVELATION line (sajdah_type was null for all 14). Al-Hajj 77 is added in code, not data.

`data/pages.json` (first ayah of each of the 604 Madani mushaf pages) is also maintained by hand: copy the array from the QF probe's PAGES line. Juz starts are typed in `src/range.ts` and matched its JUZS line on 2026-12-09.

## Indexing

The site is kept out of search results for now: `NOINDEX` in `src/index.ts` (page header and robots meta) and `public/_headers` (static assets). To allow indexing, flip both, and add `<link rel="canonical">` at the same time.

## License

The code is MIT licensed (see `LICENSE`). The MIT licence does not cover the files in `data/`, which are derived from third-party sources and remain theirs:

- `themes.json`, `ruku.json` and `mukhtasar.json`: [Quranic Universal Library](https://qul.tarteel.ai) (Ayah Theme, Quran metadata, and Al-Mukhtasar English tafsir). Some of these licences are not yet confirmed on QUL; check each resource's page before reusing them.
- `surah-names.json`, `ayah-counts.json`, `pages.json`, `revelation.json` and `sajdah.json`: [Quran Foundation](https://quran.foundation) API.
