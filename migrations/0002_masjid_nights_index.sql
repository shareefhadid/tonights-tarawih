-- Lists a masjid's nights newest first (/m/<id>). Applied through the Cloudflare connector.
CREATE INDEX IF NOT EXISTS nights_masjid ON nights (masjid_id, created_at);
