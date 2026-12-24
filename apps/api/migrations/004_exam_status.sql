ALTER TABLE course_offerings
  ADD COLUMN IF NOT EXISTS exam_status TEXT NOT NULL DEFAULT 'incomplete'
  CHECK (exam_status IN ('complete', 'no_exam', 'incomplete'));
