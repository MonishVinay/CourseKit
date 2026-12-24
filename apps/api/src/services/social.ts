import type {
  FriendPresenceCount,
  RelationshipState,
  SectionPresenceResponse,
  StudentSocialSummary,
  TimetableDetail,
  TimetableVisibility,
} from '@coursekit/shared';
import type { DbPool } from '../db/client.js';
import { AppError } from './auth.js';
import { loadTimetableChildren } from './timetables.js';

function computeRelationship(viewerFollows: boolean, targetFollows: boolean): RelationshipState {
  if (viewerFollows && targetFollows) return 'mutual';
  if (viewerFollows) return 'following';
  if (targetFollows) return 'followed_by';
  return 'none';
}

function escapeLikePattern(value: string): string {
  return value.replace(/[!%_]/g, '!$&');
}

export async function searchStudentsByUsername(
  db: DbPool,
  viewerId: string,
  query: string,
  limit = 25,
): Promise<StudentSocialSummary[]> {
  const clean = query.trim().replace(/\s+/g, ' ').toLowerCase();
  const safeLimit = Math.min(Math.max(1, limit), 50);
  const likePattern = `%${escapeLikePattern(clean)}%`;

  const res = await db.query<{
    id: string;
    username: string;
    display_name: string | null;
    viewer_follows: boolean;
    target_follows: boolean;
    followers_count: string | number;
    following_count: string | number;
  }>(
    `SELECT st.id,
            st.username,
            st.display_name,
            EXISTS (
              SELECT 1 FROM follows f1 WHERE f1.follower_id = $1 AND f1.following_id = st.id
            ) AS viewer_follows,
            EXISTS (
              SELECT 1 FROM follows f2 WHERE f2.follower_id = st.id AND f2.following_id = $1
            ) AS target_follows,
            (SELECT COUNT(*) FROM follows f3 WHERE f3.following_id = st.id) AS followers_count,
            (SELECT COUNT(*) FROM follows f4 WHERE f4.follower_id = st.id) AS following_count
     FROM students st
     WHERE st.id <> $1
       AND (
         $2 = ''
         OR LOWER(st.username) LIKE $3 ESCAPE '!'
         OR LOWER(SPLIT_PART(st.username, '-', 2)) LIKE $3 ESCAPE '!'
         OR LOWER(COALESCE(st.display_name, '')) LIKE $3 ESCAPE '!'
       )
     ORDER BY
       EXISTS (SELECT 1 FROM follows f1 WHERE f1.follower_id = $1 AND f1.following_id = st.id) DESC,
       (
         $2 <> ''
         AND (
           LOWER(st.username) = $2
           OR LOWER(SPLIT_PART(st.username, '-', 2)) = $2
           OR LOWER(COALESCE(st.display_name, '')) = $2
         )
       ) DESC,
       st.username ASC
     LIMIT $4`,
    [viewerId, clean, likePattern, safeLimit],
  );

  return res.rows.map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name ?? null,
    relationship: computeRelationship(r.viewer_follows, r.target_follows),
    followersCount: Number(r.followers_count),
    followingCount: Number(r.following_count),
  }));
}

export async function getMyFollowingAndCounts(
  db: DbPool,
  studentId: string,
): Promise<{
  followersCount: number;
  followingCount: number;
  following: StudentSocialSummary[];
}> {
  const countsRes = await db.query<{
    followers_count: string | number;
    following_count: string | number;
  }>(
    `SELECT
       (SELECT COUNT(*) FROM follows WHERE following_id = $1) AS followers_count,
       (SELECT COUNT(*) FROM follows WHERE follower_id = $1) AS following_count`,
    [studentId],
  );

  // Student's own list of who they follow (never exposes other students' lists!)
  const listRes = await db.query<{
    id: string;
    username: string;
    display_name: string | null;
    target_follows: boolean;
    followers_count: string | number;
    following_count: string | number;
  }>(
    `SELECT st.id,
            st.username,
            st.display_name,
            EXISTS (
              SELECT 1 FROM follows f2 WHERE f2.follower_id = st.id AND f2.following_id = $1
            ) AS target_follows,
            (SELECT COUNT(*) FROM follows f3 WHERE f3.following_id = st.id) AS followers_count,
            (SELECT COUNT(*) FROM follows f4 WHERE f4.follower_id = st.id) AS following_count
     FROM follows f
     JOIN students st ON st.id = f.following_id
     WHERE f.follower_id = $1
     ORDER BY st.username ASC`,
    [studentId],
  );

  return {
    followersCount: Number(countsRes.rows[0]?.followers_count ?? 0),
    followingCount: Number(countsRes.rows[0]?.following_count ?? 0),
    following: listRes.rows.map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name ?? null,
      relationship: r.target_follows ? 'mutual' : 'following',
      followersCount: Number(r.followers_count),
      followingCount: Number(r.following_count),
    })),
  };
}

