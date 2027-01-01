import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DocumentSnapshot, Firestore, QuerySnapshot } from 'firebase-admin/firestore';
import {
  DEFAULT_EXAM_SETTINGS,
  getSectionConfigs,
  normalizeAccessCode,
  normalizeAdmissionNumber,
} from '../lib/examRules.ts';
import type {
  AccessCodeRecord,
  ExamSettings,
  QuestionRecord,
  SectionId,
  SubmissionRecord,
} from '../lib/types.ts';
import {
  getFirestoreInstance,
  isFirestorePermissionError,
  isVercelRuntime,
} from './firestoreAdmin.ts';
import {
  ACCESS_CODES_COLLECTION,
  ADMIN_AUTH_DOC_ID,
  CANDIDATE_HISTORY_COLLECTION,
  MAX_FIRESTORE_BATCH_OPS,
  PORTAL_CONFIG_COLLECTION,
  QUESTIONS_COLLECTION,
  SETTINGS_DOC_ID,
  SUBMISSIONS_COLLECTION,
  buildNonDestructiveMigrationOps,
  chunkWriteOps,
  sanitizeExamSettings,
  type CandidateQuestionHistoryEntry,
  type DatabaseState,
  type FirestoreWriteOp,
} from './firestoreSync.ts';
import {
  createFirestoreTxRunner,
  type RunFirestoreTransaction,
} from './firestoreTransactions.ts';
import { buildSeedQuestions } from './seedQuestions.ts';

export type { CandidateQuestionHistoryEntry, DatabaseState };

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'exam-db.json');

// Ephemeral fallback ONLY for non-production local development when SESSION_SECRET is unset.
const DEV_EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export function isProductionOrVercelRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' || isVercelRuntime(env);
}

export function shouldRunBootJsonMigration(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isProductionOrVercelRuntime(env);
}

export function resolveSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SESSION_SECRET?.trim() || '';
  if (configured) {
    if (configured.length < 32) {
      throw new Error('SESSION_SECRET must be at least 32 characters long.');
    }
    return configured;
  }
  if (isProductionOrVercelRuntime(env)) {
    throw new Error(
      'SESSION_SECRET environment variable is required in production and Vercel deployments (minimum 32 characters).',
    );
  }
  return DEV_EPHEMERAL_SESSION_SECRET;
}

export class FirestoreUnavailableError extends Error {
  readonly statusCode = 503;
  readonly permissionDenied: boolean;

  constructor(message: string, permissionDenied = false) {
    super(message);
    this.name = 'FirestoreUnavailableError';
    this.permissionDenied = permissionDenied;
  }
}

let memoryCache: DatabaseState | null = null;
let firestoreReady = false;
let initInFlight: Promise<DatabaseState> | null = null;

function mapFirestoreError(err: unknown, fallbackPrefix = 'Cloud Firestore is unavailable'): FirestoreUnavailableError {
  if (err instanceof FirestoreUnavailableError) {
    return err;
  }
  if (isFirestorePermissionError(err)) {
    firestoreReady = false;
    return new FirestoreUnavailableError(
      'Cloud Firestore permission denied. Please grant Cloud Datastore User (roles/datastore.user) access for this Firebase project and try again.',
      true,
    );
  }
  const detail = err instanceof Error ? err.message : 'Unknown Firestore error';
  return new FirestoreUnavailableError(`${fallbackPrefix}: ${detail}`, false);
}

function createInitialState(): DatabaseState {
  return {
    adminPasscodeHash: null,
    settings: { ...DEFAULT_EXAM_SETTINGS },
    questions: buildSeedQuestions(),
    accessCodes: [],
    submissions: [],
    candidateQuestionHistory: {},
  };
}

