# Coursekit Pre-Launch Data Verification Checklist

Student-facing "unverified curriculum" warnings have been removed from the UI, while the underlying `is_verified` flags in the database and API remain `false` until each item below is confirmed against official BITS Pilani Hyderabad Campus (BPHC) documents.

Do not mark `branches.json`, `CDCs.json`, `NewCDCs.json`, or `curriculum_versions.is_verified` as verified until every applicable item below is checked and signed off.

---

## 1. Programme Names, Codes & Degree Offerings (`data/seed/branches.json`)

- [ ] **Unverified Programme Codes (`AJ`, `B7`)**:
  - `AJ` is currently labeled `"Programme name not verified"` (`category: "B.E. code; verify official title"`). Confirm whether `AJ` is an active BPHC programme, obtain its official title, or remove it if deprecated/non-Hyderabad.
  - `B7` is currently labeled `"Programme name not verified"` (`category: "M.Sc. code; verify official title"`). Confirm whether `B7` is an active BPHC programme (or e.g. M.Sc. Semiconductor & Nanoscience / cohort-specific code), obtain its official title, or remove it if inactive.
- [ ] **Confirm Active Single-Degree B.E. / B.Pharm Codes (`10` codes)**:
  - Verify official titles and current BPHC availability for:
    - `A1` (B.E. Chemical Engineering)
    - `A2` (B.E. Civil Engineering)
    - `A3` (B.E. Electrical and Electronics Engineering)
    - `A4` (B.E. Mechanical Engineering)
    - `A5` (B.Pharm)
    - `A7` (B.E. Computer Science)
    - `A8` (B.E. Electronics and Instrumentation)
    - `AA` (B.E. Electronics and Communication)
    - `AD` (B.E. Mathematics and Computing)
    - `AJ` (Title and availability to be confirmed)
  - Confirm whether any newer BPHC programmes (e.g., Environmental/Sustainability/other recent codes) need to be added.
- [ ] **Confirm Active M.Sc. Codes (`6` codes)**:
  - `B1` (M.Sc. Biological Sciences)
  - `B2` (M.Sc. Chemistry)
  - `B3` (M.Sc. Economics)
  - `B4` (M.Sc. Mathematics)
  - `B5` (M.Sc. Physics)
  - `B7` (Title and availability to be confirmed)
- [ ] **Confirm Dual-Degree Combinations (`40` combinations)**:
  - Verify all 40 combinations formed by `{B1, B2, B3, B4, B5}` × `{A1, A2, A3, A4, A7, A8, AA, AD}` are currently allowed at BPHC.
  - Confirm whether any M.Sc. + `A5` or `B7`/`AJ` dual combinations should be included or explicitly excluded.

---

## 2. CDC Curriculum Mappings, Alternatives & Provenance (`data/seed/CDCs.json` + `data/seed/NewCDCs.json`)

- [ ] **Confirm Curriculum Source Provenance**:
  - `branches.json` and `CDCs.json` cite community repository `https://github.com/crux-bphc/chronofactorem-rewrite` (`frontend/src/data/CDCs.json`).
  - `data/seed/NewCDCs.json` contains no embedded source metadata; `apps/api/src/importers/curriculum.ts` records `source_file = "frontend/src/data/CDCs.json + frontend/src/data/NewCDCs.json (1-2)"`. Confirm the authoritative BPHC source/origin of `NewCDCs.json` before launch.
- [ ] **Confirm Partial Merge Scope (`1-2` from `NewCDCs.json`, `1-1`/`2-x`/`3-x`/`4-x` from `CDCs.json`)**:
  - Currently, `importCurriculumFromFiles` merges **only `'1-2'`** (`16` single-degree programmes, yielding `1780` total requirement entries across `56` programmes) from `NewCDCs.json` while retaining `CDCs.json` for all other semesters (`1-1`, `2-1`, `2-2`, `3-1`, `3-2`, and all `40` duals `2-1`–`4-2`).
  - Verify against `data/seed/2026-27-semester-2.json`: **0** unmatched course options exist across `1-2`, `2-2`, `3-2`, and `4-2` in the merged dataset (all `32` unique `1-2` specs and all `U1xx`/`SW E*` Semester 2 courses match).
  - Confirm that upper-semester `U`-series entries present in `NewCDCs.json` (e.g., `2-1`, `2-2` `EF/MGTS U211/U211`, `3-1` `CS/CS U411/U401`, `3-2` `MATH/MATH U346/U347`) should stay excluded until upper-year cohorts transition to the new curriculum.
- [ ] **Cohort / Admission Batch Applicability**:
  - Both `CDCs.json` and `NewCDCs.json` lack per-batch metadata (`curriculum_admission_batch` is `NULL` in DB). Verify which admission batches (`2025`, `2026`, vs `2022`–`2024`) each curriculum applies to, especially for `1-1` (`CDCs.json` still uses `F`-series codes for `1-1` while `1-2` uses `U`-series/`SW E*` codes from `NewCDCs.json`).
