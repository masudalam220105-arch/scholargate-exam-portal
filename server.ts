import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import {
  getSectionConfigs,
  isOptionalSectionId,
  normalizeAdmissionNumber,
  redactReviewItemsForStudent,
  redactSubmissionForStudent,
} from './src/lib/examRules.ts';
import type { QuestionRecord } from './src/lib/types.ts';
import {
  buildExamQuestionsPayload,
  buildQuestionReview,
  computeRemainingSeconds,
  sanitizeAnswersInput,
} from './src/server/examDomain.ts';
import { isVercelRuntime } from './src/server/firestoreAdmin.ts';
import {
  advanceSectionTx,
  changeAdminPasscodeTx,
  claimAdminPasscodeTx,
  createBulkAccessCodesTx,
  createQuestionTx,
  createSingleAccessCodeTx,
  deleteAccessCodeTx,
  deleteQuestionTx,
  deleteSubmissionTx,
  isValidSectionId,
  saveProgressTx,
  startExamTx,
  submitExamTx,
  updateAccessCodeTx,
  updateQuestionTx,
  updateSettingsTx,
} from './src/server/firestoreTransactions.ts';
import { buildSeedQuestions } from './src/server/seedQuestions.ts';
import {
  fetchAdminAuthHashFromFirestore,
  fetchPortalPublicInfoFromFirestore,
  findCodeAndContextForLogin,
  FirestoreUnavailableError,
  hashPasscode,
  initDbStore,
  isProductionOrVercelRuntime,
  refreshFirestoreState,
  replaceQuestionsInFirestore,
  resolveSessionSecret,
  runFirestoreTx,
  signSessionToken,
  verifyEnvPasscode,
  verifyPasscodeHash,
  verifySessionToken,
} from './src/server/store.ts';

dotenv.config({ quiet: true });

const PORT = Number(process.env.PORT || 3000);

export interface ExpressAppOptions {
  attachStaticFallback?: boolean;
  attachViteDev?: boolean;
}

type AsyncRouteHandler = (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) => Promise<void> | void;

function asyncHandler(fn: AsyncRouteHandler): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function verifyActiveAdminPasscode(
  adminPasscodeHash: string | null,
  candidate: string,
): boolean | null {
  if (adminPasscodeHash) {
    return verifyPasscodeHash(candidate, adminPasscodeHash);
  }
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    return verifyEnvPasscode(candidate, envPasscode);
  }
  return null;
}

function getBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'admin') {
    res.status(401).json({ error: 'Invalid or expired admin session.' });
    return;
  }
  next();
}

interface StudentAuthedRequest extends express.Request {
  studentCodeId?: string;
}

function requireStudent(
  req: StudentAuthedRequest,
  res: express.Response,
  next: express.NextFunction,
): void {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Student login required.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.role !== 'student') {
    res.status(401).json({ error: 'Invalid or expired student session.' });
    return;
  }
  req.studentCodeId = payload.sub;
  next();
}

