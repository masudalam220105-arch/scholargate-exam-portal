import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  COMPULSORY_SECTION_ID,
  filterValidAnswersForQuestions,
  getSectionConfigs,
  normalizeAdmissionNumber,
  redactReviewItemsForStudent,
  redactSubmissionForStudent,
} from '../lib/examRules.ts';
import type {
  AccessCodeRecord,
  AnswerMap,
  ExamSettings,
  OptionalSectionId,
  PublicQuestion,
  QuestionRecord,
  QuestionReviewItem,
  SectionConfig,
  SectionId,
  SubmissionRecord,
} from '../lib/types.ts';
import {
  applySubmissionOutcomeToCode,
  buildExamQuestionsPayload,
  buildQuestionReview,
  buildSubmissionRecord,
  computeRemainingSeconds,
  extractSeenQuestionsFromCode,
  generateUnique4DigitCode,
  mergeCandidateSeenQuestions,
  sampleQuestionsForSection,
} from './examDomain.ts';
import {
  ACCESS_CODES_COLLECTION,
  ADMIN_AUTH_DOC_ID,
  CANDIDATE_HISTORY_COLLECTION,
  PORTAL_CONFIG_COLLECTION,
  QUESTIONS_COLLECTION,
  SETTINGS_DOC_ID,
  SUBMISSIONS_COLLECTION,
  sanitizeExamSettings,
  toCandidateHistoryDocId,
  type CandidateQuestionHistoryEntry,
} from './firestoreSync.ts';

export interface TxStore {
  getDoc<T = Record<string, unknown>>(collection: string, docId: string): Promise<T | null>;
  listDocs<T = Record<string, unknown>>(collection: string): Promise<Array<{ id: string; data: T }>>;
  queryEqual<T = Record<string, unknown>>(
    collection: string,
    field: string,
    value: string,
  ): Promise<Array<{ id: string; data: T }>>;
  setDoc(collection: string, docId: string, data: Record<string, unknown>, merge?: boolean): void;
  deleteDoc(collection: string, docId: string): void;
}

export type RunFirestoreTransaction = <T>(fn: (tx: TxStore) => Promise<T> | T) => Promise<T>;

export function createFirestoreTxRunner(db: Firestore): RunFirestoreTransaction {
  return (fn) =>
    db.runTransaction(async (tx) => {
      const store: TxStore = {
        async getDoc<T>(collection: string, docId: string): Promise<T | null> {
          const snap = await tx.get(db.collection(collection).doc(docId));
          return snap.exists ? (snap.data() as T) : null;
        },
        async listDocs<T>(collection: string) {
          const snap = await tx.get(db.collection(collection));
          return snap.docs.map((d) => ({ id: d.id, data: d.data() as T }));
        },
        async queryEqual<T>(collection: string, field: string, value: string) {
          const snap = await tx.get(db.collection(collection).where(field, '==', value));
          return snap.docs.map((d) => ({ id: d.id, data: d.data() as T }));
        },
        setDoc(collection: string, docId: string, data: Record<string, unknown>, merge = false) {
          const ref = db.collection(collection).doc(docId);
          if (merge) {
            tx.set(ref, data, { merge: true });
          } else {
            tx.set(ref, data);
          }
        },
        deleteDoc(collection: string, docId: string) {
          tx.delete(db.collection(collection).doc(docId));
        },
      };
      return fn(store);
    });
}

function normalizeCodeRecord(raw: AccessCodeRecord): AccessCodeRecord {
  return {
    ...raw,
    examPhase: raw.examPhase ?? (raw.status === 'in_progress' ? 'optional' : null),
    answers: raw.answers ?? {},
    flaggedIds: Array.isArray(raw.flaggedIds) ? raw.flaggedIds : [],
    questionIdsBySection: raw.questionIdsBySection ?? {},
  };
}

function deterministicSubmissionId(codeId: string): string {
  return `sub_${codeId}`;
}

async function readExistingSubmissionForCode(
  tx: TxStore,
  codeId: string,
): Promise<SubmissionRecord | null> {
  const byDeterministic = await tx.getDoc<SubmissionRecord>(
    SUBMISSIONS_COLLECTION,
    deterministicSubmissionId(codeId),
  );
  if (byDeterministic) return byDeterministic;
  const matches = await tx.queryEqual<SubmissionRecord>(SUBMISSIONS_COLLECTION, 'codeId', codeId);
  return matches.length > 0 ? matches[0].data : null;
}

