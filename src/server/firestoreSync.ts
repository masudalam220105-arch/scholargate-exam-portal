import { DEFAULT_EXAM_SETTINGS } from '../lib/examRules.ts';
import type {
  AccessCodeRecord,
  ExamSettings,
  QuestionRecord,
  SubmissionRecord,
} from '../lib/types.ts';

export const PORTAL_CONFIG_COLLECTION = 'portal_config';
export const SETTINGS_DOC_ID = 'settings';
export const ADMIN_AUTH_DOC_ID = 'admin_auth';
export const QUESTIONS_COLLECTION = 'questions';
export const ACCESS_CODES_COLLECTION = 'access_codes';
export const SUBMISSIONS_COLLECTION = 'submissions';
export const CANDIDATE_HISTORY_COLLECTION = 'candidate_history';

export const MAX_FIRESTORE_BATCH_OPS = 400;

export interface CandidateQuestionHistoryEntry {
  questionIds: string[];
  prompts: string[];
}

export interface DatabaseState {
  adminPasscodeHash: string | null;
  settings: ExamSettings;
  questions: QuestionRecord[];
  accessCodes: AccessCodeRecord[];
  submissions: SubmissionRecord[];
  candidateQuestionHistory?: Record<string, CandidateQuestionHistoryEntry>;
}

export type FirestoreWriteOp =
  | {
      type: 'set';
      collection: string;
      docId: string;
      data: Record<string, unknown>;
      merge?: boolean;
    }
  | {
      type: 'delete';
      collection: string;
      docId: string;
    };

export function toCandidateHistoryDocId(normalizedAdmissionNumber: string): string {
  return `adm_${Buffer.from(normalizedAdmissionNumber, 'utf8').toString('base64url')}`;
}

export function sanitizeExamSettings(raw: Partial<ExamSettings> | undefined): ExamSettings {
  const src = raw ?? {};
  return {
    portalTitle:
      typeof src.portalTitle === 'string' && src.portalTitle.trim()
        ? src.portalTitle
        : DEFAULT_EXAM_SETTINGS.portalTitle,
    institutionName:
      typeof src.institutionName === 'string' && src.institutionName.trim()
        ? src.institutionName
        : DEFAULT_EXAM_SETTINGS.institutionName,
    durationMinutes:
      typeof src.durationMinutes === 'number'
        ? src.durationMinutes
        : DEFAULT_EXAM_SETTINGS.durationMinutes,
    optionalTotalQuestions:
      typeof src.optionalTotalQuestions === 'number'
        ? src.optionalTotalQuestions
        : DEFAULT_EXAM_SETTINGS.optionalTotalQuestions,
    optionalPassScore:
      typeof src.optionalPassScore === 'number'
        ? src.optionalPassScore
        : DEFAULT_EXAM_SETTINGS.optionalPassScore,
    compulsoryTotalQuestions:
      typeof src.compulsoryTotalQuestions === 'number'
        ? src.compulsoryTotalQuestions
        : DEFAULT_EXAM_SETTINGS.compulsoryTotalQuestions,
    compulsoryPassScore:
      typeof src.compulsoryPassScore === 'number'
        ? src.compulsoryPassScore
        : DEFAULT_EXAM_SETTINGS.compulsoryPassScore,
    showInstantResults:
      typeof src.showInstantResults === 'boolean'
        ? src.showInstantResults
        : DEFAULT_EXAM_SETTINGS.showInstantResults,
  };
}

export function chunkWriteOps<T>(ops: readonly T[], maxChunkSize = MAX_FIRESTORE_BATCH_OPS): T[][] {
  if (ops.length === 0) return [];
  const size = Math.max(1, maxChunkSize);
  const chunks: T[][] = [];
  for (let i = 0; i < ops.length; i += size) {
    chunks.push(ops.slice(i, i + size));
  }
  return chunks;
}

