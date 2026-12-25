import fs from 'node:fs';
import { z } from 'zod';
import type { DbPool } from '../db/client.js';

const BranchesSchema = z.object({
  source: z
    .object({
      repository: z.string().optional(),
      file: z.string().optional(),
      note: z.string().optional(),
    })
    .optional(),
  single_degree_programmes: z.array(
    z.object({
      code: z.string().min(1),
      name: z.string().min(1),
      category: z.string().min(1),
    }),
  ),
  dual_degree_combinations: z.array(
    z.object({
      code: z.string().min(1),
      msc_code: z.string().min(1),
      be_code: z.string().min(1),
    }),
  ),
  important_notes: z.array(z.string()).optional(),
});

const CdcsSchema = z.record(z.string(), z.record(z.string(), z.array(z.string())));

export interface ParsedCdcCourseSpec {
  requirementType: 'mandatory' | 'alternative';
  options: string[];
  rawSpec: string;
}

/**
 * Parses CDC course entries without inventing or equating similar codes.
 * Supports explicit slash alternatives such as "ECON/MGTS F211/F211" -> ["ECON F211", "MGTS F211"].
 */
export function parseCdcCourseSpec(rawInput: string): ParsedCdcCourseSpec {
  const rawSpec = rawInput.trim().replace(/\s+/g, ' ');
  if (!rawSpec.includes('/')) {
    return {
      requirementType: 'mandatory',
      options: [rawSpec],
      rawSpec,
    };
  }

  // Pattern: "DEPT1/DEPT2 NUM1/NUM2" e.g. "ECON/MGTS F211/F211"
  const parts = rawSpec.split(' ');
  if (parts.length === 2 && parts[0].includes('/') && parts[1].includes('/')) {
    const depts = parts[0].split('/').map((s) => s.trim());
    const nums = parts[1].split('/').map((s) => s.trim());
    if (depts.length === nums.length && depts.length > 1) {
      return {
        requirementType: 'alternative',
        options: depts.map((d, idx) => `${d} ${nums[idx]}`),
        rawSpec,
      };
    }
  }

  // Explicit "COURSE1 / COURSE2" fallback
  if (rawSpec.includes(' / ')) {
    const split = rawSpec.split(' / ').map((s) => s.trim()).filter(Boolean);
    if (split.length > 1) {
      return {
        requirementType: 'alternative',
        options: split,
        rawSpec,
      };
    }
  }

  return {
    requirementType: 'mandatory',
    options: [rawSpec],
    rawSpec,
  };
}