export async function claimAdminPasscodeTx(
  runTx: RunFirestoreTransaction,
  params: { passcodeHash: string; nowIso: string },
): Promise<{ conflict: boolean }> {
  return runTx(async (tx) => {
    const auth = await tx.getDoc<{ adminPasscodeHash?: unknown }>(
      PORTAL_CONFIG_COLLECTION,
      ADMIN_AUTH_DOC_ID,
    );
    if (typeof auth?.adminPasscodeHash === 'string' && auth.adminPasscodeHash) {
      return { conflict: true };
    }
    tx.setDoc(PORTAL_CONFIG_COLLECTION, ADMIN_AUTH_DOC_ID, {
      adminPasscodeHash: params.passcodeHash,
      updatedAt: params.nowIso,
    });
    return { conflict: false };
  });
}

export async function changeAdminPasscodeTx(
  runTx: RunFirestoreTransaction,
  params: {
    currentPasscode: string;
    newPasscodeHash: string;
    envPasscode: string;
    verifyHash: (candidate: string, hash: string) => boolean;
    verifyEnv: (candidate: string, envPasscode: string) => boolean;
    nowIso: string;
  },
): Promise<{ ok: boolean }> {
  return runTx(async (tx) => {
    const auth = await tx.getDoc<{ adminPasscodeHash?: unknown }>(
      PORTAL_CONFIG_COLLECTION,
      ADMIN_AUTH_DOC_ID,
    );
    const storedHash = typeof auth?.adminPasscodeHash === 'string' ? auth.adminPasscodeHash : null;
    const valid = storedHash
      ? params.verifyHash(params.currentPasscode, storedHash)
      : params.envPasscode
        ? params.verifyEnv(params.currentPasscode, params.envPasscode)
        : false;
    if (!valid) {
      return { ok: false };
    }
    tx.setDoc(PORTAL_CONFIG_COLLECTION, ADMIN_AUTH_DOC_ID, {
      adminPasscodeHash: params.newPasscodeHash,
      updatedAt: params.nowIso,
    });
    return { ok: true };
  });
}

export async function createSingleAccessCodeTx(
  runTx: RunFirestoreTransaction,
  params: {
    admissionNumber: string;
    studentName: string;
    nowIso: string;
    newId?: () => string;
  },
): Promise<{ error: string } | { record: AccessCodeRecord }> {
  return runTx(async (tx) => {
    const existingDocs = await tx.listDocs<AccessCodeRecord>(ACCESS_CODES_COLLECTION);
    const existingCodes = existingDocs.map((d) => normalizeCodeRecord(d.data));
    const duplicate = existingCodes.find(
      (c) =>
        normalizeAdmissionNumber(c.admissionNumber) === params.admissionNumber &&
        c.status !== 'revoked',
    );
    if (duplicate) {
      return {
        error: `Admission Number ${params.admissionNumber} already has an active access code.`,
      };
    }

    const code = generateUnique4DigitCode(existingCodes);
    const id = params.newId ? params.newId() : `code_${crypto.randomUUID()}`;
    const record: AccessCodeRecord = {
      id,
      admissionNumber: params.admissionNumber,
      studentName: params.studentName || 'Candidate',
      accessCode: code,
      status: 'unused',
      chosenOptionalSection: null,
      examPhase: null,
      startedAt: null,
      submittedAt: null,
      answers: {},
      flaggedIds: [],
      questionIdsBySection: {},
      createdAt: params.nowIso,
      resultStatus: null,
      passed: null,
      scoreSummary: null,
      optionalResult: null,
      compulsoryResult: null,
      submissionId: null,
    };
    tx.setDoc(ACCESS_CODES_COLLECTION, record.id, { ...record });
    return { record };
  });
}

export async function createBulkAccessCodesTx(
  runTx: RunFirestoreTransaction,
  params: {
    entries: ReadonlyArray<{ admissionNumber: string; studentName: string }>;
    nowIso: string;
    newId?: () => string;
  },
): Promise<{ created: AccessCodeRecord[]; skipped: string[] }> {
  return runTx(async (tx) => {
    const existingDocs = await tx.listDocs<AccessCodeRecord>(ACCESS_CODES_COLLECTION);
    const workingCodes = existingDocs.map((d) => normalizeCodeRecord(d.data));
    const created: AccessCodeRecord[] = [];
    const skipped: string[] = [];

    for (const item of params.entries) {
      const admissionNumber = normalizeAdmissionNumber(item.admissionNumber || '');
      const studentName = (item.studentName || '').trim().slice(0, 80);
      if (!admissionNumber || admissionNumber.length > 40) {
        continue;
      }
      const exists = workingCodes.some(
        (c) => normalizeAdmissionNumber(c.admissionNumber) === admissionNumber && c.status !== 'revoked',
      );
      if (exists) {
        skipped.push(admissionNumber);
        continue;
      }

      const code = generateUnique4DigitCode(workingCodes);
      const id = params.newId ? params.newId() : `code_${crypto.randomUUID()}`;
      const record: AccessCodeRecord = {
        id,
        admissionNumber,
        studentName: studentName || 'Candidate',
        accessCode: code,
        status: 'unused',
        chosenOptionalSection: null,
        examPhase: null,
        startedAt: null,
        submittedAt: null,
        answers: {},
        flaggedIds: [],
        questionIdsBySection: {},
        createdAt: params.nowIso,
        resultStatus: null,
        passed: null,
        scoreSummary: null,
        optionalResult: null,
        compulsoryResult: null,
        submissionId: null,
      };
      workingCodes.unshift(record);
      created.push(record);
      tx.setDoc(ACCESS_CODES_COLLECTION, record.id, { ...record });
    }

    return { created, skipped };
  });
}