- [ ] **Verify Alternative CDC Requirements (`4` specs in merged dataset)**:
  - `1-2` (`A5`, `AJ`, `B1`): `MATH/MATH U102/U112` → `["MATH U102", "MATH U112"]` — confirm whether both are true student-choice alternatives or stream/background-dependent (e.g., PCB vs PCM).
  - `1-2` (`A5`, `AJ`, `B1`): `MATH/MATH U113/U114` → `["MATH U113", "MATH U114"]` — confirm whether both are interchangeable alternatives or stream-dependent.
  - `2-1` (`22` programmes) & `2-2` (`22` programmes): `ECON/MGTS F211/F211` → `["ECON F211", "MGTS F211"]` — confirm for every programme and batch.
- [ ] **Verify Upper-Semester Coverage for `AJ` and `B7`**:
  - Because only `'1-2'` is merged from `NewCDCs.json`, `AJ` and `B7` in DB still only have `1-1` (`CDCs.json`) and `1-2` (`NewCDCs.json`) entries, even though `NewCDCs.json` includes `2-1`–`3-2` `U`-series entries for `AJ` and `B7`. Confirm official `2-1`–`3-2` CDCs for `AJ` and `B7`.
- [ ] **Verify Single-Degree `4-1` and `4-2` Semesters**:
  - All `A1..A8, AA, AD` and `B1..B5` single-degree entries stop at `3-2`. Confirm against BPHC Academic Regulations / ERP Bulletin that `4-1`/`4-2` (and `5-1`/`5-2` for duals) contain no mandatory CDCs.
- [ ] **Spot-Check All `56` Programme CDC Lists**:
  - Audit all `16` single-degree (`1-2` `U`-series/`SW` lists + `2-2`/`3-2` `F`-series lists) and `40` dual-degree semester lists against the official BPHC Academic Bulletin (including newer/updated programmes like `AD`/`B*AD`, `A5`, `AJ`, and `B7`).

---

## 3. Semester Catalogue & Exam Data (`data/seed/2026-27-semester-2.json`)

- [ ] **Replace Draft Timetable Once Final Timetable PDF Is Released**:
  - Active catalogue is currently imported from `DRAFT TIMETABLE SECOND SEMESTER 2026 -27.pdf` (`405` courses). Re-import once the official/final Second Semester 2026–27 timetable PDF and ERP course list are published.
- [ ] **Verify Courses Flagged With Incomplete Exam Schedules (`4` courses)**:
  - `BITS U104` (`FOUND OF MEASUREMENT & EXPT`): Mid-sem present for L1/L2, comprehensive missing. Confirm whether comprehensive exam was omitted in the draft PDF or is genuinely non-exam/take-home.
  - `MGTS U102` (`INNOVATION & DESIGN THINKING`): Mid-sem present for L1, comprehensive missing. Confirm whether no compre is held or date is TBD.
  - `HSS F101` (`UNDERSTANDING SELF AND SOCIETY`): 1 lecture section (`2-0-2`), no mid-sem or comprehensive listed. Confirm whether evaluation is continuous/project-only (no exams) or missing from draft PDF.
  - `EEE F348` (`FPGA BASED SYSTEM DESIGN LAB`): Lecture + lab (`1-2-3`), no mid-sem or comprehensive listed. Confirm whether lab-evaluated without exams or exams TBD.
- [ ] **Verify Academic Calendar Dates & Period Timings**:
  - Confirm mid-semester, comprehensive, registration, add/drop, and holiday dates in `term` / `dates` match the official BPHC Semester II 2026–27 calendar.
- [ ] **Verify No-Exam Classifications (`96` courses)**:
  - Spot-check non-project lab/wellness courses without listed exams (e.g., `CHE F341`, `CHEM F242`, `CHEM F341`, `CHEM U110`, `EEE F245`, `EEE F246`, `MAC F245`, `PHY F244`, `PHY F344`, `PHY U110`, `SNS F244`, `SW E102`, `SW E103`, `SW E111`, `SW E112`) to ensure none actually hold a centralized lab/written compre not captured in the PDF.

---

## 4. Operational, Deployment & Email Pattern Checks

- [ ] **Production Migration & Curriculum Re-Import**:
  - Verify `005_default_visibility_followers.sql` runs cleanly (updates column `DEFAULT` to `'followers'` without modifying existing users' saved preferences).
  - Run `npm run import:curriculum` against production `DATABASE_URL` (`Dockerfile` boot only runs `runMigrations`, not `importCurriculumFromFiles`), confirming `1780` requirements (`with NewCDCs.json for 1-2`) load atomically without affecting students or timetables.
- [ ] **Campus Google OAuth Email Pattern**:
  - Confirm BITS Hyderabad student Google Workspace account format (e.g., `fYYYYXXXX@hyderabad.bits-pilani.ac.in`, and whether `h`/`p` accounts should be permitted).
- [ ] **Analytics & Privacy Controls**:
  - Confirm GA4 Measurement ID (`G-7VJ6QJTVDK`) and default visibility (`followers`, `share_drafts = false`) meet campus privacy expectations before launch.
