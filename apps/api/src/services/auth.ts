import { parseBitsHyderabadStudentEmail, type DegreeType, type StudentPrivateProfile } from '@coursekit/shared';
import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import type { DbPool } from '../db/client.js';

export const SESSION_COOKIE_NAME = 'coursekit_session';
const SESSION_TTL_DAYS = 14;

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function hashToken(token: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export async function createSession(
  db: DbPool,
  studentId: string,
  config: AppConfig,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateOpaqueToken();
  const tokenHash = hashToken(token, config.sessionSecret);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const sessionId = crypto.randomUUID();

  await db.query(
    `INSERT INTO sessions (id, student_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, studentId, tokenHash, expiresAt.toISOString()],
  );

  return { token, expiresAt };
}

export async function deleteSessionByToken(
  db: DbPool,
  token: string,
  config: AppConfig,
): Promise<void> {
  const tokenHash = hashToken(token, config.sessionSecret);
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
  config: AppConfig,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
}

interface StudentRow {
  id: string;
  email: string;
  username: string;
  display_name: string | null;
  admission_batch: number;
  degree_type: DegreeType | null;
  primary_branch_code: string | null;
  secondary_branch_code: string | null;
  effective_programme_code: string | null;
  current_semester: string | null;
  onboarding_completed: boolean;
  timetable_visibility: 'followers' | 'mutuals' | 'nobody';
  share_drafts: boolean;
}

export function mapStudentRowToPrivateProfile(row: StudentRow): StudentPrivateProfile {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name ?? null,
    admissionBatch: row.admission_batch,
    degreeType: row.degree_type,
    primaryBranchCode: row.primary_branch_code,
    secondaryBranchCode: row.secondary_branch_code,
    effectiveProgrammeCode: row.effective_programme_code,
    currentSemester: row.current_semester,
    onboardingCompleted: row.onboarding_completed,
    timetableVisibility: row.timetable_visibility,
    shareDrafts: row.share_drafts,
  };
}

export async function getStudentFromRequest(
  db: DbPool,
  request: FastifyRequest,
  config: AppConfig,
): Promise<StudentPrivateProfile | null> {
  const token = request.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = hashToken(token, config.sessionSecret);
  const res = await db.query<StudentRow>(
    `SELECT st.id, st.email, st.username, st.display_name, st.admission_batch, st.degree_type,
            st.primary_branch_code, st.secondary_branch_code, st.effective_programme_code,
            st.current_semester, st.onboarding_completed, st.timetable_visibility, st.share_drafts
     FROM sessions s
     JOIN students st ON st.id = s.student_id
     WHERE s.token_hash = $1 AND s.expires_at > NOW()
     LIMIT 1`,
    [tokenHash],
  );

  if (res.rows.length === 0) return null;
  return mapStudentRowToPrivateProfile(res.rows[0]);
}

export async function requireStudent(
  db: DbPool,
  request: FastifyRequest,
  config: AppConfig,
): Promise<StudentPrivateProfile> {
  const student = await getStudentFromRequest(db, request, config);
  if (!student) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.');
  }
  return student;
}

export async function upsertStudentFromVerifiedEmail(
  db: DbPool,
  params: {
    email: string;
    emailVerified: boolean;
    googleSub?: string | null;
    displayName?: string | null;
  },
): Promise<StudentPrivateProfile> {
  if (!params.emailVerified) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Your Google account email is not verified.');
  }

  const parsed = parseBitsHyderabadStudentEmail(params.email);
  if (!parsed.valid) {
    throw new AppError(403, 'INVALID_CAMPUS_EMAIL', parsed.reason);
  }

  const cleanName = params.displayName?.trim() ? params.displayName.trim().slice(0, 80) : null;

  const existing = await db.query<StudentRow>(
    `SELECT id, email, username, display_name, admission_batch, degree_type,
            primary_branch_code, secondary_branch_code, effective_programme_code,
            current_semester, onboarding_completed, timetable_visibility, share_drafts
     FROM students
     WHERE email = $1 OR username = $2
     LIMIT 1`,
    [parsed.normalizedEmail, parsed.username],
  );

  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    if (params.googleSub || cleanName) {
      const updated = await db.query<StudentRow>(
        `UPDATE students
         SET google_sub = COALESCE(google_sub, $1),
             display_name = COALESCE($2, display_name),
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, email, username, display_name, admission_batch, degree_type,
                   primary_branch_code, secondary_branch_code, effective_programme_code,
                   current_semester, onboarding_completed, timetable_visibility, share_drafts`,
        [params.googleSub ?? null, cleanName, row.id],
      );
      return mapStudentRowToPrivateProfile(updated.rows[0]);
    }
    return mapStudentRowToPrivateProfile(row);
  }

  const id = crypto.randomUUID();
  const inserted = await db.query<StudentRow>(
    `INSERT INTO students
       (id, email, google_sub, username, display_name, admission_batch, timetable_visibility, share_drafts, onboarding_completed)
     VALUES ($1, $2, $3, $4, $5, $6, 'followers', FALSE, FALSE)
     RETURNING id, email, username, display_name, admission_batch, degree_type,
               primary_branch_code, secondary_branch_code, effective_programme_code,
               current_semester, onboarding_completed, timetable_visibility, share_drafts`,
    [
      id,
      parsed.normalizedEmail,
      params.googleSub ?? null,
      parsed.username,
      cleanName,
      parsed.admissionBatch,
    ],
  );

  return mapStudentRowToPrivateProfile(inserted.rows[0]);
}

export async function resolveEffectiveProgrammeCode(
  db: DbPool,
  degreeType: DegreeType,
  primaryBranchCode: string,
  secondaryBranchCode?: string | null,
): Promise<{
  primaryBranchCode: string;
  secondaryBranchCode: string | null;
  effectiveProgrammeCode: string;
}> {
  const primRes = await db.query<{ code: string; degree_kind: string }>(
    'SELECT code, degree_kind FROM programmes WHERE code = $1',
    [primaryBranchCode],
  );
  if (primRes.rows.length === 0) {
    throw new AppError(400, 'INVALID_BRANCH', `Unknown branch code: ${primaryBranchCode}`);
  }

  if (degreeType === 'single') {
    if (primRes.rows[0].degree_kind !== 'single') {
      throw new AppError(
        400,
        'INVALID_BRANCH_FOR_DEGREE',
        'Select a valid single-degree programme.',
      );
    }
    return {
      primaryBranchCode,
      secondaryBranchCode: null,
      effectiveProgrammeCode: primaryBranchCode,
    };
  }

  // Dual degree or awaiting second-degree allocation: primary branch must be an M.Sc. (B-series) single degree
  if (!primaryBranchCode.startsWith('B') || primRes.rows[0].degree_kind !== 'single') {
    throw new AppError(
      400,
      'INVALID_PRIMARY_MSC_BRANCH',
      'Dual-degree and awaiting-allocation students must choose their M.Sc. primary branch (B1–B5, B7).',
    );
  }

  if (degreeType === 'awaiting_dual') {
    return {
      primaryBranchCode,
      secondaryBranchCode: null,
      effectiveProgrammeCode: primaryBranchCode,
    };
  }

  if (!secondaryBranchCode) {
    throw new AppError(
      400,
      'SECONDARY_BRANCH_REQUIRED',
      'Secondary B.E. branch is required for allocated dual-degree students.',
    );
  }

  const combinedCode = `${primaryBranchCode}${secondaryBranchCode}`;
  const combRes = await db.query<{ code: string }>(
    `SELECT code FROM programmes WHERE code = $1 AND degree_kind = 'dual'`,
    [combinedCode],
  );
  if (combRes.rows.length === 0) {
    throw new AppError(
      400,
      'INVALID_DUAL_COMBINATION',
      `Dual-degree combination ${combinedCode} is not listed in branches.json.`,
    );
  }

  return {
    primaryBranchCode,
    secondaryBranchCode,
    effectiveProgrammeCode: combinedCode,
  };
}