export async function followStudentByUsername(
  db: DbPool,
  followerId: string,
  targetUsername: string,
): Promise<StudentSocialSummary> {
  const targetRes = await db.query<{ id: string; username: string }>(
    `SELECT id, username FROM students WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [targetUsername.trim()],
  );
  if (targetRes.rows.length === 0) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student username not found.');
  }
  const target = targetRes.rows[0];
  if (target.id === followerId) {
    throw new AppError(400, 'CANNOT_FOLLOW_SELF', 'You cannot follow yourself.');
  }

  await db.query(
    `INSERT INTO follows (follower_id, following_id)
     VALUES ($1, $2)
     ON CONFLICT (follower_id, following_id) DO NOTHING`,
    [followerId, target.id],
  );

  return getSingleStudentSocialSummary(db, followerId, target.id);
}

export async function unfollowStudentByUsername(
  db: DbPool,
  followerId: string,
  targetUsername: string,
): Promise<StudentSocialSummary> {
  const targetRes = await db.query<{ id: string; username: string }>(
    `SELECT id, username FROM students WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [targetUsername.trim()],
  );
  if (targetRes.rows.length === 0) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student username not found.');
  }
  const target = targetRes.rows[0];

  await db.query(`DELETE FROM follows WHERE follower_id = $1 AND following_id = $2`, [
    followerId,
    target.id,
  ]);

  return getSingleStudentSocialSummary(db, followerId, target.id);
}

async function getSingleStudentSocialSummary(
  db: DbPool,
  viewerId: string,
  targetId: string,
): Promise<StudentSocialSummary> {
  const res = await db.query<{
    id: string;
    username: string;
    display_name: string | null;
    viewer_follows: boolean;
    target_follows: boolean;
    followers_count: string | number;
    following_count: string | number;
  }>(
    `SELECT st.id,
            st.username,
            st.display_name,
            EXISTS (SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = st.id) AS viewer_follows,
            EXISTS (SELECT 1 FROM follows WHERE follower_id = st.id AND following_id = $1) AS target_follows,
            (SELECT COUNT(*) FROM follows WHERE following_id = st.id) AS followers_count,
            (SELECT COUNT(*) FROM follows WHERE follower_id = st.id) AS following_count
     FROM students st
     WHERE st.id = $2`,
    [viewerId, targetId],
  );

  const r = res.rows[0];
  return {
    id: r.id,
    username: r.username,
    displayName: r.display_name ?? null,
    relationship: computeRelationship(r.viewer_follows, r.target_follows),
    followersCount: Number(r.followers_count),
    followingCount: Number(r.following_count),
  };
}