export async function updateAccessCodeTx(
  runTx: RunFirestoreTransaction,
  params: {
    id: string;
    action: 'revoke' | 'reset' | 'regenerate_code';
    nowIso: string;
  },
): Promise<AccessCodeRecord | null> {
  return runTx(async (tx) => {
    const rawCode = await tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, params.id);
    if (!rawCode) return null;
    const record = normalizeCodeRecord(rawCode);

    if (params.action === 'revoke') {
      const next: AccessCodeRecord = { ...record, status: 'revoked' };
      tx.setDoc(ACCESS_CODES_COLLECTION, next.id, { ...next });
      return next;
    }

    if (params.action === 'regenerate_code') {
      const allDocs = await tx.listDocs<AccessCodeRecord>(ACCESS_CODES_COLLECTION);
      const allCodes = allDocs.map((d) => normalizeCodeRecord(d.data));
      const next: AccessCodeRecord = {
        ...record,
        accessCode: generateUnique4DigitCode(allCodes),
        status: record.status === 'revoked' ? 'unused' : record.status,
      };
      tx.setDoc(ACCESS_CODES_COLLECTION, next.id, { ...next });
      return next;
    }

    if (params.action === 'reset') {
      const normAdm = normalizeAdmissionNumber(record.admissionNumber);
      const histDocId = toCandidateHistoryDocId(normAdm);
      const [questionsDocs, relatedSubDocs, existingHist] = await Promise.all([
        tx.listDocs<QuestionRecord>(QUESTIONS_COLLECTION),
        tx.queryEqual<SubmissionRecord>(SUBMISSIONS_COLLECTION, 'codeId', record.id),
        tx.getDoc<CandidateQuestionHistoryEntry>(CANDIDATE_HISTORY_COLLECTION, histDocId),
      ]);
      const deterministicSub = await tx.getDoc<SubmissionRecord>(
        SUBMISSIONS_COLLECTION,
        deterministicSubmissionId(record.id),
      );

      const questions = questionsDocs.map((d) => d.data);
      let nextHist = mergeCandidateSeenQuestions(
        existingHist ?? undefined,
        extractSeenQuestionsFromCode(questions, record),
      );

      const subIdsToDelete = new Set<string>(relatedSubDocs.map((d) => d.id));
      const subsToProcess: SubmissionRecord[] = relatedSubDocs.map((d) => d.data);
      if (deterministicSub && !subIdsToDelete.has(deterministicSub.id)) {
        subIdsToDelete.add(deterministicSub.id);
        subsToProcess.push(deterministicSub);
      }

      for (const sub of subsToProcess) {
        if (Array.isArray(sub.reviewItems)) {
          nextHist = mergeCandidateSeenQuestions(
            nextHist,
            sub.reviewItems.map((item) => ({
              id: item.questionId,
              prompt: item.prompt,
              options: item.options,
              correctIndex: item.correctIndex,
            })),
          );
        }
      }

      const nextCode: AccessCodeRecord = {
        ...record,
        status: 'unused',
        chosenOptionalSection: null,
        examPhase: null,
        startedAt: null,
        submittedAt: null,
        answers: {},
        flaggedIds: [],
        questionIdsBySection: {},
        resultStatus: null,
        passed: null,
        scoreSummary: null,
        optionalResult: null,
        compulsoryResult: null,
        submissionId: null,
      };

      tx.setDoc(CANDIDATE_HISTORY_COLLECTION, histDocId, {
        admissionNumber: normAdm,
        questionIds: nextHist.questionIds,
        prompts: nextHist.prompts,
        updatedAt: params.nowIso,
      });
      for (const subId of subIdsToDelete) {
        tx.deleteDoc(SUBMISSIONS_COLLECTION, subId);
      }
      tx.setDoc(ACCESS_CODES_COLLECTION, nextCode.id, { ...nextCode });
      return nextCode;
    }

    return record;
  });
}

