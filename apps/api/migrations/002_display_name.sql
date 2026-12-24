-- Add optional Google display name for friendly 5-character peer hints (falls back to username when null)
ALTER TABLE students
  ADD COLUMN IF NOT EXISTS display_name TEXT;