export async function importCurriculumFromFiles(
  db: DbPool,
  branchesPath: string,
  cdcsPath: string,
  newCdcsPath?: string,
): Promise<{ programmesCount: number; requirementsCount: number }> {
  const branchesRaw = JSON.parse(fs.readFileSync(branchesPath, 'utf8'));
  const cdcsRaw = JSON.parse(fs.readFileSync(cdcsPath, 'utf8'));

  const branches = BranchesSchema.parse(branchesRaw);
  const cdcs = CdcsSchema.parse(cdcsRaw);
  const newCdcs = newCdcsPath
    ? CdcsSchema.parse(JSON.parse(fs.readFileSync(newCdcsPath, 'utf8')))
    : null;

  // Merge: use NewCDCs.json for 1-2 (new U/SW E curriculum), keep CDCs.json for 2-2, 3-2, 4-2 (and other semesters)
  const mergedCdcs: Record<string, Record<string, string[]>> = {};
  for (const [progCode, semesters] of Object.entries(cdcs)) {
    mergedCdcs[progCode] = { ...semesters };
  }
  if (newCdcs) {
    for (const [progCode, semesters] of Object.entries(newCdcs)) {
      if (semesters['1-2']) {
        mergedCdcs[progCode] = {
          ...(mergedCdcs[progCode] ?? {}),
          '1-2': semesters['1-2'],
        };
      }
    }
  }

  let programmesCount = 0;
  let requirementsCount = 0;

  await db.transaction(async (tx) => {
    const singleMap = new Map<string, { code: string; name: string; category: string }>();

    for (const p of branches.single_degree_programmes) {
      singleMap.set(p.code, p);
      const isNameVerified = !p.name.toLowerCase().includes('not verified');
      await tx.query(
        `INSERT INTO programmes (code, name, category, degree_kind, msc_code, be_code, is_verified, notes)
         VALUES ($1, $2, $3, 'single', NULL, NULL, $4, $5)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name,
           category = EXCLUDED.category,
           degree_kind = EXCLUDED.degree_kind,
           is_verified = EXCLUDED.is_verified,
           notes = EXCLUDED.notes`,
        [
          p.code,
          p.name,
          p.category,
          isNameVerified,
          isNameVerified
            ? 'Community dataset branch label; verify official naming with BITS Hyderabad.'
            : 'Programme name not verified in source dataset.',
        ],
      );
      programmesCount++;
    }

    for (const d of branches.dual_degree_combinations) {
      const msc = singleMap.get(d.msc_code);
      const be = singleMap.get(d.be_code);
      const combinedName =
        msc && be ? `${msc.name} + ${be.name}` : `Dual Degree ${d.msc_code} + ${d.be_code}`;
      await tx.query(
        `INSERT INTO programmes (code, name, category, degree_kind, msc_code, be_code, is_verified, notes)
         VALUES ($1, $2, 'Dual Degree', 'dual', $3, $4, TRUE, $5)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name,
           category = EXCLUDED.category,
           degree_kind = EXCLUDED.degree_kind,
           msc_code = EXCLUDED.msc_code,
           be_code = EXCLUDED.be_code,
           is_verified = EXCLUDED.is_verified,
           notes = EXCLUDED.notes`,
        [
          d.code,
          combinedName,
          d.msc_code,
          d.be_code,
          'Dual-degree combination from community CDC dataset.',
        ],
      );
      programmesCount++;
    }

    const versionCode = 'community-cdc-ref-v1';
    const cvRes = await tx.query<{ id: number }>(
      `INSERT INTO curriculum_versions (code, name, source_repo, source_file, admission_batch, is_verified, notes)
       VALUES ($1, $2, $3, $4, NULL, FALSE, $5)
       ON CONFLICT (code) DO UPDATE SET
         name = EXCLUDED.name,
         source_repo = EXCLUDED.source_repo,
         source_file = EXCLUDED.source_file,
         is_verified = FALSE,
         notes = EXCLUDED.notes
       RETURNING id`,
      [
        versionCode,
        'Community Reference CDCs (Unverified)',
        branches.source?.repository ?? 'https://github.com/crux-bphc/chronofactorem-rewrite',
        newCdcs
          ? 'frontend/src/data/CDCs.json + frontend/src/data/NewCDCs.json (1-2)'
          : (branches.source?.file ?? 'frontend/src/data/CDCs.json'),
        (branches.important_notes ?? []).join(' '),
      ],
    );
    const cvId = cvRes.rows[0].id;

    // Clear existing requirements for this version so re-imports are exact
    await tx.query('DELETE FROM programme_requirements WHERE curriculum_version_id = $1', [cvId]);

    for (const [progCode, semesters] of Object.entries(mergedCdcs)) {
      for (const [semLabel, courseList] of Object.entries(semesters)) {
        for (let i = 0; i < courseList.length; i++) {
          const parsed = parseCdcCourseSpec(courseList[i]);
          const reqRes = await tx.query<{ id: number }>(
            `INSERT INTO programme_requirements
               (curriculum_version_id, programme_code, semester_label, requirement_type, raw_spec, is_verified, sort_order)
             VALUES ($1, $2, $3, $4, $5, FALSE, $6)
             RETURNING id`,
            [cvId, progCode, semLabel, parsed.requirementType, parsed.rawSpec, i],
          );
          const reqId = reqRes.rows[0].id;
          for (let j = 0; j < parsed.options.length; j++) {
            await tx.query(
              `INSERT INTO programme_requirement_options (requirement_id, course_code, sort_order)
               VALUES ($1, $2, $3)
               ON CONFLICT (requirement_id, course_code) DO NOTHING`,
              [reqId, parsed.options[j], j],
            );
          }
          requirementsCount++;
        }
      }
    }
  });

  return { programmesCount, requirementsCount };
}