export async function deleteAccessCodeTx(
  runTx: RunFirestoreTransaction,
  params: { id: string; nowIso: string },
): Promise<boolean> {
  return runTx(async (tx) => {
    const rawCode = await tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, params.id);
    if (!rawCode) return false;
    const record = normalizeCodeRecord(rawCode);
    const normAdm = normalizeAdmissionNumber(record.admissionNumber);
    const histDocId = toCandidateHistoryDocId(normAdm);

    const [questionsDocs, existingHist] = await Promise.all([
      tx.listDocs<QuestionRecord>(QUESTIONS_COLLECTION),
      tx.getDoc<CandidateQuestionHistoryEntry>(CANDIDATE_HISTORY_COLLECTION, histDocId),
    ]);
    const seen = extractSeenQuestionsFromCode(
      questionsDocs.map((d) => d.data),
      record,
    );
    if (seen.length > 0) {
      const nextHist = mergeCandidateSeenQuestions(existingHist ?? undefined, seen);
      tx.setDoc(CANDIDATE_HISTORY_COLLECTION, histDocId, {
        admissionNumber: normAdm,
        questionIds: nextHist.questionIds,
        prompts: nextHist.prompts,
        updatedAt: params.nowIso,
      });
    }
    tx.deleteDoc(ACCESS_CODES_COLLECTION, params.id);
    return true;
  });
}

export async function startExamTx(
  runTx: RunFirestoreTransaction,
  params: {
    codeId: string;
    optionalSection: OptionalSectionId;
    nowIso: string;
  },
): Promise<
  | { error: string; status: 403 | 409 }
  | {
      record: AccessCodeRecord;
      settings: ExamSettings;
      sectionConfigs: SectionConfig[];
      examQuestions: { optionalQuestions: PublicQuestion[]; compulsoryQuestions: PublicQuestion[] };
    }
> {
  return runTx(async (tx) => {
    const rawCode = await tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, params.codeId);
    if (!rawCode || rawCode.status === 'revoked') {
      return { error: 'Session is no longer valid.', status: 403 };
    }
    const record = normalizeCodeRecord(rawCode);
    if (record.status === 'submitted') {
      return { error: 'Exam already submitted.', status: 409 };
    }

    const normAdm = normalizeAdmissionNumber(record.admissionNumber);
    const histDocId = toCandidateHistoryDocId(normAdm);
    const [rawSettings, questionDocs, codeDocs, subDocs, existingHist] = await Promise.all([
      tx.getDoc<Partial<ExamSettings>>(PORTAL_CONFIG_COLLECTION, SETTINGS_DOC_ID),
      tx.listDocs<QuestionRecord>(QUESTIONS_COLLECTION),
      tx.listDocs<AccessCodeRecord>(ACCESS_CODES_COLLECTION),
      tx.queryEqual<SubmissionRecord>(SUBMISSIONS_COLLECTION, 'admissionNumber', record.admissionNumber),
      tx.getDoc<CandidateQuestionHistoryEntry>(CANDIDATE_HISTORY_COLLECTION, histDocId),
    ]);

    const settings = sanitizeExamSettings(rawSettings ?? undefined);
    const questions = questionDocs.map((d) => d.data);
    const accessCodes = codeDocs.map((d) => normalizeCodeRecord(d.data));
    const submissions = subDocs.map((d) => d.data);

    let activeRecord = record;
    if (record.status === 'unused' || !record.startedAt) {
      const optQs = sampleQuestionsForSection({
        questions,
        accessCodes,
        submissions,
        savedHistory: existingHist ?? undefined,
        currentCode: record,
        sectionId: params.optionalSection,
        maxCount: settings.optionalTotalQuestions,
      });
      const compQs = sampleQuestionsForSection({
        questions,
        accessCodes,
        submissions,
        savedHistory: existingHist ?? undefined,
        currentCode: record,
        sectionId: COMPULSORY_SECTION_ID,
        maxCount: settings.compulsoryTotalQuestions,
        excludeQuestions: optQs,
      });

      activeRecord = {
        ...record,
        chosenOptionalSection: params.optionalSection,
        examPhase: 'optional',
        status: 'in_progress',
        startedAt: params.nowIso,
        answers: {},
        flaggedIds: [],
        questionIdsBySection: {
          [params.optionalSection]: optQs.map((q) => q.id),
          [COMPULSORY_SECTION_ID]: compQs.map((q) => q.id),
        },
      };

      const nextHist = mergeCandidateSeenQuestions(existingHist ?? undefined, [...optQs, ...compQs]);
      tx.setDoc(ACCESS_CODES_COLLECTION, activeRecord.id, { ...activeRecord });
      tx.setDoc(CANDIDATE_HISTORY_COLLECTION, histDocId, {
        admissionNumber: normAdm,
        questionIds: nextHist.questionIds,
        prompts: nextHist.prompts,
        updatedAt: params.nowIso,
      });
    }

    return {
      record: activeRecord,
      settings,
      sectionConfigs: getSectionConfigs(settings),
      examQuestions: buildExamQuestionsPayload(questions, activeRecord),
    };
  });
}