function loadLegacyJsonDatabase(): DatabaseState {
  if (!fs.existsSync(DB_PATH)) {
    return createInitialState();
  }
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  const parsed = JSON.parse(raw) as Partial<DatabaseState>;
  const settings = sanitizeExamSettings(parsed.settings);
  const accessCodes: AccessCodeRecord[] = Array.isArray(parsed.accessCodes)
    ? parsed.accessCodes.map((c) => ({
        ...c,
        examPhase: c.examPhase ?? (c.status === 'in_progress' ? 'optional' : null),
      }))
    : [];
  return {
    adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : null,
    settings,
    questions: Array.isArray(parsed.questions) ? parsed.questions : buildSeedQuestions(),
    accessCodes,
    submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
    candidateQuestionHistory:
      parsed.candidateQuestionHistory && typeof parsed.candidateQuestionHistory === 'object'
        ? parsed.candidateQuestionHistory
        : {},
  };
}

async function commitOpsToFirestore(
  db: Firestore,
  ops: readonly FirestoreWriteOp[],
): Promise<void> {
  if (ops.length === 0) return;
  const chunks = chunkWriteOps(ops, MAX_FIRESTORE_BATCH_OPS);
  for (const chunk of chunks) {
    const batch = db.batch();
    for (const op of chunk) {
      const ref = db.collection(op.collection).doc(op.docId);
      if (op.type === 'set') {
        if (op.merge) {
          batch.set(ref, op.data, { merge: true });
        } else {
          batch.set(ref, op.data);
        }
      } else {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }
}

async function fetchAllCollections(db: Firestore) {
  const [settingsSnap, authSnap, questionsSnap, codesSnap, subsSnap, historySnap] =
    await Promise.all([
      db.collection(PORTAL_CONFIG_COLLECTION).doc(SETTINGS_DOC_ID).get(),
      db.collection(PORTAL_CONFIG_COLLECTION).doc(ADMIN_AUTH_DOC_ID).get(),
      db.collection(QUESTIONS_COLLECTION).get(),
      db.collection(ACCESS_CODES_COLLECTION).get(),
      db.collection(SUBMISSIONS_COLLECTION).get(),
      db.collection(CANDIDATE_HISTORY_COLLECTION).get(),
    ]);

  return {
    settingsSnap,
    authSnap,
    questionsSnap,
    codesSnap,
    subsSnap,
    historySnap,
  };
}

function mapFirestoreCollectionsToState(params: {
  settingsSnap: DocumentSnapshot;
  authSnap: DocumentSnapshot;
  questions: QuestionRecord[];
  codesSnap: QuerySnapshot;
  subsSnap: QuerySnapshot;
  historySnap: QuerySnapshot;
}): DatabaseState {
  const { settingsSnap, authSnap, questions, codesSnap, subsSnap, historySnap } = params;
  const finalSettingsData = settingsSnap.exists
    ? (settingsSnap.data() as Partial<ExamSettings>)
    : undefined;
  const authData = authSnap.exists
    ? (authSnap.data() as { adminPasscodeHash?: unknown })
    : undefined;

  const accessCodes: AccessCodeRecord[] = codesSnap.docs
    .map((doc) => {
      const c = doc.data() as AccessCodeRecord;
      return {
        ...c,
        examPhase: c.examPhase ?? (c.status === 'in_progress' ? 'optional' : null),
      };
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const submissions: SubmissionRecord[] = subsSnap.docs
    .map((doc) => doc.data() as SubmissionRecord)
    .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));

  const candidateQuestionHistory: Record<string, CandidateQuestionHistoryEntry> = {};
  for (const doc of historySnap.docs) {
    const data = doc.data() as {
      admissionNumber?: unknown;
      questionIds?: unknown;
      prompts?: unknown;
    };
    const admissionNumber =
      typeof data.admissionNumber === 'string' && data.admissionNumber.trim()
        ? data.admissionNumber
        : doc.id;
    candidateQuestionHistory[admissionNumber] = {
      questionIds: Array.isArray(data.questionIds)
        ? data.questionIds.filter((v): v is string => typeof v === 'string')
        : [],
      prompts: Array.isArray(data.prompts)
        ? data.prompts.filter((v): v is string => typeof v === 'string')
        : [],
    };
  }

  return {
    adminPasscodeHash:
      typeof authData?.adminPasscodeHash === 'string' ? authData.adminPasscodeHash : null,
    settings: sanitizeExamSettings(finalSettingsData),
    questions,
    accessCodes,
    submissions,
    candidateQuestionHistory,
  };
}

async function connectAndLoadFirestore(): Promise<DatabaseState> {
  const db = getFirestoreInstance();
  let snaps = await fetchAllCollections(db);

  // Disabled in production and Vercel cold starts to avoid touching or mutating live data from data/exam-db.json.
  if (shouldRunBootJsonMigration()) {
    const settingsData = snaps.settingsSnap.exists
      ? (snaps.settingsSnap.data() as Record<string, unknown>)
      : undefined;
    const firestoreAlreadyMigrated = Boolean(settingsData?.migratedFromJsonAt);

    if (!snaps.settingsSnap.exists || !firestoreAlreadyMigrated || snaps.questionsSnap.empty) {
      const legacySource = loadLegacyJsonDatabase();
      const migrationOps = buildNonDestructiveMigrationOps({
        firestoreHasSettings: snaps.settingsSnap.exists,
        firestoreAlreadyMigrated,
        firestoreHasAdminAuth: snaps.authSnap.exists,
        existingQuestionIds: new Set(snaps.questionsSnap.docs.map((d) => d.id)),
        existingCodeIds: new Set(snaps.codesSnap.docs.map((d) => d.id)),
        existingSubmissionIds: new Set(snaps.subsSnap.docs.map((d) => d.id)),
        existingHistoryDocIds: new Set(snaps.historySnap.docs.map((d) => d.id)),
        sourceState: legacySource,
        migratedAtIso: new Date().toISOString(),
      });

      if (migrationOps.length > 0) {
        await commitOpsToFirestore(db, migrationOps);
        snaps = await fetchAllCollections(db);
      }
    }
  }

  const questions: QuestionRecord[] = snaps.questionsSnap.docs
    .map((doc) => doc.data() as QuestionRecord)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const state = mapFirestoreCollectionsToState({
    settingsSnap: snaps.settingsSnap,
    authSnap: snaps.authSnap,
    questions,
    codesSnap: snaps.codesSnap,
    subsSnap: snaps.subsSnap,
    historySnap: snaps.historySnap,
  });

  memoryCache = state;
  firestoreReady = true;
  return state;
}

export async function ensureFirestoreReady(): Promise<DatabaseState> {
  if (firestoreReady && memoryCache) {
    return memoryCache;
  }
  if (!initInFlight) {
    initInFlight = connectAndLoadFirestore().finally(() => {
      initInFlight = null;
    });
  }
  try {
    return await initInFlight;
  } catch (err) {
    firestoreReady = false;
    throw mapFirestoreError(err);
  }
}

export async function initDbStore(): Promise<DatabaseState | null> {
  resolveSessionSecret();
  try {
    return await ensureFirestoreReady();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[Firestore] Initialization deferred: ${message}`);
    return null;
  }
}

export async function fetchPortalPublicInfoFromFirestore(): Promise<{
  settings: ExamSettings;
  countsBySection: Record<string, number>;
}> {
  try {
    const db = getFirestoreInstance();
    const [settingsSnap, questionsSnap] = await Promise.all([
      db.collection(PORTAL_CONFIG_COLLECTION).doc(SETTINGS_DOC_ID).get(),
      db.collection(QUESTIONS_COLLECTION).select('sectionId').get(),
    ]);
    const rawSettings = settingsSnap.exists
      ? (settingsSnap.data() as Partial<ExamSettings>)
      : undefined;
    const settings = sanitizeExamSettings(rawSettings);
    const sectionConfigs = getSectionConfigs(settings);
    const countsBySection: Record<string, number> = {};
    for (const cfg of sectionConfigs) {
      countsBySection[cfg.id] = 0;
    }
    for (const doc of questionsSnap.docs) {
      const sectionId = doc.get('sectionId') as string | undefined;
      if (sectionId && sectionId in countsBySection) {
        countsBySection[sectionId] += 1;
      }
    }
    return { settings, countsBySection };
  } catch (err) {
    if (!isProductionOrVercelRuntime()) {
      const fallback = loadLegacyJsonDatabase();
      const sectionConfigs = getSectionConfigs(fallback.settings);
      const countsBySection: Record<string, number> = {};
      for (const cfg of sectionConfigs) {
        countsBySection[cfg.id] = fallback.questions.filter((q) => q.sectionId === cfg.id).length;
      }
      return { settings: fallback.settings, countsBySection };
    }
    throw mapFirestoreError(err);
  }
}

export async function fetchAdminAuthHashFromFirestore(): Promise<string | null> {
  try {
    const db = getFirestoreInstance();
    const authSnap = await db.collection(PORTAL_CONFIG_COLLECTION).doc(ADMIN_AUTH_DOC_ID).get();
    if (!authSnap.exists) return null;
    const data = authSnap.data() as { adminPasscodeHash?: unknown } | undefined;
    return typeof data?.adminPasscodeHash === 'string' && data.adminPasscodeHash
      ? data.adminPasscodeHash
      : null;
  } catch (err) {
    throw mapFirestoreError(err);
  }
}

export async function findCodeAndContextForLogin(
  admissionNumberRaw: string,
  accessCodeRaw: string,
): Promise<{
  record: AccessCodeRecord | undefined;
  settings: ExamSettings;
  questions: QuestionRecord[];
  existingSubmission: SubmissionRecord | null;
}> {
  try {
    const db = getFirestoreInstance();
    const adm = normalizeAdmissionNumber(admissionNumberRaw);
    const code = normalizeAccessCode(accessCodeRaw);
    const [settingsSnap, codesSnap, questionsSnap] = await Promise.all([
      db.collection(PORTAL_CONFIG_COLLECTION).doc(SETTINGS_DOC_ID).get(),
      db.collection(ACCESS_CODES_COLLECTION).get(),
      db.collection(QUESTIONS_COLLECTION).get(),
    ]);

    const settings = sanitizeExamSettings(
      settingsSnap.exists ? (settingsSnap.data() as Partial<ExamSettings>) : undefined,
    );
    const questions = questionsSnap.docs
      .map((doc) => doc.data() as QuestionRecord)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    if (!adm || !code) {
      return { record: undefined, settings, questions, existingSubmission: null };
    }

    const codes: AccessCodeRecord[] = codesSnap.docs.map((doc) => {
      const c = doc.data() as AccessCodeRecord;
      return {
        ...c,
        examPhase: c.examPhase ?? (c.status === 'in_progress' ? 'optional' : null),
      };
    });

    const record = codes.find(
      (c) => normalizeAdmissionNumber(c.admissionNumber) === adm && normalizeAccessCode(c.accessCode) === code,
    );

    let existingSubmission: SubmissionRecord | null = null;
    if (record && record.status === 'submitted') {
      const detSnap = await db.collection(SUBMISSIONS_COLLECTION).doc(`sub_${record.id}`).get();
      if (detSnap.exists) {
        existingSubmission = detSnap.data() as SubmissionRecord;
      } else {
        const querySnap = await db
          .collection(SUBMISSIONS_COLLECTION)
          .where('codeId', '==', record.id)
          .limit(1)
          .get();
        if (!querySnap.empty) {
          existingSubmission = querySnap.docs[0].data() as SubmissionRecord;
        }
      }
    }

    return { record, settings, questions, existingSubmission };
  } catch (err) {
    throw mapFirestoreError(err);
  }
}

export async function refreshFirestoreState(options?: {
  refreshQuestions?: boolean;
}): Promise<DatabaseState> {
  const cached = memoryCache;
  try {
    const db = getFirestoreInstance();
    const shouldFetchQuestions = options?.refreshQuestions || !cached;
    const [settingsSnap, authSnap, codesSnap, subsSnap, historySnap, questionsSnap] =
      await Promise.all([
        db.collection(PORTAL_CONFIG_COLLECTION).doc(SETTINGS_DOC_ID).get(),
        db.collection(PORTAL_CONFIG_COLLECTION).doc(ADMIN_AUTH_DOC_ID).get(),
        db.collection(ACCESS_CODES_COLLECTION).get(),
        db.collection(SUBMISSIONS_COLLECTION).get(),
        db.collection(CANDIDATE_HISTORY_COLLECTION).get(),
        shouldFetchQuestions ? db.collection(QUESTIONS_COLLECTION).get() : Promise.resolve(null),
      ]);

    const questions = questionsSnap
      ? questionsSnap.docs
          .map((doc) => doc.data() as QuestionRecord)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      : cached?.questions ?? [];

    const next = mapFirestoreCollectionsToState({
      settingsSnap,
      authSnap,
      questions,
      codesSnap,
      subsSnap,
      historySnap,
    });
    memoryCache = next;
    firestoreReady = true;
    return next;
  } catch (err) {
    throw mapFirestoreError(err);
  }
}

export async function runFirestoreTx<T>(
  fn: (runTx: RunFirestoreTransaction) => Promise<T>,
): Promise<T> {
  try {
    const db = getFirestoreInstance();
    const runner = createFirestoreTxRunner(db);
    return await fn(runner);
  } catch (err) {
    throw mapFirestoreError(err, 'Cloud Firestore transaction failed');
  }
}

/**
 * Bulk question replacements may touch more than 500 documents (Firestore's single-transaction write limit).
 * They execute as chunked WriteBatches (<= 400 ops per batch) rather than a single cross-batch atomic transaction.
 */
export async function replaceQuestionsInFirestore(params: {
  sectionId?: SectionId;
  replaceExisting?: boolean;
  replaceAll?: boolean;
  newQuestions: readonly QuestionRecord[];
}): Promise<void> {
  try {
    const db = getFirestoreInstance();
    const ops: FirestoreWriteOp[] = [];
    const newIds = new Set(params.newQuestions.map((q) => q.id));

    if (params.replaceAll) {
      const existingSnap = await db.collection(QUESTIONS_COLLECTION).select().get();
      for (const doc of existingSnap.docs) {
        if (!newIds.has(doc.id)) {
          ops.push({ type: 'delete', collection: QUESTIONS_COLLECTION, docId: doc.id });
        }
      }
    } else if (params.sectionId && params.replaceExisting) {
      const sectionSnap = await db
        .collection(QUESTIONS_COLLECTION)
        .where('sectionId', '==', params.sectionId)
        .select()
        .get();
      for (const doc of sectionSnap.docs) {
        if (!newIds.has(doc.id)) {
          ops.push({ type: 'delete', collection: QUESTIONS_COLLECTION, docId: doc.id });
        }
      }
    }

    for (const q of params.newQuestions) {
      ops.push({
        type: 'set',
        collection: QUESTIONS_COLLECTION,
        docId: q.id,
        data: { ...q },
      });
    }

    await commitOpsToFirestore(db, ops);
  } catch (err) {
    throw mapFirestoreError(err, 'Cloud Firestore bulk question write failed');
  }
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function verifyEnvPasscode(candidate: string, envPasscode: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(envPasscode).digest();
  return crypto.timingSafeEqual(a, b);
}

export interface SessionPayload {
  role: 'admin' | 'student';
  sub: string; // 'admin' or codeId
  admissionNumber?: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlSeconds = 12 * 3600): string {
  const secret = resolveSessionSecret();
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const secret = resolveSessionSecret();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function findCodeByCredentials(
  db: DatabaseState,
  admissionNumberRaw: string,
  accessCodeRaw: string,
): AccessCodeRecord | undefined {
  const adm = normalizeAdmissionNumber(admissionNumberRaw);
  const code = normalizeAccessCode(accessCodeRaw);
  if (!adm || !code) return undefined;
  return db.accessCodes.find(
    (c) => normalizeAdmissionNumber(c.admissionNumber) === adm && normalizeAccessCode(c.accessCode) === code,
  );
}
