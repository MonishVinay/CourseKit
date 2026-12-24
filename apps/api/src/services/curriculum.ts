import type { MandatoryRequirement, ProgrammeInfo } from '@coursekit/shared';
import type { DbPool } from '../db/client.js';
import type { CatalogueCache } from './catalogueCache.js';

export async function listAllProgrammes(db: DbPool): Promise<ProgrammeInfo[]> {
  const res = await db.query<{
    code: string;
    name: string;
    category: string;
    degree_kind: 'single' | 'dual';
    msc_code: string | null;
    be_code: string | null;
    is_verified: boolean;
    notes: string | null;
  }>(
    `SELECT code, name, category, degree_kind, msc_code, be_code, is_verified, notes
     FROM programmes
     ORDER BY degree_kind DESC, code ASC`,
  );

  return res.rows.map((r) => ({
    code: r.code,
    name: r.name,
    category: r.category,
    degreeKind: r.degree_kind,
    mscCode: r.msc_code,
    beCode: r.be_code,
    isVerified: r.is_verified,
    notes: r.notes,
  }));
}

export interface MandatoryDiscoveryResult {
  programmeCode: string;
  admissionBatch: number | null;
  semesterLabel: string | null;
  hasVerifiedBatchCurriculum: boolean;
  notice: string;
  requirements: MandatoryRequirement[];
}

export async function discoverMandatoryCourses(
  db: DbPool,
  catalogueCache: CatalogueCache,
  params: {
    programmeCode: string;
    admissionBatch?: number | null;
    semesterLabel?: string | null;
  },
): Promise<MandatoryDiscoveryResult> {
  const activeCat = await catalogueCache.getActive(db);
  const byCode = activeCat?.byCourseCode ?? new Map();

  // Check if a verified curriculum version matches this specific admissionBatch
  let curriculumVersionId: number | null = null;
  let hasVerifiedBatchCurriculum = false;

  if (params.admissionBatch) {
    const verifiedRes = await db.query<{ id: number }>(
      `SELECT cv.id
       FROM curriculum_versions cv
       JOIN programme_requirements pr ON pr.curriculum_version_id = cv.id
       WHERE cv.is_verified = TRUE
         AND cv.admission_batch = $1
         AND pr.programme_code = $2
       LIMIT 1`,
      [params.admissionBatch, params.programmeCode],
    );
    if (verifiedRes.rows.length > 0) {
      curriculumVersionId = verifiedRes.rows[0].id;
      hasVerifiedBatchCurriculum = true;
    }
  }

  // Fallback to community reference curriculum if no batch-verified version exists
  if (curriculumVersionId === null) {
    const refRes = await db.query<{ id: number }>(
      `SELECT id FROM curriculum_versions ORDER BY is_verified DESC, id ASC LIMIT 1`,
    );
    curriculumVersionId = refRes.rows[0]?.id ?? null;
  }

  if (curriculumVersionId === null) {
    return {
      programmeCode: params.programmeCode,
      admissionBatch: params.admissionBatch ?? null,
      semesterLabel: params.semesterLabel ?? null,
      hasVerifiedBatchCurriculum: false,
      notice: 'No curriculum data imported yet.',
      requirements: [],
    };
  }

  const reqRes = await db.query<{
    id: number;
    programme_code: string;
    semester_label: string;
    requirement_type: 'mandatory' | 'alternative';
    raw_spec: string;
    is_verified: boolean;
    cv_name: string;
    cv_batch: number | null;
  }>(
    `SELECT pr.id, pr.programme_code, pr.semester_label, pr.requirement_type,
            pr.raw_spec, pr.is_verified, cv.name AS cv_name, cv.admission_batch AS cv_batch
     FROM programme_requirements pr
     JOIN curriculum_versions cv ON cv.id = pr.curriculum_version_id
     WHERE pr.curriculum_version_id = $1
       AND pr.programme_code = $2
       AND ($3::text IS NULL OR pr.semester_label = $3)
     ORDER BY pr.semester_label ASC, pr.sort_order ASC, pr.id ASC`,
    [curriculumVersionId, params.programmeCode, params.semesterLabel ?? null],
  );

  const reqIds = reqRes.rows.map((r) => r.id);
  const optionsByReq = new Map<number, string[]>();
  if (reqIds.length > 0) {
    const optRes = await db.query<{ requirement_id: number; course_code: string }>(
      `SELECT requirement_id, course_code
       FROM programme_requirement_options
       WHERE requirement_id = ANY($1::int[])
       ORDER BY sort_order ASC, id ASC`,
      [reqIds],
    );
    for (const o of optRes.rows) {
      const arr = optionsByReq.get(o.requirement_id) ?? [];
      arr.push(o.course_code);
      optionsByReq.set(o.requirement_id, arr);
    }
  }

  const requirements: MandatoryRequirement[] = reqRes.rows.map((r) => {
    const codes = optionsByReq.get(r.id) ?? [];
    return {
      id: r.id,
      programmeCode: r.programme_code,
      semesterLabel: r.semester_label,
      requirementType: r.requirement_type,
      rawSpec: r.raw_spec,
      isVerified: r.is_verified,
      curriculumVersionName: r.cv_name,
      curriculumAdmissionBatch: r.cv_batch,
      options: codes.map((code) => {
        const offering = byCode.get(code);
        return {
          courseCode: code,
          offeringId: offering ? offering.offeringId : null,
          courseTitle: offering ? offering.title : null,
          offeredInActiveSemester: Boolean(offering),
        };
      }),
    };
  });

  const notice = hasVerifiedBatchCurriculum
    ? `Verified curriculum requirements for ${params.programmeCode} (Batch ${params.admissionBatch}).`
    : params.admissionBatch
      ? `Community reference CDC data for ${params.programmeCode}. Batch ${params.admissionBatch} applicability and official curriculum status are not verified—confirm with official BITS Hyderabad handouts.`
      : `Community reference CDC data for ${params.programmeCode}. Batch applicability is unverified—confirm with official BITS Hyderabad curriculum bulletins.`;

  return {
    programmeCode: params.programmeCode,
    admissionBatch: params.admissionBatch ?? null,
    semesterLabel: params.semesterLabel ?? null,
    hasVerifiedBatchCurriculum,
    notice,
    requirements,
  };
}