export async function getSharedTimetablesForViewer(
  db: DbPool,
  viewerId: string,
  targetUsername: string,
  semesterId: number,
): Promise<{
  student: StudentSocialSummary;
  shareDrafts: boolean;
  timetables: TimetableDetail[];
}> {
  const targetRes = await db.query<{
    id: string;
    username: string;
    timetable_visibility: TimetableVisibility;
    share_drafts: boolean;
  }>(
    `SELECT id, username, timetable_visibility, share_drafts
     FROM students
     WHERE LOWER(username) = LOWER($1)
     LIMIT 1`,
    [targetUsername.trim()],
  );

  if (targetRes.rows.length === 0) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }
  const target = targetRes.rows[0];
  const summary = await getSingleStudentSocialSummary(db, viewerId, target.id);

  // Enforce backend privacy authorization strictly on every read
  if (target.id !== viewerId) {
    if (target.timetable_visibility === 'nobody') {
      throw new AppError(
        403,
        'TIMETABLE_PRIVATE',
        `${target.username} has set their timetables to private (no one).`,
      );
    }
    if (target.timetable_visibility === 'followers') {
      const follows = summary.relationship === 'following' || summary.relationship === 'mutual';
      if (!follows) {
        throw new AppError(
          403,
          'FOLLOWERS_ONLY',
          `You must follow ${target.username} to view their timetable.`,
        );
      }
    }
    if (target.timetable_visibility === 'mutuals') {
      if (summary.relationship !== 'mutual') {
        throw new AppError(
          403,
          'MUTUALS_ONLY',
          `Only mutual followers can view ${target.username}'s timetable.`,
        );
      }
    }
  }

  const ttRes = await db.query<{
    id: string;
    student_id: string;
    semester_id: number;
    name: string;
    is_main: boolean;
    is_registration_copy: boolean;
    source_draft_id: string | null;
    version: number;
    created_at: string;
    updated_at: string;
    course_count: number;
    section_count: number;
    registered_section_count: number;
    extra_count: number;
  }>(
    `SELECT t.id, t.student_id, t.semester_id, t.name, t.is_main, t.is_registration_copy,
            t.source_draft_id, t.version, t.created_at, t.updated_at,
            0 AS course_count, 0 AS section_count, 0 AS registered_section_count, 0 AS extra_count
     FROM timetables t
     WHERE t.student_id = $1
       AND t.semester_id = $2
       AND ($3 = TRUE OR t.is_main = TRUE)
     ORDER BY t.is_main DESC, t.updated_at DESC`,
    [target.id, semesterId, target.id === viewerId || target.share_drafts],
  );

  const timetables: TimetableDetail[] = [];
  for (const row of ttRes.rows) {
    timetables.push(await loadTimetableChildren(db, row));
  }

  return {
    student: summary,
    shareDrafts: target.share_drafts,
    timetables,
  };
}

/**
 * Computes per-section and per-course friend/mutual counts and 5-char name/username hints
 * strictly across followed classmates whose privacy settings authorize `viewerId` to view
 * their main timetable. Never leaks private (`nobody`) or unauthorized mutual-only users.
 */
export async function getAuthorizedFriendPresence(
  db: DbPool,
  viewerId: string,
  semesterId: number,
): Promise<SectionPresenceResponse> {
  const res = await db.query<{
    friend_id: string;
    username: string;
    display_name: string | null;
    is_mutual: boolean;
    offering_id: number;
    section_id: number;
  }>(
    `SELECT st.id AS friend_id,
            st.username,
            st.display_name,
            EXISTS (
              SELECT 1 FROM follows f2 WHERE f2.follower_id = st.id AND f2.following_id = $1
            ) AS is_mutual,
            ts.offering_id,
            ts.section_id
     FROM follows f1
     JOIN students st ON st.id = f1.following_id
     JOIN timetables t ON t.student_id = st.id AND t.semester_id = $2 AND t.is_main = TRUE
     JOIN timetable_sections ts ON ts.timetable_id = t.id
     WHERE f1.follower_id = $1
       AND (
         st.timetable_visibility = 'followers'
         OR (
           st.timetable_visibility = 'mutuals'
           AND EXISTS (
             SELECT 1 FROM follows f2 WHERE f2.follower_id = st.id AND f2.following_id = $1
           )
         )
       )`,
    [viewerId, semesterId],
  );

  const secFriends = new Map<number, Map<string, { isMutual: boolean; hint: string }>>();
  const offFriends = new Map<number, Map<string, { isMutual: boolean; hint: string }>>();

  for (const row of res.rows) {
    const rawLabel = (row.display_name?.trim() || row.username).slice(0, 5);

    let sMap = secFriends.get(row.section_id);
    if (!sMap) {
      sMap = new Map();
      secFriends.set(row.section_id, sMap);
    }
    sMap.set(row.friend_id, { isMutual: row.is_mutual, hint: rawLabel });

    let oMap = offFriends.get(row.offering_id);
    if (!oMap) {
      oMap = new Map();
      offFriends.set(row.offering_id, oMap);
    }
    oMap.set(row.friend_id, { isMutual: row.is_mutual, hint: rawLabel });
  }

  const toRecord = (
    source: Map<number, Map<string, { isMutual: boolean; hint: string }>>,
  ): Record<number, FriendPresenceCount> => {
    const out: Record<number, FriendPresenceCount> = {};
    for (const [key, map] of source.entries()) {
      let mutualsCount = 0;
      const hints: string[] = [];
      for (const info of map.values()) {
        if (info.isMutual) mutualsCount++;
        hints.push(info.hint);
      }
      out[key] = {
        friendsCount: map.size,
        mutualsCount,
        hints: hints.sort((a, b) => a.localeCompare(b)),
      };
    }
    return out;
  };

  return {
    bySection: toRecord(secFriends),
    byOffering: toRecord(offFriends),
  };
}