export async function advanceSectionTx(
  runTx: RunFirestoreTransaction,
  params: {
    codeId: string;
    rawAnswers: AnswerMap;
    rawFlags: string[];
    nowIso: string;
  },
): Promise<
  | { error: string; status: 409 }
  | {
      autoSubmitted: true;
      submission: SubmissionRecord | null;
      reviewItems: QuestionReviewItem[];
    }
  | {
      autoSubmitted: false;
      student: {
        admissionNumber: string;
        studentName: string;
        chosenOptionalSection: OptionalSectionId;
        examPhase: 'optional' | 'compulsory';
        startedAt: string | null;
        remainingSeconds: number;
        answers: AnswerMap;
        flaggedIds: string[];
      };
      examQuestions: { optionalQuestions: PublicQuestion[]; compulsoryQuestions: PublicQuestion[] };
    }
> {
  return runTx(async (tx) => {
    const [rawCode, rawSettings, questionDocs] = await Promise.all([
      tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, params.codeId),
      tx.getDoc<Partial<ExamSettings>>(PORTAL_CONFIG_COLLECTION, SETTINGS_DOC_ID),
      tx.listDocs<QuestionRecord>(QUESTIONS_COLLECTION),
    ]);
    if (!rawCode) {
      return { error: 'Exam is not active.', status: 409 };
    }
    const record = normalizeCodeRecord(rawCode);
    if (record.status !== 'in_progress' || !record.chosenOptionalSection) {
      return { error: 'Exam is not active.', status: 409 };
    }

    const settings = sanitizeExamSettings(rawSettings ?? undefined);
    const questions = questionDocs.map((d) => d.data);
    const optIds = record.questionIdsBySection[record.chosenOptionalSection] || [];
    const compIds = record.questionIdsBySection[COMPULSORY_SECTION_ID] || [];

    const nextRecord: AccessCodeRecord = { ...record };
    if (nextRecord.examPhase !== 'compulsory') {
      const validOptAnswers = filterValidAnswersForQuestions(params.rawAnswers, optIds);
      nextRecord.answers = {
        ...filterValidAnswersForQuestions(nextRecord.answers, compIds),
        ...validOptAnswers,
      };
      nextRecord.examPhase = 'compulsory';
      const compSet = new Set(compIds);
      nextRecord.flaggedIds = params.rawFlags.filter((id) => compSet.has(id));
    }

    if (computeRemainingSeconds(nextRecord, settings.durationMinutes) <= 0) {
      const existingSub = await readExistingSubmissionForCode(tx, nextRecord.id);
      if (existingSub) {
        const syncedCode = applySubmissionOutcomeToCode(nextRecord, existingSub);
        tx.setDoc(ACCESS_CODES_COLLECTION, syncedCode.id, { ...syncedCode });
        const fullReview = buildQuestionReview(questions, syncedCode, existingSub);
        return {
          autoSubmitted: true,
          submission: settings.showInstantResults ? redactSubmissionForStudent(existingSub) : null,
          reviewItems: settings.showInstantResults ? redactReviewItemsForStudent(fullReview) : [],
        };
      }

      const { updatedCode, submission } = buildSubmissionRecord({
        submissionId: deterministicSubmissionId(nextRecord.id),
        settings,
        questions,
        codeRecord: nextRecord,
        nowIso: params.nowIso,
      });
      tx.setDoc(SUBMISSIONS_COLLECTION, submission.id, { ...submission });
      tx.setDoc(ACCESS_CODES_COLLECTION, updatedCode.id, { ...updatedCode });
      const fullReview = buildQuestionReview(questions, updatedCode, submission);
      return {
        autoSubmitted: true,
        submission: settings.showInstantResults ? redactSubmissionForStudent(submission) : null,
        reviewItems: settings.showInstantResults ? redactReviewItemsForStudent(fullReview) : [],
      };
    }

    tx.setDoc(ACCESS_CODES_COLLECTION, nextRecord.id, { ...nextRecord });
    return {
      autoSubmitted: false,
      student: {
        admissionNumber: nextRecord.admissionNumber,
        studentName: nextRecord.studentName,
        chosenOptionalSection: nextRecord.chosenOptionalSection!,
        examPhase: nextRecord.examPhase || 'compulsory',
        startedAt: nextRecord.startedAt,
        remainingSeconds: computeRemainingSeconds(nextRecord, settings.durationMinutes),
        answers: nextRecord.answers,
        flaggedIds: nextRecord.flaggedIds,
      },
      examQuestions: buildExamQuestionsPayload(questions, nextRecord),
    };
  });
}