export async function createExpressApp(
  options: ExpressAppOptions = {},
): Promise<express.Express> {
  // Validate required production SESSION_SECRET up front; never fall back to ephemeral secrets in production/Vercel.
  resolveSessionSecret();

  if (!isProductionOrVercelRuntime()) {
    await initDbStore();
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  // Public portal info (settings + section summary, never secrets or answer keys)
  app.get(
    '/api/public/portal-info',
    asyncHandler(async (_req, res) => {
      const { settings, countsBySection } = await fetchPortalPublicInfoFromFirestore();
      res.json({
        settings,
        sectionConfigs: getSectionConfigs(settings),
        countsBySection,
      });
    }),
  );

  // --- ADMIN AUTH ---
  app.get(
    '/api/admin/auth-status',
    asyncHandler(async (_req, res) => {
      const adminPasscodeHash = await fetchAdminAuthHashFromFirestore();
      const envPasscode = getEnvAdminPasscode();
      res.json({
        configured: Boolean(adminPasscodeHash || envPasscode),
        envControlled: false,
      });
    }),
  );

  app.post(
    '/api/admin/claim',
    asyncHandler(async (req, res) => {
      const envPasscode = getEnvAdminPasscode();
      if (envPasscode) {
        res.status(409).json({ error: 'Admin passcode is managed by environment configuration.' });
        return;
      }
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (passcode.length < 6 || passcode.length > 128) {
        res.status(400).json({ error: 'Admin passcode must be between 6 and 128 characters.' });
        return;
      }

      const result = await runFirestoreTx((runTx) =>
        claimAdminPasscodeTx(runTx, {
          passcodeHash: hashPasscode(passcode),
          nowIso: new Date().toISOString(),
        }),
      );

      if (result.conflict) {
        res.status(409).json({ error: 'Admin access has already been claimed. Please sign in.' });
        return;
      }

      const token = signSessionToken({ role: 'admin', sub: 'admin' });
      res.json({ token });
    }),
  );

  app.post(
    '/api/admin/login',
    asyncHandler(async (req, res) => {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      if (!passcode) {
        res.status(400).json({ error: 'Passcode is required.' });
        return;
      }

      const adminPasscodeHash = await fetchAdminAuthHashFromFirestore();
      const valid = verifyActiveAdminPasscode(adminPasscodeHash, passcode);

      if (valid === null) {
        res.status(409).json({ error: 'Admin access has not been claimed yet.' });
        return;
      }

      if (!valid) {
        res.status(401).json({ error: 'Incorrect admin passcode.' });
        return;
      }

      const token = signSessionToken({ role: 'admin', sub: 'admin' });
      res.json({ token });
    }),
  );

  // --- ADMIN PROTECTED ROUTES ---
  app.get(
    '/api/admin/dashboard',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await refreshFirestoreState({ refreshQuestions: true });
      const codeById = new Map(db.accessCodes.map((c) => [c.id, c]));
      const enrichedSubmissions = db.submissions.map((sub) => ({
        ...sub,
        reviewItems:
          Array.isArray(sub.reviewItems) && sub.reviewItems.length > 0
            ? sub.reviewItems
            : buildQuestionReview(db.questions, codeById.get(sub.codeId), sub),
      }));
      res.json({
        settings: db.settings,
        sectionConfigs: getSectionConfigs(db.settings),
        questions: db.questions,
        accessCodes: db.accessCodes,
        submissions: enrichedSubmissions,
        envControlled: false,
      });
    }),
  );

  app.post(
    '/api/admin/access-codes',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const rawAdm = typeof req.body?.admissionNumber === 'string' ? req.body.admissionNumber : '';
      const admissionNumber = normalizeAdmissionNumber(rawAdm);
      const studentName =
        typeof req.body?.studentName === 'string' ? req.body.studentName.trim().slice(0, 80) : '';

      if (!admissionNumber || admissionNumber.length > 40) {
        res.status(400).json({ error: 'Enter a valid Admission Number (1-40 characters).' });
        return;
      }

      const created = await runFirestoreTx((runTx) =>
        createSingleAccessCodeTx(runTx, {
          admissionNumber,
          studentName,
          nowIso: new Date().toISOString(),
        }),
      );

      if ('error' in created) {
        res.status(409).json({ error: created.error });
        return;
      }
      res.status(201).json(created.record);
    }),
  );

  app.post(
    '/api/admin/access-codes/bulk',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const rawEntries = Array.isArray(req.body?.entries) ? req.body.entries : [];
      if (rawEntries.length === 0 || rawEntries.length > 200) {
        res.status(400).json({ error: 'Provide between 1 and 200 entries.' });
        return;
      }

      const sanitizedEntries = rawEntries.map((item: unknown) => {
        const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        return {
          admissionNumber: typeof rec.admissionNumber === 'string' ? rec.admissionNumber : '',
          studentName: typeof rec.studentName === 'string' ? rec.studentName : '',
        };
      });

      const result = await runFirestoreTx((runTx) =>
        createBulkAccessCodesTx(runTx, {
          entries: sanitizedEntries,
          nowIso: new Date().toISOString(),
        }),
      );

      res.status(201).json(result);
    }),
  );

  app.patch(
    '/api/admin/access-codes/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const action = req.body?.action;
      if (action !== 'revoke' && action !== 'reset' && action !== 'regenerate_code') {
        res.status(400).json({ error: 'Invalid access code action.' });
        return;
      }

      const updated = await runFirestoreTx((runTx) =>
        updateAccessCodeTx(runTx, {
          id,
          action,
          nowIso: new Date().toISOString(),
        }),
      );

      if (!updated) {
        res.status(404).json({ error: 'Access code record not found.' });
        return;
      }
      res.json(updated);
    }),
  );

  app.delete(
    '/api/admin/access-codes/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const removed = await runFirestoreTx((runTx) =>
        deleteAccessCodeTx(runTx, {
          id,
          nowIso: new Date().toISOString(),
        }),
      );
      if (!removed) {
        res.status(404).json({ error: 'Access code record not found.' });
        return;
      }
      res.json({ deleted: true });
    }),
  );

  // --- ADMIN QUESTIONS ---
  app.post(
    '/api/admin/questions',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const sectionId = req.body?.sectionId;
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const options = Array.isArray(req.body?.options) ? req.body.options : [];
      const correctIndex = req.body?.correctIndex;

      if (!isValidSectionId(sectionId)) {
        res.status(400).json({ error: 'Invalid section.' });
        return;
      }
      if (!prompt || prompt.length > 800) {
        res.status(400).json({ error: 'Question prompt must be 1-800 characters.' });
        return;
      }
      if (options.length !== 4 || options.some((o: unknown) => typeof o !== 'string' || !o.trim() || o.length > 300)) {
        res.status(400).json({ error: 'Provide 4 non-empty options (max 300 chars each).' });
        return;
      }
      if (![0, 1, 2, 3].includes(correctIndex)) {
        res.status(400).json({ error: 'Select a valid correct option (A-D).' });
        return;
      }

      const question: QuestionRecord = {
        id: `${sectionId}_${crypto.randomUUID().slice(0, 8)}`,
        sectionId,
        prompt,
        options: [options[0].trim(), options[1].trim(), options[2].trim(), options[3].trim()],
        correctIndex,
        createdAt: new Date().toISOString(),
      };

      await runFirestoreTx((runTx) => createQuestionTx(runTx, question));
      res.status(201).json(question);
    }),
  );

  app.post(
    '/api/admin/questions/bulk',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const sectionId = req.body?.sectionId;
      const replaceExisting = Boolean(req.body?.replaceExisting);
      const items = Array.isArray(req.body?.questions) ? req.body.questions : [];

      if (!isValidSectionId(sectionId)) {
        res.status(400).json({ error: 'Invalid section.' });
        return;
      }
      if (items.length === 0 || items.length > 200) {
        res.status(400).json({ error: 'Provide 1 to 200 valid questions.' });
        return;
      }

      const newQuestions: QuestionRecord[] = [];
      for (const item of items) {
        const prompt = typeof item?.prompt === 'string' ? item.prompt.trim() : '';
        const options = Array.isArray(item?.options) ? item.options : [];
        const correctIndex = item?.correctIndex;
        if (
          prompt &&
          prompt.length <= 800 &&
          options.length === 4 &&
          options.every((o: unknown) => typeof o === 'string' && o.trim() && o.length <= 300) &&
          [0, 1, 2, 3].includes(correctIndex)
        ) {
          newQuestions.push({
            id: `${sectionId}_${crypto.randomUUID().slice(0, 8)}`,
            sectionId,
            prompt,
            options: [options[0].trim(), options[1].trim(), options[2].trim(), options[3].trim()],
            correctIndex,
            createdAt: new Date().toISOString(),
          });
        }
      }

      if (newQuestions.length === 0) {
        res.status(400).json({ error: 'No valid questions found in import payload.' });
        return;
      }

      await replaceQuestionsInFirestore({
        sectionId,
        replaceExisting,
        newQuestions,
      });

      res.status(201).json({ importedCount: newQuestions.length, questions: newQuestions });
    }),
  );

  app.put(
    '/api/admin/questions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const options = Array.isArray(req.body?.options) ? req.body.options : [];
      const correctIndex = req.body?.correctIndex;

      if (!prompt || prompt.length > 800) {
        res.status(400).json({ error: 'Question prompt must be 1-800 characters.' });
        return;
      }
      if (options.length !== 4 || options.some((o: unknown) => typeof o !== 'string' || !o.trim() || o.length > 300)) {
        res.status(400).json({ error: 'Provide 4 non-empty options.' });
        return;
      }
      if (![0, 1, 2, 3].includes(correctIndex)) {
        res.status(400).json({ error: 'Invalid correct option.' });
        return;
      }

      const updated = await runFirestoreTx((runTx) =>
        updateQuestionTx(runTx, {
          id,
          prompt,
          options: [options[0].trim(), options[1].trim(), options[2].trim(), options[3].trim()],
          correctIndex,
        }),
      );

      if (!updated) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }
      res.json(updated);
    }),
  );

  app.delete(
    '/api/admin/questions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const deleted = await runFirestoreTx((runTx) => deleteQuestionTx(runTx, id));
      if (!deleted) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }
      res.json({ deleted: true });
    }),
  );

  app.post(
    '/api/admin/questions/reset-defaults',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const seeded = buildSeedQuestions();
      await replaceQuestionsInFirestore({
        replaceAll: true,
        newQuestions: seeded,
      });
      res.json({ questions: seeded });
    }),
  );

  // --- ADMIN SETTINGS & PASSCODE ---
  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const updated = await runFirestoreTx((runTx) => updateSettingsTx(runTx, body));
      res.json({ settings: updated, sectionConfigs: getSectionConfigs(updated) });
    }),
  );

  app.post(
    '/api/admin/change-passcode',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const currentPasscode =
        typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
      const newPasscode =
        typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';

      if (!currentPasscode) {
        res.status(400).json({ error: 'Enter your current admin password.' });
        return;
      }
      if (newPasscode.length < 6 || newPasscode.length > 128) {
        res.status(400).json({ error: 'New password must be 6-128 characters.' });
        return;
      }

      const outcome = await runFirestoreTx((runTx) =>
        changeAdminPasscodeTx(runTx, {
          currentPasscode,
          newPasscodeHash: hashPasscode(newPasscode),
          envPasscode: getEnvAdminPasscode(),
          verifyHash: verifyPasscodeHash,
          verifyEnv: verifyEnvPasscode,
          nowIso: new Date().toISOString(),
        }),
      );

      if (!outcome.ok) {
        res.status(401).json({ error: 'Current admin password is incorrect.' });
        return;
      }
      res.json({ updated: true });
    }),
  );

  app.delete(
    '/api/admin/submissions/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const removed = await runFirestoreTx((runTx) =>
        deleteSubmissionTx(runTx, {
          id,
          nowIso: new Date().toISOString(),
        }),
      );
      if (!removed) {
        res.status(404).json({ error: 'Submission not found.' });
        return;
      }
      res.json({ deleted: true });
    }),
  );

  // --- STUDENT PORTAL ROUTES ---
  app.post(
    '/api/student/login',
    asyncHandler(async (req, res) => {
      const admissionNumber = typeof req.body?.admissionNumber === 'string' ? req.body.admissionNumber : '';
      const accessCode = typeof req.body?.accessCode === 'string' ? req.body.accessCode : '';

      const { record, settings, questions, existingSubmission } = await findCodeAndContextForLogin(
        admissionNumber,
        accessCode,
      );

      if (!record) {
        res.status(401).json({ error: 'Invalid Admission Number or Access Code.' });
        return;
      }
      if (record.status === 'revoked') {
        res.status(403).json({ error: 'This access code has been revoked by the administrator.' });
        return;
      }

      if (record.status === 'submitted') {
        const showResults = settings.showInstantResults;
        const studentReview = showResults
          ? redactReviewItemsForStudent(buildQuestionReview(questions, record, existingSubmission))
          : [];
        res.json({
          status: 'submitted',
          codeId: record.id,
          settings,
          sectionConfigs: getSectionConfigs(settings),
          submission: showResults ? redactSubmissionForStudent(existingSubmission) : null,
          reviewItems: studentReview,
          student: {
            admissionNumber: record.admissionNumber,
            studentName: record.studentName,
          },
        });
        return;
      }

      // If in_progress and timer already expired, finalize atomically inside a Firestore transaction
      if (
        record.status === 'in_progress' &&
        computeRemainingSeconds(record, settings.durationMinutes) <= 0
      ) {
        const finalizedResult = await runFirestoreTx((runTx) =>
          submitExamTx(runTx, {
            codeId: record.id,
            fromExamWorkspace: false,
            nowIso: new Date().toISOString(),
          }),
        );
        if ('error' in finalizedResult) {
          res.status(finalizedResult.status).json({ error: finalizedResult.error });
          return;
        }
        res.json({
          status: 'submitted',
          codeId: record.id,
          settings,
          sectionConfigs: getSectionConfigs(settings),
          submission: finalizedResult.submission,
          reviewItems: finalizedResult.reviewItems,
          student: {
            admissionNumber: record.admissionNumber,
            studentName: record.studentName,
          },
        });
        return;
      }

      const token = signSessionToken({
        role: 'student',
        sub: record.id,
        admissionNumber: record.admissionNumber,
      });

      const examQuestions =
        record.status === 'in_progress' && record.chosenOptionalSection
          ? buildExamQuestionsPayload(questions, record)
          : null;

      res.json({
        status: record.status,
        codeId: record.id,
        token,
        settings,
        sectionConfigs: getSectionConfigs(settings),
        student: {
          admissionNumber: record.admissionNumber,
          studentName: record.studentName,
          chosenOptionalSection: record.chosenOptionalSection,
          examPhase:
            record.examPhase ?? (record.status === 'in_progress' ? 'optional' : null),
          startedAt: record.startedAt,
          remainingSeconds: computeRemainingSeconds(record, settings.durationMinutes),
          answers: record.answers,
          flaggedIds: record.flaggedIds,
        },
        examQuestions,
      });
    }),
  );

  app.post(
    '/api/student/start-exam',
    requireStudent,
    asyncHandler(async (req: StudentAuthedRequest, res) => {
      const optionalSection = typeof req.body?.optionalSection === 'string' ? req.body.optionalSection : '';
      if (!isOptionalSectionId(optionalSection)) {
        res.status(400).json({ error: 'Choose one optional track: Arduino Kit, AI Scientist, or Video Maker.' });
        return;
      }

      const codeId = req.studentCodeId!;
      const result = await runFirestoreTx((runTx) =>
        startExamTx(runTx, {
          codeId,
          optionalSection,
          nowIso: new Date().toISOString(),
        }),
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.json({
        settings: result.settings,
        sectionConfigs: result.sectionConfigs,
        student: {
          admissionNumber: result.record.admissionNumber,
          studentName: result.record.studentName,
          chosenOptionalSection: result.record.chosenOptionalSection,
          examPhase: result.record.examPhase,
          startedAt: result.record.startedAt,
          remainingSeconds: computeRemainingSeconds(result.record, result.settings.durationMinutes),
          answers: result.record.answers,
          flaggedIds: result.record.flaggedIds,
        },
        examQuestions: result.examQuestions,
      });
    }),
  );

  app.post(
    '/api/student/advance-section',
    requireStudent,
    asyncHandler(async (req: StudentAuthedRequest, res) => {
      const codeId = req.studentCodeId!;
      const rawAnswers = sanitizeAnswersInput(req.body?.answers);
      const rawFlags: string[] = Array.isArray(req.body?.flaggedIds)
        ? req.body.flaggedIds.filter((id: unknown): id is string => typeof id === 'string' && id.length <= 128)
        : [];

      const result = await runFirestoreTx((runTx) =>
        advanceSectionTx(runTx, {
          codeId,
          rawAnswers,
          rawFlags,
          nowIso: new Date().toISOString(),
        }),
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.json(result);
    }),
  );

  app.post(
    '/api/student/save-progress',
    requireStudent,
    asyncHandler(async (req: StudentAuthedRequest, res) => {
      const codeId = req.studentCodeId!;
      const rawAnswers = sanitizeAnswersInput(req.body?.answers);
      const rawFlags: string[] = Array.isArray(req.body?.flaggedIds)
        ? req.body.flaggedIds.filter((id: unknown): id is string => typeof id === 'string' && id.length <= 128)
        : [];

      const result = await runFirestoreTx((runTx) =>
        saveProgressTx(runTx, {
          codeId,
          rawAnswers,
          rawFlags,
          nowIso: new Date().toISOString(),
        }),
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.json(result);
    }),
  );

  app.post(
    '/api/student/submit-exam',
    requireStudent,
    asyncHandler(async (req: StudentAuthedRequest, res) => {
      const codeId = req.studentCodeId!;
      const rawAnswers = sanitizeAnswersInput(req.body?.answers);

      const result = await runFirestoreTx((runTx) =>
        submitExamTx(runTx, {
          codeId,
          rawAnswers,
          fromExamWorkspace: true,
          nowIso: new Date().toISOString(),
        }),
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.json({
        status: 'submitted',
        submission: result.submission,
        reviewItems: result.reviewItems,
      });
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err instanceof FirestoreUnavailableError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (req.path.startsWith('/api/')) {
        console.error('Unhandled API error:', err instanceof Error ? err.message : 'Unknown error');
        res.status(500).json({ error: 'Internal server error.' });
        return;
      }
      next(err);
    },
  );

  const shouldUseViteDev =
    options.attachViteDev ?? (!isProductionOrVercelRuntime() && !isVercelRuntime());
  const shouldUseStaticFallback =
    options.attachStaticFallback ?? (isProductionOrVercelRuntime() && !isVercelRuntime());

  if (shouldUseViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (shouldUseStaticFallback) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '1d' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

let cachedAppPromise: Promise<express.Express> | null = null;

export function getExpressApp(options: ExpressAppOptions = {}): Promise<express.Express> {
  if (!cachedAppPromise) {
    cachedAppPromise = createExpressApp(options).catch((err) => {
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

export async function startStandaloneServer(): Promise<void> {
  const app = await getExpressApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ScholarGate server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) &&
  !isVercelRuntime();

if (isDirectExecution) {
  startStandaloneServer().catch((err) => {
    console.error('Failed to start server:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
