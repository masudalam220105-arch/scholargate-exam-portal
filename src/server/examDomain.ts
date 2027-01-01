import crypto from 'node:crypto';
import {
  COMPULSORY_SECTION_ID,
  evaluateExamOutcome,
  getSectionConfigs,
  gradeSectionQuestions,
  normalizeAdmissionNumber,
  normalizeQuestionPrompt,
  sampleDistinctQuestionsForCandidate,
  type QuestionSignatureInput,
} from '../lib/examRules.ts';
import type {
  AccessCodeRecord,
  AnswerMap,
  ExamSettings,
  OptionalSectionId,
  PublicQuestion,
  QuestionRecord,
  QuestionReviewItem,
  SectionId,
  SubmissionRecord,
} from '../lib/types.ts';
import type { CandidateQuestionHistoryEntry } from './firestoreSync.ts';

export function toPublicQuestion(q: QuestionRecord): PublicQuestion {
  return {
    id: q.id,
    sectionId: q.sectionId,
    prompt: q.prompt,
    options: q.options,
  };
}

export function mergeCandidateSeenQuestions(
  existing: CandidateQuestionHistoryEntry | undefined,
  questions: readonly QuestionSignatureInput[],
): CandidateQuestionHistoryEntry {
  const idSet = new Set(existing?.questionIds ?? []);
  const promptSet = new Set(existing?.prompts ?? []);

  for (const q of questions) {
    if (q.id) idSet.add(q.id);
    const normPrompt = normalizeQuestionPrompt(q.prompt);
    if (normPrompt) promptSet.add(normPrompt);
  }

  return {
    questionIds: Array.from(idSet),
    prompts: Array.from(promptSet),
  };
}

export function extractSeenQuestionsFromCode(
  questions: readonly QuestionRecord[],
  codeRecord: AccessCodeRecord,
): QuestionSignatureInput[] {
  const qById = new Map(questions.map((q) => [q.id, q]));
  const seenQuestions: QuestionSignatureInput[] = [];
  for (const ids of Object.values(codeRecord.questionIdsBySection || {})) {
    if (!Array.isArray(ids)) continue;
    for (const id of ids) {
      const found = qById.get(id);
      if (found) {
        seenQuestions.push(found);
      } else {
        seenQuestions.push({ id, prompt: '', options: [] });
      }
    }
  }
  return seenQuestions;
}

export function collectCandidatePriorHistoryFromCollections(params: {
  questions: readonly QuestionRecord[];
  accessCodes: readonly AccessCodeRecord[];
  submissions: readonly SubmissionRecord[];
  savedHistory?: CandidateQuestionHistoryEntry;
  currentCode: AccessCodeRecord;
}): {
  priorCandidateQuestionIds: string[];
  priorCandidateQuestions: QuestionSignatureInput[];
} {
  const { questions, accessCodes, submissions, savedHistory, currentCode } = params;
  const normalizedAdm = normalizeAdmissionNumber(currentCode.admissionNumber);
  const qById = new Map(questions.map((q) => [q.id, q]));
  const priorIdSet = new Set<string>();
  const priorQuestions: QuestionSignatureInput[] = [];

  if (savedHistory) {
    for (const id of savedHistory.questionIds) {
      priorIdSet.add(id);
      const found = qById.get(id);
      if (found) priorQuestions.push(found);
    }
    for (const normPrompt of savedHistory.prompts) {
      if (normPrompt) {
        priorQuestions.push({ prompt: normPrompt, options: [] });
      }
    }
  }

  for (const c of accessCodes) {
    if (c.id !== currentCode.id && normalizeAdmissionNumber(c.admissionNumber) === normalizedAdm) {
      for (const prevIds of Object.values(c.questionIdsBySection || {})) {
        if (!Array.isArray(prevIds)) continue;
        for (const id of prevIds) {
          priorIdSet.add(id);
          const found = qById.get(id);
          if (found) priorQuestions.push(found);
        }
      }
    }
  }

  for (const s of submissions) {
    if (s.codeId !== currentCode.id && normalizeAdmissionNumber(s.admissionNumber) === normalizedAdm) {
      if (Array.isArray(s.reviewItems)) {
        for (const item of s.reviewItems) {
          priorIdSet.add(item.questionId);
          priorQuestions.push({
            id: item.questionId,
            prompt: item.prompt,
            options: item.options,
            correctIndex: item.correctIndex,
          });
        }
      }
    }
  }

  return {
    priorCandidateQuestionIds: Array.from(priorIdSet),
    priorCandidateQuestions: priorQuestions,
  };
}