export async function saveProgressTx(
  runTx: RunFirestoreTransaction,
  params: {
    codeId: string;
    rawAnswers: AnswerMap;
    rawFlags: string[];
    nowIso: string;
  },
): Promise<
  | { error: string; status: 409 }
  | {
      autoSubmitted: true;
      submission: SubmissionRecord | null;
      reviewItems: QuestionReviewItem[];
    }
  | {
      autoSubmitted: false;
      answers: AnswerMap;
      flaggedIds: string[];
      remainingSeconds: number;
    }
> {
  return runTx(async (tx) => {
    const [rawCode, rawSettings] = await Promise.all([
      tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, params.codeId),
      tx.getDoc<Partial<ExamSettings>>(PORTAL_CONFIG_COLLECTION, SETTINGS_DOC_ID),
    ]);
    if (!rawCode) {
      return { error: 'Exam is not active.', status: 409 };
    }
    const record = normalizeCodeRecord(rawCode);
    if (record.status !== 'in_progress' || !record.chosenOptionalSection) {
      return { error: 'Exam is not active.', status: 409 };
    }

    const settings = sanitizeExamSettings(rawSettings ?? undefined);
    const optIds = record.questionIdsBySection[record.chosenOptionalSection] || [];
    const compIds = record.questionIdsBySection[COMPULSORY_SECTION_ID] || [];
    const phase = record.examPhase || 'optional';

    const nextAnswers =
      phase === 'optional'
        ? {
            ...filterValidAnswersForQuestions(record.answers, compIds),
            ...filterValidAnswersForQuestions(params.rawAnswers, optIds),
          }
        : {
            ...filterValidAnswersForQuestions(record.answers, optIds),
            ...filterValidAnswersForQuestions(params.rawAnswers, compIds),
          };
    const allowedSet = new Set(phase === 'optional' ? optIds : compIds);
    const nextFlags = params.rawFlags.filter((id) => allowedSet.has(id));

    const nextRecord: AccessCodeRecord = {
      ...record,
      answers: nextAnswers,
      flaggedIds: nextFlags,
    };

    const remainingSeconds = computeRemainingSeconds(nextRecord, settings.durationMinutes);
    if (remainingSeconds <= 0) {
      const [questionDocs, existingSub] = await Promise.all([
        tx.listDocs<QuestionRecord>(QUESTIONS_COLLECTION),
        readExistingSubmissionForCode(tx, nextRecord.id),
      ]);
      const questions = questionDocs.map((d) => d.data);
      if (existingSub) {
        const syncedCode = applySubmissionOutcomeToCode(nextRecord, existingSub);
        tx.setDoc(ACCESS_CODES_COLLECTION, syncedCode.id, { ...syncedCode });
        const fullReview = buildQuestionReview(questions, syncedCode, existingSub);
        return {
          autoSubmitted: true,
          submission: settings.showInstantResults ? redactSubmissionForStudent(existingSub) : null,
          reviewItems: settings.showInstantResults ? redactReviewItemsForStudent(fullReview) : [],
        };
      }

      const { updatedCode, submission } = buildSubmissionRecord({
        submissionId: deterministicSubmissionId(nextRecord.id),
        settings,
        questions,
        codeRecord: nextRecord,
        nowIso: params.nowIso,
      });
      tx.setDoc(SUBMISSIONS_COLLECTION, submission.id, { ...submission });
      tx.setDoc(ACCESS_CODES_COLLECTION, updatedCode.id, { ...updatedCode });
      const fullReview = buildQuestionReview(questions, updatedCode, submission);
      return {
        autoSubmitted: true,
        submission: settings.showInstantResults ? redactSubmissionForStudent(submission) : null,
        reviewItems: settings.showInstantResults ? redactReviewItemsForStudent(fullReview) : [],
      };
    }

    tx.setDoc(ACCESS_CODES_COLLECTION, nextRecord.id, { ...nextRecord });
    return {
      autoSubmitted: false,
      answers: nextRecord.answers,
      flaggedIds: nextRecord.flaggedIds,
      remainingSeconds,
    };
  });
}

export async function submitExamTx(
  runTx: RunFirestoreTransaction,
  params: {
    codeId: string;
    rawAnswers?: AnswerMap;
    fromExamWorkspace: boolean;
    nowIso: string;
  },
): Promise<
  | { error: string; status: 400 | 404 }
  | {
      submission: SubmissionRecord | null;
      reviewItems: QuestionReviewItem[];
    }
