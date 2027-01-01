import type {
  AnswerMap,
  ExamSettings,
  FullBankReport,
  OptionalSectionId,
  ParsedBulkQuestion,
  QuestionRecord,
  QuestionReviewItem,
  SectionConfig,
  SectionId,
  SectionReportEntry,
  SectionScoreBreakdown,
  SubmissionRecord,
} from './types';

export const OPTIONAL_SECTION_IDS: readonly OptionalSectionId[] = [
  'arduino_kit',
  'ai_scientist',
  'video_maker',
] as const;

export const COMPULSORY_SECTION_ID: SectionId = 'it_science';

export const DEFAULT_EXAM_SETTINGS: ExamSettings = {
  portalTitle: 'STEM & IT Entrance Assessment',
  institutionName: 'ScholarGate Examination Board',
  durationMinutes: 60,
  optionalTotalQuestions: 40,
  optionalPassScore: 30,
  compulsoryTotalQuestions: 60,
  compulsoryPassScore: 40,
  showInstantResults: true,
};

export function getSectionConfigs(settings: ExamSettings = DEFAULT_EXAM_SETTINGS): SectionConfig[] {
  return [
    {
      id: 'arduino_kit',
      title: 'Arduino Kit',
      shortTitle: 'Arduino Kit',
      kind: 'optional',
      description: 'Microcontrollers, sensors, PWM, serial protocols, and circuit logic.',
      totalQuestions: settings.optionalTotalQuestions,
      passScore: settings.optionalPassScore,
    },
    {
      id: 'ai_scientist',
      title: 'AI Scientist',
      shortTitle: 'AI Scientist',
      kind: 'optional',
      description: 'Machine learning fundamentals, neural networks, data science, and AI ethics.',
      totalQuestions: settings.optionalTotalQuestions,
      passScore: settings.optionalPassScore,
    },
    {
      id: 'video_maker',
      title: 'Video Maker',
      shortTitle: 'Video Maker',
      kind: 'optional',
      description: 'Cinematography, frame rates, audio mixing, color grading, and editing workflows.',
      totalQuestions: settings.optionalTotalQuestions,
      passScore: settings.optionalPassScore,
    },
    {
      id: 'it_science',
      title: 'IT & Science Department',
      shortTitle: 'IT & Science',
      kind: 'compulsory',
      description: 'Core computer science, networking, physics, mathematics, and scientific reasoning.',
      totalQuestions: settings.compulsoryTotalQuestions,
      passScore: settings.compulsoryPassScore,
    },
  ];
}

export function isOptionalSectionId(value: string): value is OptionalSectionId {
  return (OPTIONAL_SECTION_IDS as readonly string[]).includes(value);
}