export function buildNonDestructiveMigrationOps(params: {
  firestoreHasSettings: boolean;
  firestoreAlreadyMigrated: boolean;
  firestoreHasAdminAuth: boolean;
  existingQuestionIds: ReadonlySet<string>;
  existingCodeIds: ReadonlySet<string>;
  existingSubmissionIds: ReadonlySet<string>;
  existingHistoryDocIds: ReadonlySet<string>;
  sourceState: DatabaseState;
  migratedAtIso: string;
}): FirestoreWriteOp[] {
  const {
    firestoreHasSettings,
    firestoreAlreadyMigrated,
    firestoreHasAdminAuth,
    existingQuestionIds,
    existingCodeIds,
    existingSubmissionIds,
    existingHistoryDocIds,
    sourceState,
    migratedAtIso,
  } = params;

  const ops: FirestoreWriteOp[] = [];

  if (!firestoreHasSettings) {
    ops.push({
      type: 'set',
      collection: PORTAL_CONFIG_COLLECTION,
      docId: SETTINGS_DOC_ID,
      data: {
        ...sanitizeExamSettings(sourceState.settings),
        schemaVersion: 1,
        migratedFromJsonAt: migratedAtIso,
      },
      merge: true,
    });
  } else if (!firestoreAlreadyMigrated) {
    ops.push({
      type: 'set',
      collection: PORTAL_CONFIG_COLLECTION,
      docId: SETTINGS_DOC_ID,
      data: {
        schemaVersion: 1,
        migratedFromJsonAt: migratedAtIso,
      },
      merge: true,
    });
  }

  if (!firestoreHasAdminAuth && sourceState.adminPasscodeHash) {
    ops.push({
      type: 'set',
      collection: PORTAL_CONFIG_COLLECTION,
      docId: ADMIN_AUTH_DOC_ID,
      data: {
        adminPasscodeHash: sourceState.adminPasscodeHash,
        updatedAt: migratedAtIso,
      },
    });
  }

  // Only backfill entities when this Firestore database has not completed initial migration yet,
  // OR if the Firestore question bank is completely empty and sourceState has questions.
  const shouldBackfillQuestions = !firestoreAlreadyMigrated || existingQuestionIds.size === 0;
  if (shouldBackfillQuestions) {
    for (const q of sourceState.questions) {
      if (!existingQuestionIds.has(q.id)) {
        ops.push({
          type: 'set',
          collection: QUESTIONS_COLLECTION,
          docId: q.id,
          data: { ...q },
        });
      }
    }
  }

  if (!firestoreAlreadyMigrated) {
    for (const c of sourceState.accessCodes) {
      if (!existingCodeIds.has(c.id)) {
        ops.push({
          type: 'set',
          collection: ACCESS_CODES_COLLECTION,
          docId: c.id,
          data: { ...c },
        });
      }
    }

    for (const s of sourceState.submissions) {
      if (!existingSubmissionIds.has(s.id)) {
        ops.push({
          type: 'set',
          collection: SUBMISSIONS_COLLECTION,
          docId: s.id,
          data: { ...s },
        });
      }
    }

    const historyMap = sourceState.candidateQuestionHistory ?? {};
    for (const [admissionNumber, entry] of Object.entries(historyMap)) {
      const docId = toCandidateHistoryDocId(admissionNumber);
      if (!existingHistoryDocIds.has(docId)) {
        ops.push({
          type: 'set',
          collection: CANDIDATE_HISTORY_COLLECTION,
          docId,
          data: {
            admissionNumber,
            questionIds: [...entry.questionIds],
            prompts: [...entry.prompts],
            updatedAt: migratedAtIso,
          },
        });
      }
    }
  }

  return ops;
}

export function computeStateDiffOps(
  before: DatabaseState,
  after: DatabaseState,
  updatedAtIso: string,
): FirestoreWriteOp[] {
  const ops: FirestoreWriteOp[] = [];

  if (before.adminPasscodeHash !== after.adminPasscodeHash) {
    ops.push({
      type: 'set',
      collection: PORTAL_CONFIG_COLLECTION,
      docId: ADMIN_AUTH_DOC_ID,
      data: {
        adminPasscodeHash: after.adminPasscodeHash,
        updatedAt: updatedAtIso,
      },
    });
  }

  if (JSON.stringify(before.settings) !== JSON.stringify(after.settings)) {
    ops.push({
      type: 'set',
      collection: PORTAL_CONFIG_COLLECTION,
      docId: SETTINGS_DOC_ID,
      data: {
        ...after.settings,
        schemaVersion: 1,
      },
      merge: true,
    });
  }

  diffRecordArrays(
    QUESTIONS_COLLECTION,
    before.questions,
    after.questions,
    (q) => q.id,
    ops,
  );
  diffRecordArrays(
    ACCESS_CODES_COLLECTION,
    before.accessCodes,
    after.accessCodes,
    (c) => c.id,
    ops,
  );
  diffRecordArrays(
    SUBMISSIONS_COLLECTION,
    before.submissions,
    after.submissions,
    (s) => s.id,
    ops,
  );

  const beforeHist = before.candidateQuestionHistory ?? {};
  const afterHist = after.candidateQuestionHistory ?? {};
  const allAdmKeys = new Set([...Object.keys(beforeHist), ...Object.keys(afterHist)]);
  for (const adm of allAdmKeys) {
    const prev = beforeHist[adm];
    const next = afterHist[adm];
    const docId = toCandidateHistoryDocId(adm);
    if (!next) {
      ops.push({
        type: 'delete',
        collection: CANDIDATE_HISTORY_COLLECTION,
        docId,
      });
    } else if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
      ops.push({
        type: 'set',
        collection: CANDIDATE_HISTORY_COLLECTION,
        docId,
        data: {
          admissionNumber: adm,
          questionIds: [...next.questionIds],
          prompts: [...next.prompts],
          updatedAt: updatedAtIso,
        },
      });
    }
  }

  return ops;
}

function diffRecordArrays<T extends object>(
  collection: string,
  beforeArr: readonly T[],
  afterArr: readonly T[],
  getId: (item: T) => string,
  ops: FirestoreWriteOp[],
): void {
  const beforeMap = new Map<string, T>();
  for (const item of beforeArr) {
    beforeMap.set(getId(item), item);
  }
  const afterMap = new Map<string, T>();
  for (const item of afterArr) {
    afterMap.set(getId(item), item);
  }

  for (const [id, next] of afterMap.entries()) {
    const prev = beforeMap.get(id);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
      ops.push({
        type: 'set',
        collection,
        docId: id,
        data: { ...(next as Record<string, unknown>) },
      });
    }
  }

  for (const id of beforeMap.keys()) {
    if (!afterMap.has(id)) {
      ops.push({
        type: 'delete',
        collection,
        docId: id,
      });
    }
  }
}
