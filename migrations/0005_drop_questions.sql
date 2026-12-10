-- Reflection questions are gone: masjids put reflections in their notes. Keep any existing questions as text in the night's note.
UPDATE nights SET note = note || CASE WHEN note = '' THEN '' ELSE char(10) || char(10) END || 'Questions to reflect on:' || char(10) || questions, questions = '' WHERE questions != '';
