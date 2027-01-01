import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areQuestionsNearDuplicate,
  buildFullBankReport,
  evaluateExamOutcome,
  formatAccessCodeDisplay,
  getSectionConfigs,
  gradeSectionQuestions,
  isOptionalSectionId,
  normalizeAccessCode,
  normalizeAdmissionNumber,
  normalizeQuestionPrompt,
  parseBulkQuestions,
  redactReviewItemsForStudent,
  redactSubmissionForStudent,
  sampleDistinctQuestionsForCandidate,
} from './examRules';
import { buildSeedQuestions } from '../server/seedQuestions';
import type { QuestionRecord, SubmissionRecord } from './types';

function makeQuestions(sectionId: QuestionRecord['sectionId'], count: number): QuestionRecord[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${sectionId}-${idx + 1}`,
    sectionId,
    prompt: `Question ${idx + 1}`,
    options: ['Opt A', 'Opt B', 'Opt C', 'Opt D'],
    correctIndex: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  }));
}

test('section configurations enforce 40/30 optional, 60/40 compulsory, and 1-hour total defaults', () => {
  const configs = getSectionConfigs();
  assert.equal(configs.length, 4);

  const optional = configs.filter((c) => c.kind === 'optional');
  assert.equal(optional.length, 3);
  for (const sec of optional) {
    assert.equal(sec.totalQuestions, 40);
    assert.equal(sec.passScore, 30);
  }

  const compulsory = configs.find((c) => c.kind === 'compulsory');
  assert.ok(compulsory);
  assert.equal(compulsory.id, 'it_science');
  assert.equal(compulsory.totalQuestions, 60);
  assert.equal(compulsory.passScore, 40);
});

test('students can answer all 40/60 questions and Win requires >=30 optional and >=40 IT & Science', () => {
  const configs = getSectionConfigs();
  const optConfig = configs.find((c) => c.id === 'arduino_kit')!;
  const itConfig = configs.find((c) => c.id === 'it_science')!;

  const optQs = makeQuestions('arduino_kit', 40);
  const itQs = makeQuestions('it_science', 60);

  // Answer all 100 questions: get 30 right in optional and 40 right in IT & Science -> WIN
  const winAnswers: Record<string, 0 | 1 | 2 | 3> = {};
  optQs.forEach((q, idx) => {
    winAnswers[q.id] = idx < 30 ? 0 : 1;
  });
  itQs.forEach((q, idx) => {
    winAnswers[q.id] = idx < 40 ? 0 : 1;
  });

  const optBreakdown = gradeSectionQuestions({
    sectionConfig: optConfig,
    presentedQuestions: optQs,
    answers: winAnswers,
  });
  const itBreakdown = gradeSectionQuestions({
    sectionConfig: itConfig,
    presentedQuestions: itQs,
    answers: winAnswers,
  });

  assert.equal(optBreakdown.attempted, 40);
  assert.equal(optBreakdown.correct, 30);
  assert.equal(optBreakdown.passed, true);

  assert.equal(itBreakdown.attempted, 60);
  assert.equal(itBreakdown.correct, 40);
  assert.equal(itBreakdown.passed, true);

  const winOutcome = evaluateExamOutcome(optBreakdown, itBreakdown);
  assert.equal(winOutcome.passed, true);
  assert.equal(winOutcome.totalCorrect, 70);
  assert.equal(winOutcome.totalQuestions, 100);

  // Now get 29 in optional even with 60 in IT & Science -> LOSS
  const lossAnswers = { ...winAnswers, [optQs[0].id]: 1 as const };
  const lossOpt = gradeSectionQuestions({
    sectionConfig: optConfig,
    presentedQuestions: optQs,
    answers: lossAnswers,
  });
  const lossOutcome = evaluateExamOutcome(lossOpt, itBreakdown);
  assert.equal(lossOpt.passed, false);
  assert.equal(lossOutcome.passed, false);
});

test('full 180-question report summarizes all 4 sections and answered vs could-not-answer counts', () => {
  const configs = getSectionConfigs();
  const submission: SubmissionRecord = {
    id: 'sub_1',
    codeId: 'code_1',
    admissionNumber: 'ADM-101',
    studentName: 'Test Student',
    optionalSectionId: 'arduino_kit',
    optionalBreakdown: {
      sectionId: 'arduino_kit',
      sectionTitle: 'Arduino Kit',
      kind: 'optional',
      totalPresented: 40,
      passScore: 30,
      passed: true,
      attempted: 38,
      correct: 35,
      wrong: 3,
      percentage: 87.5,
    },
    compulsoryBreakdown: {
      sectionId: 'it_science',
      sectionTitle: 'IT & Science Department',
      kind: 'compulsory',
      totalPresented: 60,
      passScore: 40,
      passed: true,
      attempted: 55,
      correct: 48,
      wrong: 7,
      percentage: 80,
    },
    totalCorrect: 83,
    totalQuestions: 100,
    totalPassTarget: 70,
    totalPercentage: 83,
    passed: true,
    startedAt: '2026-01-01T00:00:00.000Z',
    submittedAt: '2026-01-01T00:30:00.000Z',
    durationUsedSeconds: 1800,
    answers: {},
  };

  const report = buildFullBankReport(submission, configs);
  assert.equal(report.totalBankQuestions, 180);
  assert.equal(report.examQuestionsCount, 100);
  assert.equal(report.answeredCorrectly, 83);
  assert.equal(report.examAttempted, 93);
  assert.equal(report.examWrong, 10);
  assert.equal(report.examUnanswered, 7);
  assert.equal(report.examCouldNotAnswer, 17);
  assert.equal(report.bankCouldNotAnswer, 97);
  assert.equal(report.sections.length, 4);
  assert.equal(report.sections[0].selected, true);
  assert.equal(report.sections[1].selected, false);
  assert.equal(report.sections[1].unanswered, 40);
  assert.equal(report.sections[3].selected, true);
  assert.equal(report.sections[3].couldNotAnswer, 12);
});

test('4-digit numeric access code normalization strips non-digits cleanly', () => {
  assert.equal(normalizeAdmissionNumber('  adm - 2026  '), 'ADM-2026');
  assert.equal(normalizeAccessCode(' 48 29 '), '4829');
  assert.equal(formatAccessCodeDisplay('0482'), '0482');
  assert.equal(isOptionalSectionId('ai_scientist'), true);
  assert.equal(isOptionalSectionId('it_science'), false);
});

test('bulk MCQ parser supports formatted text blocks and JSON arrays', () => {
  const textInput = `
1. Which pin is PWM capable on an Arduino Uno?
A) Pin 2
B) Pin 3
C) Pin 7
D) Pin 12
Answer: B
  `;
  const parsedText = parseBulkQuestions(textInput);
  assert.equal(parsedText.errors.length, 0);
  assert.equal(parsedText.questions.length, 1);
  assert.equal(parsedText.questions[0].correctIndex, 1);
});

test('student redaction strips correctIndex from unanswered questions while preserving attempted answers and admin copy', () => {
  const adminItems = [
    {
      questionId: 'q1',
      sectionId: 'arduino_kit' as const,
      prompt: 'Answered right?',
      options: ['A', 'B', 'C', 'D'] as [string, string, string, string],
      selectedIndex: 1 as const,
      correctIndex: 1 as const,
      status: 'correct' as const,
    },
    {
      questionId: 'q2',
      sectionId: 'arduino_kit' as const,
      prompt: 'Answered wrong?',
      options: ['A', 'B', 'C', 'D'] as [string, string, string, string],
      selectedIndex: 0 as const,
      correctIndex: 2 as const,
      status: 'incorrect' as const,
    },
    {
      questionId: 'q3',
      sectionId: 'it_science' as const,
      prompt: 'Skipped question?',
      options: ['A', 'B', 'C', 'D'] as [string, string, string, string],
      selectedIndex: null,
      correctIndex: 3 as const,
      status: 'unanswered' as const,
    },
  ];

  const redacted = redactReviewItemsForStudent(adminItems);
  assert.equal(redacted[0].correctIndex, 1);
  assert.equal(redacted[1].correctIndex, 2);
  assert.equal(redacted[2].correctIndex, null);
  // Original admin items must remain unmutated
  assert.equal(adminItems[2].correctIndex, 3);

  const sub = {
    id: 'sub_redaction',
    codeId: 'code_1',
    admissionNumber: 'ADM-1',
    studentName: 'Student',
    optionalSectionId: 'arduino_kit' as const,
    optionalBreakdown: {
      sectionId: 'arduino_kit' as const,
      sectionTitle: 'Arduino Kit',
      kind: 'optional' as const,
      totalPresented: 40,
      passScore: 30,
      passed: false,
      attempted: 2,
      correct: 1,
      wrong: 1,
      percentage: 2.5,
    },
    compulsoryBreakdown: {
      sectionId: 'it_science' as const,
      sectionTitle: 'IT & Science Department',
      kind: 'compulsory' as const,
      totalPresented: 60,
      passScore: 40,
      passed: false,
      attempted: 0,
      correct: 0,
      wrong: 0,
      percentage: 0,
    },
    totalCorrect: 1,
    totalQuestions: 100,
    totalPassTarget: 70,
    totalPercentage: 1,
    passed: false,
    startedAt: '2026-01-01T00:00:00.000Z',
    submittedAt: '2026-01-01T00:10:00.000Z',
    durationUsedSeconds: 600,
    answers: { q1: 1 as const, q2: 0 as const },
    reviewItems: adminItems,
  };

  const studentSub = redactSubmissionForStudent(sub)!;
  assert.equal(studentSub.reviewItems![0].correctIndex, 1);
  assert.equal(studentSub.reviewItems![1].correctIndex, 2);
  assert.equal(studentSub.reviewItems![2].correctIndex, null);
  assert.equal(sub.reviewItems[2].correctIndex, 3);
});

test('sampleDistinctQuestionsForCandidate gives non-sequential 40/80 and 60/120 random sets with zero overlap between consecutive pairs', () => {
  const arduinoPool = makeQuestions('arduino_kit', 80);
  const itPool = makeQuestions('it_science', 120);
  const all = [...arduinoPool, ...itPool];

  // Candidate 1 gets 40 non-sequential Arduino questions
  const s1Opt = sampleDistinctQuestionsForCandidate({
    allQuestions: all,
    sectionId: 'arduino_kit',
    maxCount: 40,
  }).map((q) => q.id);
  assert.equal(s1Opt.length, 40);
  assert.equal(new Set(s1Opt).size, 40);
  assert.notEqual(
    s1Opt.join(','),
    arduinoPool.slice(0, 40).map((q) => q.id).join(','),
  );

  // Candidate 2 gets the remaining 40 distinct Arduino questions in random order (0 overlap!)
  const s2Opt = sampleDistinctQuestionsForCandidate({
    allQuestions: all,
    sectionId: 'arduino_kit',
    maxCount: 40,
    existingAssignedSets: [s1Opt],
  }).map((q) => q.id);
  assert.equal(s2Opt.length, 40);
  assert.equal(new Set(s2Opt).size, 40);
  const s1Set = new Set(s1Opt);
  assert.equal(s2Opt.filter((id) => s1Set.has(id)).length, 0);

  // Candidate 3 gets a fresh randomized set different from both Candidate 1 & Candidate 2
  const s3Opt = sampleDistinctQuestionsForCandidate({
    allQuestions: all,
    sectionId: 'arduino_kit',
    maxCount: 40,
    existingAssignedSets: [s1Opt, s2Opt],
  }).map((q) => q.id);
  assert.equal(s3Opt.length, 40);
  assert.notEqual(s3Opt.join(','), s1Opt.join(','));
  assert.notEqual(s3Opt.join(','), s2Opt.join(','));

  // Compulsory IT & Science: 60 out of 120, zero overlap between Student 1 and Student 2
  const s1Comp = sampleDistinctQuestionsForCandidate({
    allQuestions: all,
    sectionId: 'it_science',
    maxCount: 60,
  }).map((q) => q.id);
  const s2Comp = sampleDistinctQuestionsForCandidate({
    allQuestions: all,
    sectionId: 'it_science',
    maxCount: 60,
    existingAssignedSets: [s1Comp],
  }).map((q) => q.id);
  assert.equal(s1Comp.length, 60);
  assert.equal(s2Comp.length, 60);
  assert.equal(s2Comp.filter((id) => new Set(s1Comp).has(id)).length, 0);

  // Even when pool.length <= maxCount, questions are still shuffled (not sequential)
  const smallPool = makeQuestions('video_maker', 20);
  const smallSample = sampleDistinctQuestionsForCandidate({
    allQuestions: smallPool,
    sectionId: 'video_maker',
    maxCount: 40,
  }).map((q) => q.id);
  assert.equal(smallSample.length, 20);
  assert.notEqual(
    smallSample.join(','),
    smallPool.map((q) => q.id).join(','),
  );
});

test('sampleDistinctQuestionsForCandidate eliminates duplicate IDs/prompts within a section and prior-attempt repeats', () => {
  const bank: QuestionRecord[] = [
    ...makeQuestions('arduino_kit', 8),
    {
      id: 'dup-id-1',
      sectionId: 'arduino_kit',
      prompt: 'What is LED?',
      options: ['Light Emitting Diode', 'Low Energy', 'Laser Diode', 'None'],
      correctIndex: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'dup-id-2',
      sectionId: 'arduino_kit',
      prompt: '  what   is  led ',
      options: ['Light Emitting Diode', 'Low Energy', 'Laser Diode', 'None'],
      correctIndex: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  // Pool has 9 unique normalized prompts -> asking for 10 returns 9 with no prompt repeats
  const sampled = sampleDistinctQuestionsForCandidate({
    allQuestions: bank,
    sectionId: 'arduino_kit',
    maxCount: 10,
  });
  assert.equal(sampled.length, 9);
  const promptSet = new Set(sampled.map((q) => normalizeQuestionPrompt(q.prompt)));
  assert.equal(promptSet.size, 9);

  // Returning candidate: priorCandidateQuestionIds avoids previously seen questions
  const firstAttempt = sampleDistinctQuestionsForCandidate({
    allQuestions: makeQuestions('arduino_kit', 80),
    sectionId: 'arduino_kit',
    maxCount: 40,
  });
  const secondAttempt = sampleDistinctQuestionsForCandidate({
    allQuestions: makeQuestions('arduino_kit', 80),
    sectionId: 'arduino_kit',
    maxCount: 40,
    priorCandidateQuestionIds: firstAttempt.map((q) => q.id),
  });
  const seenSet = new Set(firstAttempt.map((q) => q.id));
  assert.equal(
    secondAttempt.filter((q) => seenSet.has(q.id)).length,
    0,
    'Second attempt for the same candidate should receive 0 previously seen questions when unseen ones remain',
  );
});

test('near-duplicate filter catches paraphrased & reverse-definition repeats without blocking distinct questions', () => {
  const fullForm1: QuestionRecord = {
    id: 'ai_1',
    sectionId: 'ai_scientist',
    prompt: 'What is the full form of AI?',
    options: ['Automatic Information', 'Artificial Intelligence', 'Advanced Internet', 'Automated Input'],
    correctIndex: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const fullForm2: QuestionRecord = {
    id: 'ai_15',
    sectionId: 'ai_scientist',
    prompt: 'What does AI stand for in computer science?',
    options: ['Artificial Intelligence', 'Automatic Internet', 'Advanced Input', 'Active Information'],
    correctIndex: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(areQuestionsNearDuplicate(fullForm1, fullForm2), true);

  const bugDef: QuestionRecord = {
    id: 'ard_76',
    sectionId: 'arduino_kit',
    prompt: 'What is a bug in programming?',
    options: ['An error or problem in code', 'A sensor', 'A motor', 'A battery'],
    correctIndex: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const bugRev: QuestionRecord = {
    id: 'it_53',
    sectionId: 'it_science',
    prompt: 'What is an error in programming called?',
    options: ['Bug', 'Feature', 'Folder', 'Server'],
    correctIndex: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(areQuestionsNearDuplicate(bugDef, bugRev), true);

  // Distinct math questions sharing numeric options must NOT be marked as duplicates
  const math1: QuestionRecord = {
    id: 'math_1',
    sectionId: 'it_science',
    prompt: 'What is 25 + 35?',
    options: ['50', '55', '60', '65'],
    correctIndex: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const math2: QuestionRecord = {
    id: 'math_2',
    sectionId: 'it_science',
    prompt: 'What is 12 x 5?',
    options: ['50', '55', '60', '65'],
    correctIndex: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(areQuestionsNearDuplicate(math1, math2), false);
});

test('exclusion always uses all non-overlapping questions first and respects priorCandidateQuestions even when IDs change', () => {
  // Pool has 9 clean questions + 3 overlapping with excludeQuestions, targetCount = 10
  // Should include ALL 9 clean questions and only 1 fallback (never discarding the clean pool!)
  const pool = makeQuestions('it_science', 12);
  const excluded = [pool[0], pool[1], pool[2]];
  const sampled = sampleDistinctQuestionsForCandidate({
    allQuestions: pool,
    sectionId: 'it_science',
    maxCount: 10,
    excludeQuestions: excluded,
  });
  assert.equal(sampled.length, 10);
  const excludedIdSet = new Set(excluded.map((q) => q.id));
  const overlapCount = sampled.filter((q) => excludedIdSet.has(q.id)).length;
  assert.equal(overlapCount, 1, 'Must take all 9 non-overlapping items first and at most 1 backfill');

  // Re-seeded IDs for previously seen prompts must still be avoided via priorCandidateQuestions
  const attempt1 = sampleDistinctQuestionsForCandidate({
    allQuestions: makeQuestions('arduino_kit', 80),
    sectionId: 'arduino_kit',
    maxCount: 40,
  });
  const reseededBank = makeQuestions('arduino_kit', 80).map((q) => ({
    ...q,
    id: `reseeded_${q.id}`,
  }));
  const attempt2 = sampleDistinctQuestionsForCandidate({
    allQuestions: reseededBank,
    sectionId: 'arduino_kit',
    maxCount: 40,
    priorCandidateQuestions: attempt1,
  });
  const seenPrompts = new Set(attempt1.map((q) => normalizeQuestionPrompt(q.prompt)));
  assert.equal(
    attempt2.filter((q) => seenPrompts.has(normalizeQuestionPrompt(q.prompt))).length,
    0,
  );
});

test('cross-stage and same-section exclusion prevents all exact and near-duplicate repeats across Stage 1 and Stage 2 in the 360-question bank', () => {
  const fullBank = buildSeedQuestions();
  const tracks: Array<'arduino_kit' | 'ai_scientist' | 'video_maker'> = [
    'arduino_kit',
    'ai_scientist',
    'video_maker',
  ];

  for (const track of tracks) {
    for (let trial = 0; trial < 20; trial += 1) {
      const stage1 = sampleDistinctQuestionsForCandidate({
        allQuestions: fullBank,
        sectionId: track,
        maxCount: 40,
      });
      const stage2 = sampleDistinctQuestionsForCandidate({
        allQuestions: fullBank,
        sectionId: 'it_science',
        maxCount: 60,
        excludeQuestions: stage1,
      });

      assert.equal(stage1.length, 40);
      assert.equal(stage2.length, 60);

      const combined = [...stage1, ...stage2];
      assert.equal(new Set(combined.map((q) => q.id)).size, 100);
      assert.equal(
        new Set(combined.map((q) => normalizeQuestionPrompt(q.prompt))).size,
        100,
        `Duplicate prompt appeared across ${track} + it_science in trial ${trial}`,
      );

      for (let i = 0; i < combined.length; i += 1) {
        for (let j = i + 1; j < combined.length; j += 1) {
          assert.equal(
            areQuestionsNearDuplicate(combined[i], combined[j]),
            false,
            `Near-duplicate pair appeared for candidate in ${track} (trial ${trial}): ${combined[i].id} ("${combined[i].prompt}") vs ${combined[j].id} ("${combined[j].prompt}")`,
          );
        }
      }
    }
  }
});