> {
  return runTx(async (tx) => {
    const [rawCode, rawSettings, questionDocs, existingSub] = await Promise.all([
      tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, params.codeId),
      tx.getDoc<Partial<ExamSettings>>(PORTAL_CONFIG_COLLECTION, SETTINGS_DOC_ID),
      tx.listDocs<QuestionRecord>(QUESTIONS_COLLECTION),
      readExistingSubmissionForCode(tx, params.codeId),
    ]);
    if (!rawCode) {
      return { error: 'Access code record not found.', status: 404 };
    }
    const record = normalizeCodeRecord(rawCode);
    const settings = sanitizeExamSettings(rawSettings ?? undefined);
    const questions = questionDocs.map((d) => d.data);

    if (record.status === 'submitted' || existingSub) {
      const resolvedSub =
        existingSub ??
        buildSubmissionRecord({
          submissionId: deterministicSubmissionId(record.id),
          settings,
          questions,
          codeRecord: record,
          nowIso: params.nowIso,
        }).submission;
      const syncedCode = applySubmissionOutcomeToCode(record, resolvedSub);
      if (!existingSub) {
        tx.setDoc(SUBMISSIONS_COLLECTION, resolvedSub.id, { ...resolvedSub });
      }
      tx.setDoc(ACCESS_CODES_COLLECTION, syncedCode.id, { ...syncedCode });
      const fullReview = buildQuestionReview(questions, syncedCode, resolvedSub);
      return {
        submission: settings.showInstantResults ? redactSubmissionForStudent(resolvedSub) : null,
        reviewItems: settings.showInstantResults ? redactReviewItemsForStudent(fullReview) : [],
      };
    }

    if (record.status !== 'in_progress' || !record.chosenOptionalSection) {
      return { error: 'Exam has not been started yet.', status: 400 };
    }

    const nextRecord: AccessCodeRecord = { ...record };
    if (params.fromExamWorkspace && params.rawAnswers) {
      const optIds = record.questionIdsBySection[record.chosenOptionalSection] || [];
      const compIds = record.questionIdsBySection[COMPULSORY_SECTION_ID] || [];
      const incomingOpt = filterValidAnswersForQuestions(params.rawAnswers, optIds);
      const incomingComp = filterValidAnswersForQuestions(params.rawAnswers, compIds);
      const savedOpt = filterValidAnswersForQuestions(record.answers, optIds);
      const savedComp = filterValidAnswersForQuestions(record.answers, compIds);
      nextRecord.answers = {
        ...(record.examPhase === 'optional' ? incomingOpt : { ...savedOpt, ...incomingOpt }),
        ...(record.examPhase === 'compulsory' ? incomingComp : { ...savedComp, ...incomingComp }),
      };
    }

    const { updatedCode, submission } = buildSubmissionRecord({
      submissionId: deterministicSubmissionId(nextRecord.id),
      settings,
      questions,
      codeRecord: nextRecord,
      nowIso: params.nowIso,
    });
    tx.setDoc(SUBMISSIONS_COLLECTION, submission.id, { ...submission });
    tx.setDoc(ACCESS_CODES_COLLECTION, updatedCode.id, { ...updatedCode });

    const fullReview = buildQuestionReview(questions, updatedCode, submission);
    return {
      submission: settings.showInstantResults ? redactSubmissionForStudent(submission) : null,
      reviewItems: settings.showInstantResults ? redactReviewItemsForStudent(fullReview) : [],
    };
  });
}

export async function createQuestionTx(
  runTx: RunFirestoreTransaction,
  question: QuestionRecord,
): Promise<QuestionRecord> {
  return runTx(async (tx) => {
    tx.setDoc(QUESTIONS_COLLECTION, question.id, { ...question });
    return question;
  });
}

export async function updateQuestionTx(
  runTx: RunFirestoreTransaction,
  params: {
    id: string;
    prompt: string;
    options: [string, string, string, string];
    correctIndex: 0 | 1 | 2 | 3;
  },
): Promise<QuestionRecord | null> {
  return runTx(async (tx) => {
    const existing = await tx.getDoc<QuestionRecord>(QUESTIONS_COLLECTION, params.id);
    if (!existing) return null;
    const updated: QuestionRecord = {
      ...existing,
      prompt: params.prompt,
      options: params.options,
      correctIndex: params.correctIndex,
    };
    tx.setDoc(QUESTIONS_COLLECTION, updated.id, { ...updated });
    return updated;
  });
}

export async function deleteQuestionTx(
  runTx: RunFirestoreTransaction,
  id: string,
): Promise<boolean> {
  return runTx(async (tx) => {
    const existing = await tx.getDoc<QuestionRecord>(QUESTIONS_COLLECTION, id);
    if (!existing) return false;
    tx.deleteDoc(QUESTIONS_COLLECTION, id);
    return true;
  });
}