export function sampleQuestionsForSection(params: {
  questions: readonly QuestionRecord[];
  accessCodes: readonly AccessCodeRecord[];
  submissions: readonly SubmissionRecord[];
  savedHistory?: CandidateQuestionHistoryEntry;
  currentCode: AccessCodeRecord;
  sectionId: SectionId;
  maxCount: number;
  excludeQuestions?: readonly QuestionRecord[];
}): QuestionRecord[] {
  const {
    questions,
    accessCodes,
    submissions,
    savedHistory,
    currentCode,
    sectionId,
    maxCount,
    excludeQuestions = [],
  } = params;

  const existingAssignedSets = accessCodes
    .filter((c) => c.id !== currentCode.id && Array.isArray(c.questionIdsBySection?.[sectionId]))
    .map((c) => c.questionIdsBySection[sectionId]!);

  const { priorCandidateQuestionIds, priorCandidateQuestions } =
    collectCandidatePriorHistoryFromCollections({
      questions,
      accessCodes,
      submissions,
      savedHistory,
      currentCode,
    });

  return sampleDistinctQuestionsForCandidate({
    allQuestions: questions,
    sectionId,
    maxCount,
    existingAssignedSets,
    excludeQuestions,
    priorCandidateQuestionIds,
    priorCandidateQuestions,
    randomInt: (min, max) => crypto.randomInt(min, max),
  });
}

export function resolveDistinctQuestionsByIds(
  ids: readonly string[],
  qById: Map<string, QuestionRecord>,
  blockedIds: Set<string>,
  blockedPrompts: Set<string>,
): QuestionRecord[] {
  const out: QuestionRecord[] = [];
  for (const id of ids) {
    if (blockedIds.has(id)) continue;
    const q = qById.get(id);
    if (!q) continue;
    const normPrompt = normalizeQuestionPrompt(q.prompt);
    if (normPrompt && blockedPrompts.has(normPrompt)) continue;
    blockedIds.add(id);
    if (normPrompt) blockedPrompts.add(normPrompt);
    out.push(q);
  }
  return out;
}

export function generateRandomAccessCode(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String(crypto.randomInt(0, 10));
  }
  return out;
}

export function generateUnique4DigitCode(existingCodes: readonly AccessCodeRecord[]): string {
  const used = new Set(existingCodes.map((c) => c.accessCode));
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = generateRandomAccessCode(4);
    if (!used.has(candidate)) return candidate;
  }
  return generateRandomAccessCode(4);
}

export function buildExamQuestionsPayload(
  questions: readonly QuestionRecord[],
  codeRecord: AccessCodeRecord,
): {
  optionalQuestions: PublicQuestion[];
  compulsoryQuestions: PublicQuestion[];
} {
  const optId = codeRecord.chosenOptionalSection;
  const optIds = (optId && codeRecord.questionIdsBySection[optId]) || [];
  const compIds = codeRecord.questionIdsBySection[COMPULSORY_SECTION_ID] || [];
  const phase = codeRecord.examPhase || 'optional';

  const qById = new Map(questions.map((q) => [q.id, q]));
  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();

  const resolvedOptional = resolveDistinctQuestionsByIds(optIds, qById, seenIds, seenPrompts);
  const resolvedCompulsory = resolveDistinctQuestionsByIds(compIds, qById, seenIds, seenPrompts);

  return {
    optionalQuestions: phase === 'optional' ? resolvedOptional.map(toPublicQuestion) : [],
    compulsoryQuestions: phase === 'compulsory' ? resolvedCompulsory.map(toPublicQuestion) : [],
  };
}

export function computeRemainingSeconds(codeRecord: AccessCodeRecord, durationMinutes: number): number {
  if (!codeRecord.startedAt) return durationMinutes * 60;
  const elapsedMs = Date.now() - new Date(codeRecord.startedAt).getTime();
  const totalMs = durationMinutes * 60 * 1000;
  return Math.max(0, Math.floor((totalMs - elapsedMs) / 1000));
}

export function sanitizeAnswersInput(raw: unknown): AnswerMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: AnswerMap = {};
  for (const [key, val] of Object.entries(raw)) {
    if (
      typeof key === 'string' &&
      key.length <= 128 &&
      (val === 0 || val === 1 || val === 2 || val === 3)
    ) {
      out[key] = val;
    }
  }
  return out;
}

export function buildQuestionReview(
  questions: readonly QuestionRecord[],
  codeRecord: AccessCodeRecord | undefined,
  submission: SubmissionRecord | null,
): QuestionReviewItem[] {
  if (!submission) return [];
  if (Array.isArray(submission.reviewItems) && submission.reviewItems.length > 0) {
    const seenIds = new Set<string>();
    const seenPrompts = new Set<string>();
    return submission.reviewItems.filter((item) => {
      if (seenIds.has(item.questionId)) return false;
      const normPrompt = normalizeQuestionPrompt(item.prompt);
      if (normPrompt && seenPrompts.has(normPrompt)) return false;
      seenIds.add(item.questionId);
      if (normPrompt) seenPrompts.add(normPrompt);
      return true;
    });
  }
  if (!codeRecord) return [];
  const qById = new Map(questions.map((q) => [q.id, q]));
  const optIds = codeRecord.questionIdsBySection[submission.optionalSectionId] || [];
  const compIds = codeRecord.questionIdsBySection[COMPULSORY_SECTION_ID] || [];
  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();
  const orderedQuestions = [
    ...resolveDistinctQuestionsByIds(optIds, qById, seenIds, seenPrompts),
    ...resolveDistinctQuestionsByIds(compIds, qById, seenIds, seenPrompts),
  ];

  const items: QuestionReviewItem[] = [];
  for (const q of orderedQuestions) {
    const rawSelected = submission.answers[q.id];
    const selectedIndex: 0 | 1 | 2 | 3 | null =
      rawSelected === 0 || rawSelected === 1 || rawSelected === 2 || rawSelected === 3
        ? rawSelected
        : null;
    const status: QuestionReviewItem['status'] =
      selectedIndex === null
        ? 'unanswered'
        : selectedIndex === q.correctIndex
          ? 'correct'
          : 'incorrect';
    items.push({
      questionId: q.id,
      sectionId: q.sectionId,
      prompt: q.prompt,
      options: q.options,
      selectedIndex,
      correctIndex: q.correctIndex,
      status,
    });
  }
  return items;
}

