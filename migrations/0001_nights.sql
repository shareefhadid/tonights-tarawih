-- Applied to the remote DB through the Cloudflare connector (the deploy token has no D1 permission).
-- Local: npx wrangler d1 migrations apply tonights-tarawih --local
CREATE TABLE IF NOT EXISTS nights (
  id TEXT PRIMARY KEY,
  from_ref TEXT NOT NULL,
  to_ref TEXT NOT NULL,
  masjid TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  questions TEXT NOT NULL DEFAULT '',
  masjid_id TEXT
);
CREATE TABLE IF NOT EXISTS masjids (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  edit_hash TEXT NOT NULL,
  donate_url TEXT NOT NULL DEFAULT '',
  goal INTEGER,
  raised INTEGER,
  currency TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