export function normalizeAdmissionNumber(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

export function normalizeAccessCode(value: string): string {
  return value.trim().replace(/\D+/g, '');
}

export function formatAccessCodeDisplay(code: string): string {
  return normalizeAccessCode(code);
}

export function countAnsweredForQuestions(
  answers: AnswerMap,
  questionIds: readonly string[],
): number {
  const idSet = new Set(questionIds);
  let count = 0;
  for (const [qId, opt] of Object.entries(answers)) {
    if (idSet.has(qId) && (opt === 0 || opt === 1 || opt === 2 || opt === 3)) {
      count += 1;
    }
  }
  return count;
}

export function filterValidAnswersForQuestions(
  answers: AnswerMap,
  questionIds: readonly string[],
): AnswerMap {
  const idSet = new Set(questionIds);
  const out: AnswerMap = {};
  for (const [qId, val] of Object.entries(answers)) {
    if (idSet.has(qId) && (val === 0 || val === 1 || val === 2 || val === 3)) {
      out[qId] = val;
    }
  }
  return out;
}

export interface QuestionSignatureInput {
  id?: string;
  prompt: string;
  options: readonly string[];
  correctIndex?: number | null;
}

interface PreparedQuestionSignature {
  id: string;
  normPrompt: string;
  fullFormSubject: string | null;
  oddOneOut: boolean;
  promptTokens: Set<string>;
  normAnswer: string;
  answerWords: string[];
  answerTokens: Set<string>;
  normOptions: Set<string>;
}

const PROMPT_STOPWORDS = new Set([
  'what', 'which', 'who', 'where', 'when', 'why', 'how',
  'is', 'are', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will',
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by', 'into', 'about',
  'and', 'or', 'that', 'this', 'these', 'those', 'it', 'its', 'one', 'another',
  'used', 'use', 'using', 'mainly', 'commonly', 'generally', 'usually', 'following',
  'called', 'known', 'refer', 'mean', 'means', 'meaning', 'purpose', 'function', 'main', 'primary',
  'example', 'type', 'kind', 'sequence', 'help', 'helps',
]);

export function normalizeQuestionPrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeOptionText(opt: string): string {
  return opt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeKeepCompound(text: string): string {
  return text
    .toLowerCase()
    .replace(/([a-z0-9])-([a-z0-9])/g, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractContentTokens(text: string): Set<string> {
  return new Set(
    normalizeKeepCompound(text)
      .split(' ')
      .filter((word) => word.length > 0 && !PROMPT_STOPWORDS.has(word)),
  );
}

function tokenJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

function tokenOverlapCount(a: Set<string>, b: Set<string>): number {
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  return intersection;
}

function extractFullFormSubject(normPrompt: string): string | null {
  const fullFormMatch = normPrompt.match(/full form of ([a-z0-9]+)/);
  if (fullFormMatch) return fullFormMatch[1];
  const standForMatch = normPrompt.match(/what does ([a-z0-9]+) stand for/);
  if (standForMatch) return standForMatch[1];
  return null;
}

function prepareQuestionSignature(input: QuestionSignatureInput): PreparedQuestionSignature {
  const normPrompt = normalizeQuestionPrompt(input.prompt);
  const answerRaw =
    typeof input.correctIndex === 'number' ? input.options[input.correctIndex] ?? '' : '';
  const normAnswer = normalizeOptionText(answerRaw);
  const answerWords = normAnswer ? normAnswer.split(' ').filter(Boolean) : [];
  return {
    id: input.id ?? '',
    normPrompt,
    fullFormSubject: extractFullFormSubject(normPrompt),
    oddOneOut: normPrompt.includes('odd one out') || normPrompt.includes('different from the others'),
    promptTokens: extractContentTokens(input.prompt),
    normAnswer,
    answerWords,
    answerTokens: extractContentTokens(answerRaw),
    normOptions: new Set(input.options.map(normalizeOptionText).filter(Boolean)),
  };
}

function sharesMajorityPreparedOptions(
  a: PreparedQuestionSignature,
  b: PreparedQuestionSignature,
): boolean {
  if (a.normOptions.size < 3 || b.normOptions.size < 3) return false;
  let shared = 0;
  for (const opt of b.normOptions) {
    if (a.normOptions.has(opt)) {
      shared += 1;
      if (shared >= 3) return true;
    }
  }
  return false;
}

function isReverseDefinitionPrepared(
  a: PreparedQuestionSignature,
  b: PreparedQuestionSignature,
): boolean {
  const checkOneWay = (
    termWords: string[],
    defPromptTokens: Set<string>,
    termPromptTokens: Set<string>,
    defAnswerTokens: Set<string>,
  ): boolean => {
    if (termWords.length === 0 || termWords.length > 2 || /^\d+$/.test(termWords.join(''))) {
      return false;
    }
    if (!termWords.every((w) => w.length >= 3 && termPromptTokens.has(w))) return false;
    let overlap = 0;
    for (const token of defPromptTokens) {
      if (defAnswerTokens.has(token)) overlap += 1;
    }
    return overlap >= 1 && tokenJaccard(termPromptTokens, defPromptTokens) >= 0.25;
  };

  return (
    (Boolean(b.normAnswer) &&
      checkOneWay(b.answerWords, b.promptTokens, a.promptTokens, a.answerTokens)) ||
    (Boolean(a.normAnswer) &&
      checkOneWay(a.answerWords, a.promptTokens, b.promptTokens, b.answerTokens))
  );
}

function arePreparedSignaturesNearDuplicate(
  a: PreparedQuestionSignature,
  b: PreparedQuestionSignature,
): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  if (a.normPrompt && a.normPrompt === b.normPrompt) return true;
  if (a.fullFormSubject && b.fullFormSubject && a.fullFormSubject === b.fullFormSubject) return true;

  const promptJac = tokenJaccard(a.promptTokens, b.promptTokens);
  const sameAnswer = Boolean(a.normAnswer && b.normAnswer && a.normAnswer === b.normAnswer);
  const ansJac = tokenJaccard(a.answerTokens, b.answerTokens);
  const ansOverlap = tokenOverlapCount(a.answerTokens, b.answerTokens);

  if (promptJac >= 0.65 && (sameAnswer || ansJac >= 0.45)) return true;

  if (promptJac >= 0.5 && (sameAnswer || ansJac >= 0.45 || (ansOverlap >= 2 && ansJac >= 0.3))) {
    return true;
  }

  if (a.normAnswer && b.normAnswer && isReverseDefinitionPrepared(a, b)) {
    return true;
  }

  if (
    sharesMajorityPreparedOptions(a, b) &&
    ((sameAnswer && promptJac >= 0.35) || (a.oddOneOut && b.oddOneOut))
  ) {
    return true;
  }

  return false;
}

export function areQuestionsNearDuplicate(
  a: QuestionSignatureInput,
  b: QuestionSignatureInput,
): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  const promptA = normalizeQuestionPrompt(a.prompt);
  const promptB = normalizeQuestionPrompt(b.prompt);
  if (promptA && promptA === promptB) return true;
  return arePreparedSignaturesNearDuplicate(
    prepareQuestionSignature(a),
    prepareQuestionSignature(b),
  );
}

export function fisherYatesShuffle<T>(
  items: readonly T[],
  randomInt: (minInclusive: number, maxExclusive: number) => number = (min, max) =>
    min + Math.floor(Math.random() * (max - min)),
): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function sampleDistinctQuestionsForCandidate(params: {
  allQuestions: readonly QuestionRecord[];
  sectionId: SectionId;
  maxCount: number;
  existingAssignedSets?: readonly (readonly string[])[];
  excludeQuestions?: readonly QuestionSignatureInput[];
  priorCandidateQuestionIds?: readonly string[];
  priorCandidateQuestions?: readonly QuestionSignatureInput[];
  randomInt?: (minInclusive: number, maxExclusive: number) => number;
}): QuestionRecord[] {
  const {
    allQuestions,
    sectionId,
    maxCount,
    existingAssignedSets = [],
    excludeQuestions = [],
    priorCandidateQuestionIds = [],
    priorCandidateQuestions = [],
    randomInt = (min, max) => min + Math.floor(Math.random() * (max - min)),
  } = params;

  if (maxCount <= 0) return [];

  // Deduplicate exact IDs and exact normalized prompts up front
  const seenIds = new Set<string>();
  const seenPrompts = new Set<string>();
  const uniquePool: QuestionRecord[] = [];
  for (const q of allQuestions) {
    if (q.sectionId !== sectionId) continue;
    const normPrompt = normalizeQuestionPrompt(q.prompt);
    if (seenIds.has(q.id) || (normPrompt && seenPrompts.has(normPrompt))) continue;
    seenIds.add(q.id);
    if (normPrompt) seenPrompts.add(normPrompt);
    uniquePool.push(q);
  }

  if (uniquePool.length <= 1) {
    return uniquePool.slice(0, maxCount);
  }

  const targetCount = Math.min(maxCount, uniquePool.length);

  // Precompute signatures once for sub-millisecond near-duplicate filtering
  const poolSigById = new Map<string, PreparedQuestionSignature>();
  for (const q of uniquePool) {
    poolSigById.set(q.id, prepareQuestionSignature(q));
  }
  const excludeSigs = excludeQuestions.map(prepareQuestionSignature);
  const priorSigs = priorCandidateQuestions.map(prepareQuestionSignature);

  // Count usage across other candidates, and heavily penalize questions/prompts seen by this candidate before
  const usageCounts = new Map<string, number>();
  const existingSignatures = new Set<string>();
  const priorCandidateIdSet = new Set(priorCandidateQuestionIds);

  for (const q of uniquePool) {
    const qSig = poolSigById.get(q.id)!;
    const seenBeforeByCandidate =
      priorCandidateIdSet.has(q.id) ||
      priorSigs.some((prior) => arePreparedSignaturesNearDuplicate(qSig, prior));
    usageCounts.set(q.id, seenBeforeByCandidate ? 1_000_000 : 0);
  }
  for (const assigned of existingAssignedSets) {
    if (!Array.isArray(assigned) || assigned.length === 0) continue;
    existingSignatures.add(assigned.join(','));
    for (const qId of assigned) {
      if (usageCounts.has(qId)) {
        usageCounts.set(qId, (usageCounts.get(qId) ?? 0) + 1);
      }
    }
  }

  // Group pool by usage count ascending and shuffle each tier randomly
  const tierMap = new Map<number, QuestionRecord[]>();
  for (const q of uniquePool) {
    const count = usageCounts.get(q.id) ?? 0;
    const bucket = tierMap.get(count);
    if (bucket) {
      bucket.push(q);
    } else {
      tierMap.set(count, [q]);
    }
  }

  const orderedCandidates: QuestionRecord[] = [];
  const sortedTiers = Array.from(tierMap.keys()).sort((a, b) => a - b);
  for (const tier of sortedTiers) {
    orderedCandidates.push(...fisherYatesShuffle(tierMap.get(tier)!, randomInt));
  }

  // Pass 1: strictly exclude any cross-stage or same-section near-duplicate (never discards the clean pool!)
  const selected: QuestionRecord[] = [];
  const selectedSigs: PreparedQuestionSignature[] = [];
  const selectedIds = new Set<string>();
  for (const candidate of orderedCandidates) {
    if (selected.length >= targetCount) break;
    const cSig = poolSigById.get(candidate.id)!;
    if (excludeSigs.some((ex) => arePreparedSignaturesNearDuplicate(cSig, ex))) continue;
    if (selectedSigs.some((picked) => arePreparedSignaturesNearDuplicate(cSig, picked))) continue;
    selected.push(candidate);
    selectedSigs.push(cSig);
    selectedIds.add(candidate.id);
  }

  // Pass 2: only if the unique non-overlapping pool genuinely has fewer than targetCount questions,
  // fill the remaining shortfall without introducing exact ID/prompt duplicates in the paper.
  if (selected.length < targetCount) {
    const selectedPrompts = new Set(
      selectedSigs.map((s) => s.normPrompt).filter(Boolean),
    );
    const excludedIds = new Set(excludeSigs.map((s) => s.id).filter(Boolean));
    const excludedPrompts = new Set(
      excludeSigs.map((s) => s.normPrompt).filter(Boolean),
    );

    const remaining = orderedCandidates.filter((candidate) => {
      if (selectedIds.has(candidate.id)) return false;
      const normPrompt = poolSigById.get(candidate.id)!.normPrompt;
      if (normPrompt && selectedPrompts.has(normPrompt)) return false;
      return true;
    });

    // Prefer candidates that at least avoid exact ID/prompt overlap with excludeQuestions
    const preferredRemaining = [
      ...remaining.filter((c) => {
        const np = poolSigById.get(c.id)!.normPrompt;
        return !excludedIds.has(c.id) && !(np && excludedPrompts.has(np));
      }),
      ...remaining.filter((c) => {
        const np = poolSigById.get(c.id)!.normPrompt;
        return excludedIds.has(c.id) || Boolean(np && excludedPrompts.has(np));
      }),
    ];

    for (const candidate of preferredRemaining) {
      if (selected.length >= targetCount) break;
      const normPrompt = poolSigById.get(candidate.id)!.normPrompt;
      if (selectedIds.has(candidate.id) || (normPrompt && selectedPrompts.has(normPrompt))) continue;
      selected.push(candidate);
      selectedIds.add(candidate.id);
      if (normPrompt) selectedPrompts.add(normPrompt);
    }
  }

  // Shuffle the final selected subset so questions never appear in sequential or tiered order
  let arranged = fisherYatesShuffle(selected, randomInt);
  const sequentialIds = uniquePool.slice(0, selected.length).map((q) => q.id).join(',');

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const sig = arranged.map((q) => q.id).join(',');
    const isSequential = arranged.length > 1 && sig === sequentialIds;
    const isDuplicateOrder = existingSignatures.has(sig);
    if (!isSequential && !isDuplicateOrder) {
      break;
    }
    arranged = fisherYatesShuffle(arranged, randomInt);
  }

  return arranged;
}

export function gradeSectionQuestions(params: {
  sectionConfig: SectionConfig;
  presentedQuestions: readonly QuestionRecord[];
  answers: AnswerMap;
}): SectionScoreBreakdown {
  const { sectionConfig, presentedQuestions, answers } = params;
  const questionIds = presentedQuestions.map((q) => q.id);
  const validAnswers = filterValidAnswersForQuestions(answers, questionIds);
  const effectivePassScore = Math.min(sectionConfig.passScore, presentedQuestions.length);

  let attempted = 0;
  let correct = 0;
  let wrong = 0;

  for (const question of presentedQuestions) {
    const selected = validAnswers[question.id];
    if (selected === 0 || selected === 1 || selected === 2 || selected === 3) {
      attempted += 1;
      if (selected === question.correctIndex) {
        correct += 1;
      } else {
        wrong += 1;
      }
    }
  }

  const totalPresented = presentedQuestions.length;
  const denominator = totalPresented > 0 ? totalPresented : 1;
  const percentage = Math.round((correct / denominator) * 1000) / 10;
  const passed = correct >= effectivePassScore;

  return {
    sectionId: sectionConfig.id,
    sectionTitle: sectionConfig.title,
    kind: sectionConfig.kind,
    totalPresented,
    passScore: effectivePassScore,
    passed,
    attempted,
    correct,
    wrong,
    percentage,
  };
}

export function evaluateExamOutcome(
  optionalBreakdown: SectionScoreBreakdown,
  compulsoryBreakdown: SectionScoreBreakdown,
): {
  passed: boolean;
  totalCorrect: number;
  totalQuestions: number;
  totalPassTarget: number;
  totalPercentage: number;
} {
  const totalCorrect = optionalBreakdown.correct + compulsoryBreakdown.correct;
  const totalQuestions = optionalBreakdown.totalPresented + compulsoryBreakdown.totalPresented;
  const totalPassTarget = optionalBreakdown.passScore + compulsoryBreakdown.passScore;
  const totalPercentage =
    totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 1000) / 10 : 0;

  return {
    passed: optionalBreakdown.passed && compulsoryBreakdown.passed,
    totalCorrect,
    totalQuestions,
    totalPassTarget,
    totalPercentage,
  };
}