export function applySubmissionOutcomeToCode(
  codeRecord: AccessCodeRecord,
  submission: SubmissionRecord,
): AccessCodeRecord {
  const resultStatus: 'PASS' | 'FAIL' = submission.passed ? 'PASS' : 'FAIL';
  const scoreSummary = `${submission.totalCorrect}/${submission.totalQuestions} (${submission.totalPercentage}%)`;
  return {
    ...codeRecord,
    status: 'submitted',
    submittedAt: codeRecord.submittedAt || submission.submittedAt,
    resultStatus,
    passed: submission.passed,
    scoreSummary,
    optionalResult: `${submission.optionalBreakdown.correct}/${submission.optionalBreakdown.totalPresented} (${submission.optionalBreakdown.passed ? 'PASS' : 'FAIL'})`,
    compulsoryResult: `${submission.compulsoryBreakdown.correct}/${submission.compulsoryBreakdown.totalPresented} (${submission.compulsoryBreakdown.passed ? 'PASS' : 'FAIL'})`,
    submissionId: submission.id,
  };
}

export function buildSubmissionRecord(params: {
  submissionId: string;
  settings: ExamSettings;
  questions: readonly QuestionRecord[];
  codeRecord: AccessCodeRecord;
  nowIso: string;
}): {
  updatedCode: AccessCodeRecord;
  submission: SubmissionRecord;
} {
  const { submissionId, settings, questions, codeRecord, nowIso } = params;
  const optId: OptionalSectionId = codeRecord.chosenOptionalSection ?? 'arduino_kit';
  const configs = getSectionConfigs(settings);
  const optConfig = configs.find((c) => c.id === optId)!;
  const compConfig = configs.find((c) => c.id === COMPULSORY_SECTION_ID)!;

  const qById = new Map(questions.map((q) => [q.id, q]));
  const optIds = codeRecord.questionIdsBySection[optId] || [];
  const compIds = codeRecord.questionIdsBySection[COMPULSORY_SECTION_ID] || [];

  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();
  const optQuestions = resolveDistinctQuestionsByIds(optIds, qById, seenIds, seenPrompts);
  const compQuestions = resolveDistinctQuestionsByIds(compIds, qById, seenIds, seenPrompts);

  const optionalBreakdown = gradeSectionQuestions({
    sectionConfig: optConfig,
    presentedQuestions: optQuestions,
    answers: codeRecord.answers,
  });

  const compulsoryBreakdown = gradeSectionQuestions({
    sectionConfig: compConfig,
    presentedQuestions: compQuestions,
    answers: codeRecord.answers,
  });

  const outcome = evaluateExamOutcome(optionalBreakdown, compulsoryBreakdown);
  const startedAt = codeRecord.startedAt || nowIso;
  const durationUsedSeconds = Math.max(
    0,
    Math.floor((new Date(nowIso).getTime() - new Date(startedAt).getTime()) / 1000),
  );

  const resultStatus: 'PASS' | 'FAIL' = outcome.passed ? 'PASS' : 'FAIL';
  const scoreSummary = `${outcome.totalCorrect}/${outcome.totalQuestions} (${outcome.totalPercentage}%)`;

  const submission: SubmissionRecord = {
    id: submissionId,
    codeId: codeRecord.id,
    admissionNumber: codeRecord.admissionNumber,
    studentName: codeRecord.studentName,
    optionalSectionId: optId,
    optionalBreakdown,
    compulsoryBreakdown,
    totalCorrect: outcome.totalCorrect,
    totalQuestions: outcome.totalQuestions,
    totalPassTarget: outcome.totalPassTarget,
    totalPercentage: outcome.totalPercentage,
    passed: outcome.passed,
    resultStatus,
    scoreSummary,
    startedAt,
    submittedAt: nowIso,
    durationUsedSeconds,
    answers: { ...codeRecord.answers },
  };

  submission.reviewItems = buildQuestionReview(questions, codeRecord, submission);

  const updatedCode = applySubmissionOutcomeToCode(
    {
      ...codeRecord,
      status: 'submitted',
      submittedAt: nowIso,
    },
    submission,
  );

  return { updatedCode, submission };
}
