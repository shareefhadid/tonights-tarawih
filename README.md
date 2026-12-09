# Tonight's Tarawih

A per-night link and QR code that summarise what a masjid will recite in Tarawih. It's a stateless Cloudflare Worker, and the app uses no AI.

- `npm run dev` starts it locally at http://localhost:8787. Try `/n?from=2:253&to=3:92`.
- `npm test` runs the tests.
- Deploys run from GitHub Actions on every push to `main`. They need these repo secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `QF_CLIENT_ID` and `QF_CLIENT_SECRET`. The QF pair is copied into the Worker on each deploy, and a deploy fails if either is missing.
- `npm run build-data` regenerates `data/*.json` from `data-src/`, which is gitignored. Put these files there first:
  - `ayah-themes.db`: QUL Ayah Theme (SQLite).
  - `quran-metadata-ruku.json`: QUL Quran metadata, ruku' section.
  - `chapters.json`: `[id, name_simple, name_arabic, verses_count]` for each surah, from the Quran Foundation chapters endpoint.

Data sources: [Quranic Universal Library](https://qul.tarteel.ai) (themes and ruku') and [Quran Foundation](https://quran.foundation) (surah names). The plan is in the project files (`plan/v1-plan.md`).
