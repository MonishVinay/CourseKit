import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbPool } from '../db/client.js';
import { importCatalogueFromBuffer } from '../importers/catalogue.js';
import { AppError, requireStudent } from '../services/auth.js';
import type { CatalogueCache } from '../services/catalogueCache.js';
import { discoverMandatoryCourses, listAllProgrammes } from '../services/curriculum.js';

const MandatoryQuerySchema = z.object({
  programmeCode: z.string().min(1),
  admissionBatch: z.coerce.number().int().min(2000).max(2100).optional(),
  semesterLabel: z.string().min(1).optional(),
});

export async function registerCatalogueRoutes(
  app: FastifyInstance,
  db: DbPool,
  config: AppConfig,
  catalogueCache: CatalogueCache,
): Promise<void> {
  app.get('/api/catalogue', async (request, reply) => {
    const cached = await catalogueCache.getActive(db);
    if (!cached) {
      throw new AppError(404, 'NO_ACTIVE_SEMESTER', 'No active semester catalogue imported yet.');
    }

    const ifNoneMatch = request.headers['if-none-match'];
    reply.header('ETag', cached.etag);
    reply.header('Cache-Control', 'public, max-age=120, must-revalidate');

    if (ifNoneMatch && ifNoneMatch === cached.etag) {
      return reply.status(304).send();
    }

    return cached.response;
  });

  app.get('/api/programmes', async (_request, reply) => {
    const programmes = await listAllProgrammes(db);
    reply.header('Cache-Control', 'public, max-age=300');
    return { programmes };
  });

  app.get('/api/curriculum/mandatory', async (request) => {
    const q = MandatoryQuerySchema.parse(request.query);
    return discoverMandatoryCourses(db, catalogueCache, {
      programmeCode: q.programmeCode,
      admissionBatch: q.admissionBatch ?? null,
      semesterLabel: q.semesterLabel ?? null,
    });
  });

  app.get('/api/curriculum/my-recommendations', async (request) => {
    const student = await requireStudent(db, request, config);
    if (!student.effectiveProgrammeCode || !student.currentSemester) {
      return {
        programmeCode: null,
        admissionBatch: student.admissionBatch,
        semesterLabel: null,
        hasVerifiedBatchCurriculum: false,
        notice: 'Complete your academic profile to receive mandatory course recommendations.',
        requirements: [],
      };
    }

    const result = await discoverMandatoryCourses(db, catalogueCache, {
      programmeCode: student.effectiveProgrammeCode,
      admissionBatch: student.admissionBatch,
      semesterLabel: student.currentSemester,
    });

    if (student.degreeType === 'awaiting_dual') {
      return {
        ...result,
        notice: `${result.notice} Showing M.Sc. (${student.primaryBranchCode}) requirements while awaiting second-degree allocation.`,
      };
    }

    return result;
  });

  // Repeatable HTTP catalogue importer guarded by admin key
  app.post('/api/admin/import-catalogue', async (request) => {
    if (!config.adminImportKey) {
      throw new AppError(403, 'IMPORT_DISABLED', 'HTTP catalogue import is disabled.');
    }
    const headerKey = request.headers['x-admin-import-key'];
    if (typeof headerKey !== 'string' || headerKey !== config.adminImportKey) {
      throw new AppError(403, 'INVALID_ADMIN_KEY', 'Invalid admin import key.');
    }

    let buf: Buffer;
    let filename = 'uploaded-catalogue.json';

    if (request.isMultipart()) {
      const file = await request.file();
      if (!file) {
        throw new AppError(400, 'MISSING_FILE', 'Upload a .json or .zip catalogue file.');
      }
      filename = file.filename || filename;
      buf = await file.toBuffer();
    } else {
      buf = Buffer.from(JSON.stringify(request.body), 'utf8');
    }

    const result = await importCatalogueFromBuffer(db, buf, filename, { setActive: true });
    catalogueCache.invalidate();
    return result;
  });
}
