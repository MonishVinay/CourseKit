import {
  analyzeTimetable,
  suggestCourseReplacements,
  suggestRegistrationAdjustments,
} from '@coursekit/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbPool } from '../db/client.js';
import { AppError, requireStudent } from '../services/auth.js';
import type { CatalogueCache } from '../services/catalogueCache.js';
import { getAuthorizedFriendPresence } from '../services/social.js';
import {
  createTimetable,
  deleteTimetable,
  duplicateTimetable,
  ensureDefaultTimetable,
  getTimetableDetailForOwner,
  replaceExtraCourses,
  replaceTimetableSelections,
  startRegistrationFromDraft,
  updateSectionRegistrationFlags,
  updateTimetableMeta,
} from '../services/timetables.js';

const CreateTimetableSchema = z.object({
  name: z.string().min(1).max(80),
  makeMain: z.boolean().optional(),
});

const UpdateMetaSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  isMain: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

const DuplicateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
});

const ReplaceSelectionsSchema = z.object({
  selections: z.array(
    z.object({
      offeringId: z.number().int().positive(),
      sectionId: z.number().int().positive(),
    }),
  ),
  expectedVersion: z.number().int().positive().optional(),
  preserveConfirmedRegistrations: z.boolean().optional(),
});

const ReplaceExtrasSchema = z.object({
  extras: z.array(
    z.object({
      offeringId: z.number().int().positive(),
      note: z.string().max(240).nullable().optional(),
    }),
  ),
  expectedVersion: z.number().int().positive().optional(),
});

const StartRegistrationSchema = z.object({
  sourceDraftId: z.string().uuid(),
  name: z.string().min(1).max(80).optional(),
});

const UpdateRegistrationsSchema = z.object({
  updates: z
    .array(
      z.object({
        sectionId: z.number().int().positive(),
        isRegistered: z.boolean(),
      }),
    )
    .min(1),
  expectedVersion: z.number().int().positive().optional(),
});

const SuggestAdjustmentsSchema = z.object({
  unavailableSectionIds: z.array(z.number().int().positive()).min(1),
});

const SuggestCourseReplacementSchema = z.object({
  unavailableOfferingId: z.number().int().positive(),
});

export async function registerTimetableRoutes(
  app: FastifyInstance,
  db: DbPool,
  config: AppConfig,
  catalogueCache: CatalogueCache,
): Promise<void> {
  const getActiveSemesterId = async (): Promise<{
    semesterId: number;
    byOfferingId: Map<number, import('@coursekit/shared').CatalogueCourse>;
  }> => {
    const cached = await catalogueCache.getActive(db);
    if (!cached) {
      throw new AppError(404, 'NO_ACTIVE_SEMESTER', 'No active semester catalogue found.');
    }
    return { semesterId: cached.response.semester.id, byOfferingId: cached.byOfferingId };
  };

  app.get('/api/timetables', async (request) => {
    const student = await requireStudent(db, request, config);
    const { semesterId } = await getActiveSemesterId();
    const timetables = await ensureDefaultTimetable(db, student.id, semesterId);
    return { timetables };
  });

  app.post('/api/timetables', async (request, reply) => {
    const student = await requireStudent(db, request, config);
    const { semesterId, byOfferingId } = await getActiveSemesterId();
    const body = CreateTimetableSchema.parse(request.body);
    const timetable = await createTimetable(db, student.id, semesterId, body);
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return reply.status(201).send({ timetable, analysis });
  });

  app.get('/api/timetables/:id', async (request) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const timetable = await getTimetableDetailForOwner(db, id, student.id);
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return { timetable, analysis };
  });

  app.patch('/api/timetables/:id', async (request) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = UpdateMetaSchema.parse(request.body);
    const timetable = await updateTimetableMeta(db, student.id, id, body);
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return { timetable, analysis };
  });

  app.post('/api/timetables/:id/duplicate', async (request, reply) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = DuplicateSchema.parse(request.body ?? {});
    const timetable = await duplicateTimetable(db, student.id, id, body.name);
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return reply.status(201).send({ timetable, analysis });
  });

  app.delete('/api/timetables/:id', async (request) => {
    const student = await requireStudent(db, request, config);
    const { id } = request.params as { id: string };
    await deleteTimetable(db, student.id, id);
    return { ok: true };
  });

  app.put('/api/timetables/:id/sections', async (request) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = ReplaceSelectionsSchema.parse(request.body);
    const timetable = await replaceTimetableSelections(db, student.id, id, body.selections, {
      expectedVersion: body.expectedVersion,
      preserveConfirmedRegistrations: body.preserveConfirmedRegistrations,
    });
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return { timetable, analysis };
  });

  app.put('/api/timetables/:id/extras', async (request) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = ReplaceExtrasSchema.parse(request.body);
    const timetable = await replaceExtraCourses(
      db,
      student.id,
      id,
      body.extras,
      body.expectedVersion,
    );
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return { timetable, analysis };
  });

  app.post('/api/timetables/start-registration', async (request, reply) => {
    const student = await requireStudent(db, request, config);
    const { semesterId, byOfferingId } = await getActiveSemesterId();
    const body = StartRegistrationSchema.parse(request.body);
    const timetable = await startRegistrationFromDraft(
      db,
      student.id,
      semesterId,
      body.sourceDraftId,
      body.name,
    );
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return reply.status(201).send({ timetable, analysis });
  });

  app.patch('/api/timetables/:id/registrations', async (request) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = UpdateRegistrationsSchema.parse(request.body);
    const timetable = await updateSectionRegistrationFlags(
      db,
      student.id,
      id,
      body.updates,
      body.expectedVersion,
    );
    const analysis = analyzeTimetable(timetable.selections, byOfferingId);
    return { timetable, analysis };
  });

  app.post('/api/timetables/:id/suggest-adjustments', async (request) => {
    const student = await requireStudent(db, request, config);
    const { byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = SuggestAdjustmentsSchema.parse(request.body);
    const timetable = await getTimetableDetailForOwner(db, id, student.id);

    const suggestions = suggestRegistrationAdjustments({
      currentSelections: timetable.selections,
      unavailableSectionIds: body.unavailableSectionIds,
      catalogueByOfferingId: byOfferingId,
    });

    return { suggestions };
  });

  app.post('/api/timetables/:id/suggest-course-replacements', async (request) => {
    const student = await requireStudent(db, request, config);
    const { semesterId, byOfferingId } = await getActiveSemesterId();
    const { id } = request.params as { id: string };
    const body = SuggestCourseReplacementSchema.parse(request.body);
    const [timetable, presence] = await Promise.all([
      getTimetableDetailForOwner(db, id, student.id),
      getAuthorizedFriendPresence(db, student.id, semesterId),
    ]);

    const result = suggestCourseReplacements({
      currentSelections: timetable.selections,
      unavailableOfferingId: body.unavailableOfferingId,
      extraOfferingIds: timetable.extras.map((e) => e.offeringId),
      friendPresenceByOffering: presence.byOffering,
      friendPresenceBySection: presence.bySection,
      catalogueByOfferingId: byOfferingId,
    });

    return { result };
  });
}
