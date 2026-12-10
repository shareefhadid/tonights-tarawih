-- Numbers a masjid's nights (Night 1, 2, ...): one row per number, so a fix updates in place. Applied through the Cloudflare connector.
-- Local: npx wrangler d1 migrations apply tonights-tarawih --local
ALTER TABLE nights ADD COLUMN night INTEGER;
UPDATE nights SET night = (
  SELECT rn FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY masjid_id ORDER BY created_at, rowid) AS rn FROM nights WHERE masjid_id IS NOT NULL) x WHERE x.id = nights.id
) WHERE masjid_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS nights_masjid_night ON nights (masjid_id, night) WHERE masjid_id IS NOT NULL;
