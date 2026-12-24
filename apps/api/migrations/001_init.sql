-- Coursekit initial relational schema (PostgreSQL)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Programmes from branches.json
CREATE TABLE IF NOT EXISTS programmes (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  degree_kind TEXT NOT NULL CHECK (degree_kind IN ('single', 'dual')),
  msc_code TEXT REFERENCES programmes(code),
  be_code TEXT REFERENCES programmes(code),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Curriculum versions (distinguishing community reference from verified batch curricula)
CREATE TABLE IF NOT EXISTS curriculum_versions (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  source_repo TEXT,
  source_file TEXT,
  admission_batch INTEGER,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS programme_requirements (
  id SERIAL PRIMARY KEY,
  curriculum_version_id INTEGER NOT NULL REFERENCES curriculum_versions(id) ON DELETE CASCADE,
  programme_code TEXT NOT NULL REFERENCES programmes(code) ON DELETE CASCADE,
  semester_label TEXT NOT NULL,
  requirement_type TEXT NOT NULL CHECK (requirement_type IN ('mandatory', 'alternative')),
  raw_spec TEXT NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (curriculum_version_id, programme_code, semester_label, raw_spec)
);

CREATE INDEX IF NOT EXISTS idx_prog_req_lookup
  ON programme_requirements (programme_code, semester_label);

CREATE TABLE IF NOT EXISTS programme_requirement_options (
  id SERIAL PRIMARY KEY,
  requirement_id INTEGER NOT NULL REFERENCES programme_requirements(id) ON DELETE CASCADE,
  course_code TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (requirement_id, course_code)
);

CREATE INDEX IF NOT EXISTS idx_prog_req_opt_course
  ON programme_requirement_options (course_code);

-- Students & Academic Profiles (email & academic details kept strictly private)
CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  google_sub TEXT UNIQUE,
  username TEXT UNIQUE NOT NULL,
  admission_batch INTEGER NOT NULL,
  degree_type TEXT CHECK (degree_type IN ('single', 'dual', 'awaiting_dual')),
  primary_branch_code TEXT REFERENCES programmes(code),
  secondary_branch_code TEXT REFERENCES programmes(code),
  effective_programme_code TEXT REFERENCES programmes(code),
  current_semester TEXT,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  timetable_visibility TEXT NOT NULL DEFAULT 'mutuals'
    CHECK (timetable_visibility IN ('followers', 'mutuals', 'nobody')),
  share_drafts BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_username_lower
  ON students (LOWER(username));

-- Sessions (opaque random token stored hashed)
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_student
  ON sessions (student_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires
  ON sessions (expires_at);

-- Canonical Course Identities (independent of semester offerings)
CREATE TABLE IF NOT EXISTS courses (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  computer_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_courses_code ON courses (code);

-- Semesters
CREATE TABLE IF NOT EXISTS semesters (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  academic_year TEXT NOT NULL,
  semester_number INTEGER NOT NULL,
  campus TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  periods_json JSONB NOT NULL,
  dates_json JSONB NOT NULL,
  source_filename TEXT,
  source_sha256 TEXT,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_one_active
  ON semesters (is_active) WHERE is_active = TRUE;

-- Semester-specific course offerings
CREATE TABLE IF NOT EXISTS course_offerings (
  id SERIAL PRIMARY KEY,
  semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  computer_code TEXT,
  lecture_hours INTEGER NOT NULL DEFAULT 0,
  practical_hours INTEGER NOT NULL DEFAULT 0,
  units INTEGER NOT NULL DEFAULT 0,
  exam_info_complete BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (semester_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_offerings_semester
  ON course_offerings (semester_id);

-- Course sections (L1, T1, P1, etc.)
CREATE TABLE IF NOT EXISTS sections (
  id SERIAL PRIMARY KEY,
  offering_id INTEGER NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
  section_code TEXT NOT NULL,
  component TEXT NOT NULL CHECK (component IN ('lecture', 'tutorial', 'practical')),
  instructors TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (offering_id, section_code)
);

CREATE INDEX IF NOT EXISTS idx_sections_offering
  ON sections (offering_id);

-- Normalized class meeting slots
CREATE TABLE IF NOT EXISTS section_meetings (
  id SERIAL PRIMARY KEY,
  section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  day TEXT NOT NULL CHECK (day IN ('mon', 'tue', 'wed', 'thu', 'fri', 'sat')),
  period INTEGER NOT NULL CHECK (period BETWEEN 1 AND 12),
  room TEXT NOT NULL,
  source_page INTEGER
);

CREATE INDEX IF NOT EXISTS idx_section_meetings_section
  ON section_meetings (section_id);

-- Exam schedules per offering (optionally tied to a lecture section code)
CREATE TABLE IF NOT EXISTS exam_slots (
  id SERIAL PRIMARY KEY,
  offering_id INTEGER NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('midsemester', 'comprehensive')),
  section_code TEXT,
  raw_notation TEXT NOT NULL,
  exam_date TEXT,
  start_minute INTEGER,
  end_minute INTEGER,
  slot_label TEXT,
  parse_ok BOOLEAN NOT NULL DEFAULT TRUE,
  source_page INTEGER
);

CREATE INDEX IF NOT EXISTS idx_exam_slots_offering
  ON exam_slots (offering_id);

-- Student Timetable Drafts & Main / Registration Copies
CREATE TABLE IF NOT EXISTS timetables (
  id UUID PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  is_registration_copy BOOLEAN NOT NULL DEFAULT FALSE,
  source_draft_id UUID REFERENCES timetables(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_timetables_student_sem
  ON timetables (student_id, semester_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_timetables_one_main_per_student_sem
  ON timetables (student_id, semester_id) WHERE is_main = TRUE;

-- Selected sections inside a timetable + manual registration tracking
CREATE TABLE IF NOT EXISTS timetable_sections (
  id SERIAL PRIMARY KEY,
  timetable_id UUID NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
  offering_id INTEGER NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
  section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  is_registered BOOLEAN NOT NULL DEFAULT FALSE,
  registered_at TIMESTAMPTZ,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (timetable_id, section_id)
);

CREATE INDEX IF NOT EXISTS idx_timetable_sections_tt
  ON timetable_sections (timetable_id);

-- Unlimited ordered extra courses outside the timetable
CREATE TABLE IF NOT EXISTS timetable_extra_courses (
  id SERIAL PRIMARY KEY,
  timetable_id UUID NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
  offering_id INTEGER NOT NULL REFERENCES course_offerings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  note TEXT,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (timetable_id, offering_id)
);

CREATE INDEX IF NOT EXISTS idx_timetable_extras_tt_pos
  ON timetable_extra_courses (timetable_id, position);

-- Social follow relationships (directional)
CREATE TABLE IF NOT EXISTS follows (
  follower_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);

CREATE INDEX IF NOT EXISTS idx_follows_following
  ON follows (following_id);