export function buildFullBankReport(
  submission: SubmissionRecord,
  sectionConfigs: readonly SectionConfig[] = getSectionConfigs(),
): FullBankReport {
  const opt = submission.optionalBreakdown;
  const comp = submission.compulsoryBreakdown;

  const sections: SectionReportEntry[] = sectionConfigs.map((cfg) => {
    if (cfg.id === opt.sectionId) {
      const unanswered = Math.max(0, opt.totalPresented - opt.attempted);
      const couldNotAnswer = Math.max(0, opt.totalPresented - opt.correct);
      return {
        sectionId: cfg.id,
        sectionTitle: cfg.title,
        kind: cfg.kind,
        selected: true,
        totalQuestions: opt.totalPresented,
        attempted: opt.attempted,
        correct: opt.correct,
        wrong: opt.wrong,
        unanswered,
        couldNotAnswer,
        passScore: opt.passScore,
        passed: opt.passed,
        percentage: opt.percentage,
      };
    }

    if (cfg.id === comp.sectionId) {
      const unanswered = Math.max(0, comp.totalPresented - comp.attempted);
      const couldNotAnswer = Math.max(0, comp.totalPresented - comp.correct);
      return {
        sectionId: cfg.id,
        sectionTitle: cfg.title,
        kind: cfg.kind,
        selected: true,
        totalQuestions: comp.totalPresented,
        attempted: comp.attempted,
        correct: comp.correct,
        wrong: comp.wrong,
        unanswered,
        couldNotAnswer,
        passScore: comp.passScore,
        passed: comp.passed,
        percentage: comp.percentage,
      };
    }

    return {
      sectionId: cfg.id,
      sectionTitle: cfg.title,
      kind: cfg.kind,
      selected: false,
      totalQuestions: cfg.totalQuestions,
      attempted: 0,
      correct: 0,
      wrong: 0,
      unanswered: cfg.totalQuestions,
      couldNotAnswer: cfg.totalQuestions,
      passScore: cfg.passScore,
      passed: false,
      percentage: 0,
    };
  });

  const totalBankQuestions = sections.reduce((sum, s) => sum + s.totalQuestions, 0);
  const examQuestionsCount = submission.totalQuestions;
  const answeredCorrectly = submission.totalCorrect;
  const examAttempted = opt.attempted + comp.attempted;
  const examWrong = opt.wrong + comp.wrong;
  const examUnanswered = Math.max(0, examQuestionsCount - examAttempted);
  const examCouldNotAnswer = Math.max(0, examQuestionsCount - answeredCorrectly);
  const bankCouldNotAnswer = Math.max(0, totalBankQuestions - answeredCorrectly);

  return {
    totalBankQuestions,
    examQuestionsCount,
    answeredCorrectly,
    examAttempted,
    examWrong,
    examUnanswered,
    examCouldNotAnswer,
    bankCouldNotAnswer,
    sections,
  };
}


