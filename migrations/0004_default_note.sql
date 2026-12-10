-- A masjid's standing note (parking, iftar...) that pre-fills each new night's note.
ALTER TABLE masjids ADD COLUMN default_note TEXT NOT NULL DEFAULT '';
