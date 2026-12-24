import { analyzeTimetable } from '@coursekit/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbPool } from '../db/client.js';
import { AppError, requireStudent } from '../services/auth.js';
import type { CatalogueCache } from '../services/catalogueCache.js';
import {
  followStudentByUsername,
  getAuthorizedFriendPresence,
  getMyFollowingAndCounts,
  getSharedTimetablesForViewer,
  searchStudentsByUsername,
  unfollowStudentByUsername,
} from '../services/social.js';

const SearchQuerySchema = z.object({
  q: z.string().max(64).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export async function registerSocialRoutes(
  app: FastifyInstance,
  db: DbPool,
  config: AppConfig,
  catalogueCache: CatalogueCache,
): Promise<void> {
  app.get('/api/social/me', async (request) => {
    const student = await requireStudent(db, request, config);
    return getMyFollowingAndCounts(db, student.id);
  });

  app.get('/api/social/section-presence', async (request) => {
    const student = await requireStudent(db, request, config);
    const cached = await catalogueCache.getActive(db);
    if (!cached) {
      return { bySection: {}, byOffering: {} };
    }
    return getAuthorizedFriendPresence(db, student.id, cached.response.semester.id);
  });

  app.get(
    '/api/social/search',
    {
      config: {
        rateLimit: {
          max: 90,
          timeWindow: '1 minute',
        },
      },
    },
    async (request) => {
      const student = await requireStudent(db, request, config);
      const q = SearchQuerySchema.parse(request.query);
      const results = await searchStudentsByUsername(db, student.id, q.q, q.limit);
      return { results };
    },
  );

  app.post('/api/social/follow/:username', async (request) => {
    const student = await requireStudent(db, request, config);
    const { username } = request.params as { username: string };
    const profile = await followStudentByUsername(db, student.id, username);
    return { student: profile };
  });

  app.delete('/api/social/follow/:username', async (request) => {
    const student = await requireStudent(db, request, config);
    const { username } = request.params as { username: string };
    const profile = await unfollowStudentByUsername(db, student.id, username);
    return { student: profile };
  });

  app.get('/api/social/students/:username/timetables', async (request) => {
    const student = await requireStudent(db, request, config);
    const { username } = request.params as { username: string };
    const cached = await catalogueCache.getActive(db);
    if (!cached) {
      throw new AppError(404, 'NO_ACTIVE_SEMESTER', 'No active semester catalogue found.');
    }

    const shared = await getSharedTimetablesForViewer(
      db,
      student.id,
      username,
      cached.response.semester.id,
    );

    const enrichedTimetables = shared.timetables.map((tt) => ({
      timetable: tt,
      analysis: analyzeTimetable(tt.selections, cached.byOfferingId),
    }));

    return {
      student: shared.student,
      shareDrafts: shared.shareDrafts,
      timetables: enrichedTimetables,
    };
  });
}