export function parseBulkQuestions(rawInput: string): {
  questions: ParsedBulkQuestion[];
  errors: string[];
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { questions: [], errors: ['Paste JSON or formatted MCQ text before importing.'] };
  }

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        return { questions: [], errors: ['JSON input must be an array of question objects.'] };
      }
      const questions: ParsedBulkQuestion[] = [];
      const errors: string[] = [];

      parsed.forEach((item, index) => {
        const rowNum = index + 1;
        if (!item || typeof item !== 'object') {
          errors.push(`Item #${rowNum}: Must be an object.`);
          return;
        }
        const prompt =
          typeof item.prompt === 'string'
            ? item.prompt.trim()
            : typeof item.question === 'string'
              ? item.question.trim()
              : '';
        const rawOptions = Array.isArray(item.options) ? item.options : [];
        if (!prompt) {
          errors.push(`Item #${rowNum}: Missing question prompt.`);
          return;
        }
        if (
          rawOptions.length !== 4 ||
          rawOptions.some((o: unknown) => typeof o !== 'string' || !o.trim())
        ) {
          errors.push(`Item #${rowNum}: Must provide exactly 4 non-empty options.`);
          return;
        }
        let correctIndex = -1;
        if (typeof item.correctIndex === 'number' && [0, 1, 2, 3].includes(item.correctIndex)) {
          correctIndex = item.correctIndex;
        } else if (typeof item.answer === 'string') {
          const letter = item.answer.trim().toUpperCase();
          const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
          if (letter in map) {
            correctIndex = map[letter];
          }
        }
        if (correctIndex < 0 || correctIndex > 3) {
          errors.push(`Item #${rowNum}: Invalid correctIndex (0-3) or answer (A-D).`);
          return;
        }
        questions.push({
          prompt,
          options: [
            rawOptions[0].trim(),
            rawOptions[1].trim(),
            rawOptions[2].trim(),
            rawOptions[3].trim(),
          ],
          correctIndex: correctIndex as 0 | 1 | 2 | 3,
        });
      });

      return { questions, errors };
    } catch {
      return { questions: [], errors: ['Invalid JSON syntax.'] };
    }
  }

  const lines = trimmed.split(/\r?\n/);
  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
      continue;
    }
    const startsNewQuestion = /^(?:Q\d*[:.]|\d+[.)])\s+/i.test(line);
    if (startsNewQuestion && currentBlock.some((l) => /^(?:Answer|Ans)[:\s]/i.test(l))) {
      blocks.push(currentBlock);
      currentBlock = [line];
    } else {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  const questions: ParsedBulkQuestion[] = [];
  const errors: string[] = [];
  const letterMap: Record<string, 0 | 1 | 2 | 3> = { A: 0, B: 1, C: 2, D: 3 };

  blocks.forEach((block, index) => {
    const blockNum = index + 1;
    let prompt = '';
    const options: Partial<Record<'A' | 'B' | 'C' | 'D', string>> = {};
    let answerLetter: string | null = null;

    for (const line of block) {
      const optMatch = line.match(/^([A-D])[).:]\s*(.+)$/i);
      const ansMatch = line.match(/^(?:Answer|Ans|Correct)\s*[:\-]\s*([A-D])$/i);

      if (ansMatch) {
        answerLetter = ansMatch[1].toUpperCase();
      } else if (optMatch) {
        const letter = optMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
        options[letter] = optMatch[2].trim();
      } else if (!prompt) {
        prompt = line.replace(/^(?:Q\d*[:.]|\d+[.)])\s*/i, '').trim();
      } else {
        prompt = `${prompt} ${line}`.trim();
      }
    }

    if (!prompt) {
      errors.push(`Block #${blockNum}: Missing question text.`);
      return;
    }
    if (!options.A || !options.B || !options.C || !options.D) {
      errors.push(
        `Block #${blockNum} ("${prompt.slice(0, 32)}..."): Missing one or more options A-D.`,
      );
      return;
    }
    if (!answerLetter || !(answerLetter in letterMap)) {
      errors.push(
        `Block #${blockNum} ("${prompt.slice(0, 32)}..."): Missing "Answer: A/B/C/D" line.`,
      );
      return;
    }

    questions.push({
      prompt,
      options: [options.A, options.B, options.C, options.D],
      correctIndex: letterMap[answerLetter],
    });
  });

  return { questions, errors };
}

export function redactReviewItemsForStudent(
  items: readonly QuestionReviewItem[],
): QuestionReviewItem[] {
  return items.map((item) =>
    item.status === 'unanswered' || item.selectedIndex === null
      ? { ...item, correctIndex: null }
      : { ...item },
  );
}

export function redactSubmissionForStudent(
  submission: SubmissionRecord | null | undefined,
): SubmissionRecord | null {
  if (!submission) return null;
  if (!Array.isArray(submission.reviewItems)) {
    return submission;
  }
  return {
    ...submission,
    reviewItems: redactReviewItemsForStudent(submission.reviewItems),
  };
}

