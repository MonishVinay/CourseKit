import { SEMESTER_LABELS } from '@coursekit/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbPool } from '../db/client.js';
import {
  mapStudentRowToPrivateProfile,
  requireStudent,
  resolveEffectiveProgrammeCode,
} from '../services/auth.js';

const OnboardingSchema = z.object({
  degreeType: z.enum(['single', 'dual', 'awaiting_dual']),
  primaryBranchCode: z.string().min(1),
  secondaryBranchCode: z.string().nullable().optional(),
  currentSemester: z.enum(SEMESTER_LABELS),
});

const SettingsSchema = z.object({
  degreeType: z.enum(['single', 'dual', 'awaiting_dual']).optional(),
  primaryBranchCode: z.string().min(1).optional(),
  secondaryBranchCode: z.string().nullable().optional(),
  currentSemester: z.enum(SEMESTER_LABELS).optional(),
  timetableVisibility: z.enum(['followers', 'mutuals', 'nobody']).optional(),
  shareDrafts: z.boolean().optional(),
});

export async function registerProfileRoutes(
  app: FastifyInstance,
  db: DbPool,
  config: AppConfig,
): Promise<void> {
  app.put('/api/profile/onboarding', async (request) => {
    const current = await requireStudent(db, request, config);
    const body = OnboardingSchema.parse(request.body);

    const resolved = await resolveEffectiveProgrammeCode(
      db,
      body.degreeType,
      body.primaryBranchCode,
      body.secondaryBranchCode,
    );

    const res = await db.query(
      `UPDATE students
       SET degree_type = $1,
           primary_branch_code = $2,
           secondary_branch_code = $3,
           effective_programme_code = $4,
           current_semester = $5,
           onboarding_completed = TRUE,
           updated_at = NOW()
       WHERE id = $6
       RETURNING id, email, username, display_name, admission_batch, degree_type,
                 primary_branch_code, secondary_branch_code, effective_programme_code,
                 current_semester, onboarding_completed, timetable_visibility, share_drafts`,
      [
        body.degreeType,
        resolved.primaryBranchCode,
        resolved.secondaryBranchCode,
        resolved.effectiveProgrammeCode,
        body.currentSemester,
        current.id,
      ],
    );

    return { student: mapStudentRowToPrivateProfile(res.rows[0] as never) };
  });

  app.patch('/api/profile/settings', async (request) => {
    const current = await requireStudent(db, request, config);
    const body = SettingsSchema.parse(request.body);

    const nextDegree = body.degreeType ?? current.degreeType;
    const nextPrimary = body.primaryBranchCode ?? current.primaryBranchCode;
    const nextSecondary =
      body.secondaryBranchCode !== undefined
        ? body.secondaryBranchCode
        : current.secondaryBranchCode;
    const nextSemester = body.currentSemester ?? current.currentSemester;

    let resolved = {
      primaryBranchCode: nextPrimary,
      secondaryBranchCode: nextSecondary,
      effectiveProgrammeCode: current.effectiveProgrammeCode,
    };

    if (
      body.degreeType !== undefined ||
      body.primaryBranchCode !== undefined ||
      body.secondaryBranchCode !== undefined
    ) {
      if (nextDegree && nextPrimary) {
        resolved = await resolveEffectiveProgrammeCode(
          db,
          nextDegree,
          nextPrimary,
          nextSecondary,
        );
      }
    }

    const nextVisibility = body.timetableVisibility ?? current.timetableVisibility;
    const nextShareDrafts = body.shareDrafts ?? current.shareDrafts;
    const nextOnboardingCompleted = Boolean(
      current.onboardingCompleted || (nextDegree && nextPrimary && nextSemester),
    );

    const res = await db.query(
      `UPDATE students
       SET degree_type = $1,
           primary_branch_code = $2,
           secondary_branch_code = $3,
           effective_programme_code = $4,
           current_semester = $5,
           timetable_visibility = $6,
           share_drafts = $7,
           onboarding_completed = $8,
           updated_at = NOW()
       WHERE id = $9
       RETURNING id, email, username, display_name, admission_batch, degree_type,
                 primary_branch_code, secondary_branch_code, effective_programme_code,
                 current_semester, onboarding_completed, timetable_visibility, share_drafts`,
      [
        nextDegree,
        resolved.primaryBranchCode,
        resolved.secondaryBranchCode,
        resolved.effectiveProgrammeCode,
        nextSemester,
        nextVisibility,
        nextShareDrafts,
        nextOnboardingCompleted,
        current.id,
      ],
    );

    return { student: mapStudentRowToPrivateProfile(res.rows[0] as never) };
  });
}