export async function updateSettingsTx(
  runTx: RunFirestoreTransaction,
  body: Record<string, unknown>,
): Promise<ExamSettings> {
  return runTx(async (tx) => {
    const existing = await tx.getDoc<Partial<ExamSettings>>(
      PORTAL_CONFIG_COLLECTION,
      SETTINGS_DOC_ID,
    );
    const s = sanitizeExamSettings(existing ?? undefined);

    if (typeof body.portalTitle === 'string' && body.portalTitle.trim()) {
      s.portalTitle = body.portalTitle.trim().slice(0, 100);
    }
    if (typeof body.institutionName === 'string' && body.institutionName.trim()) {
      s.institutionName = body.institutionName.trim().slice(0, 100);
    }
    if (typeof body.durationMinutes === 'number' && body.durationMinutes >= 5 && body.durationMinutes <= 300) {
      s.durationMinutes = Math.round(body.durationMinutes);
    }
    if (
      typeof body.optionalTotalQuestions === 'number' &&
      body.optionalTotalQuestions >= 1 &&
      body.optionalTotalQuestions <= 100
    ) {
      s.optionalTotalQuestions = Math.round(body.optionalTotalQuestions);
    }
    if (
      typeof body.optionalPassScore === 'number' &&
      body.optionalPassScore >= 1 &&
      body.optionalPassScore <= s.optionalTotalQuestions
    ) {
      s.optionalPassScore = Math.round(body.optionalPassScore);
    }
    if (
      typeof body.compulsoryTotalQuestions === 'number' &&
      body.compulsoryTotalQuestions >= 1 &&
      body.compulsoryTotalQuestions <= 150
    ) {
      s.compulsoryTotalQuestions = Math.round(body.compulsoryTotalQuestions);
    }
    if (
      typeof body.compulsoryPassScore === 'number' &&
      body.compulsoryPassScore >= 1 &&
      body.compulsoryPassScore <= s.compulsoryTotalQuestions
    ) {
      s.compulsoryPassScore = Math.round(body.compulsoryPassScore);
    }
    if (typeof body.showInstantResults === 'boolean') {
      s.showInstantResults = body.showInstantResults;
    }

    tx.setDoc(
      PORTAL_CONFIG_COLLECTION,
      SETTINGS_DOC_ID,
      { ...s, schemaVersion: 1 },
      true,
    );
    return s;
  });
}

export async function deleteSubmissionTx(
  runTx: RunFirestoreTransaction,
  params: { id: string; nowIso: string },
): Promise<boolean> {
  return runTx(async (tx) => {
    const target = await tx.getDoc<SubmissionRecord>(SUBMISSIONS_COLLECTION, params.id);
    if (!target) return false;

    const normAdm = normalizeAdmissionNumber(target.admissionNumber);
    const histDocId = toCandidateHistoryDocId(normAdm);
    const [codeRec, existingHist] = await Promise.all([
      tx.getDoc<AccessCodeRecord>(ACCESS_CODES_COLLECTION, target.codeId),
      tx.getDoc<CandidateQuestionHistoryEntry>(CANDIDATE_HISTORY_COLLECTION, histDocId),
    ]);

    if (Array.isArray(target.reviewItems) && target.reviewItems.length > 0) {
      const nextHist = mergeCandidateSeenQuestions(
        existingHist ?? undefined,
        target.reviewItems.map((item) => ({
          id: item.questionId,
          prompt: item.prompt,
          options: item.options,
          correctIndex: item.correctIndex,
        })),
      );
      tx.setDoc(CANDIDATE_HISTORY_COLLECTION, histDocId, {
        admissionNumber: normAdm,
        questionIds: nextHist.questionIds,
        prompts: nextHist.prompts,
        updatedAt: params.nowIso,
      });
    }

    if (codeRec) {
      const clearedCode: AccessCodeRecord = {
        ...normalizeCodeRecord(codeRec),
        resultStatus: null,
        passed: null,
        scoreSummary: null,
        optionalResult: null,
        compulsoryResult: null,
        submissionId: null,
      };
      tx.setDoc(ACCESS_CODES_COLLECTION, clearedCode.id, { ...clearedCode });
    }

    tx.deleteDoc(SUBMISSIONS_COLLECTION, params.id);
    return true;
  });
}

export function isValidSectionId(sectionId: unknown): sectionId is SectionId {
  return (
    sectionId === 'arduino_kit' ||
    sectionId === 'ai_scientist' ||
    sectionId === 'video_maker' ||
    sectionId === 'it_science'
  );
}
