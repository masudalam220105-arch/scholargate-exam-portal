import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EXAM_SETTINGS } from '../lib/examRules';
import {
  ACCESS_CODES_COLLECTION,
  ADMIN_AUTH_DOC_ID,
  CANDIDATE_HISTORY_COLLECTION,
  PORTAL_CONFIG_COLLECTION,
  QUESTIONS_COLLECTION,
  SETTINGS_DOC_ID,
  SUBMISSIONS_COLLECTION,
  buildNonDestructiveMigrationOps,
  chunkWriteOps,
  computeStateDiffOps,
  toCandidateHistoryDocId,
  type DatabaseState,
} from './firestoreSync';

function makeBaseState(): DatabaseState {
  return {
    adminPasscodeHash: null,
    settings: { ...DEFAULT_EXAM_SETTINGS },
    questions: [
      {
        id: 'arduino_1',
        sectionId: 'arduino_kit',
        prompt: 'What is Arduino?',
        options: ['A', 'B', 'C', 'D'],
        correctIndex: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'it_1',
        sectionId: 'it_science',
        prompt: 'What is CPU?',
        options: ['A', 'B', 'C', 'D'],
        correctIndex: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    accessCodes: [
      {
        id: 'code_1',
        admissionNumber: 'STU/2026/01',
        studentName: 'Amina',
        accessCode: '1234',
        status: 'unused',
        chosenOptionalSection: null,
        examPhase: null,
        startedAt: null,
        submittedAt: null,
        answers: {},
        flaggedIds: [],
        questionIdsBySection: {},
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    submissions: [],
    candidateQuestionHistory: {
      'STU/2026/01': {
        questionIds: ['arduino_1'],
        prompts: ['what is arduino'],
      },
    },
  };
}

test('toCandidateHistoryDocId produces safe Firestore document IDs even with slashes', () => {
  const docId = toCandidateHistoryDocId('STU/2026/001');
  assert.match(docId, /^[a-zA-Z0-9_-]+$/);
  assert.equal(docId.includes('/'), false);
});

test('non-destructive migration inserts missing docs without overwriting existing Firestore docs', () => {
  const source = makeBaseState();
  source.adminPasscodeHash = 'salt:hash';

  const ops = buildNonDestructiveMigrationOps({
    firestoreHasSettings: false,
    firestoreAlreadyMigrated: false,
    firestoreHasAdminAuth: false,
    existingQuestionIds: new Set(['arduino_1']), // already in Firestore, must NOT be overwritten
    existingCodeIds: new Set(),
    existingSubmissionIds: new Set(),
    existingHistoryDocIds: new Set(),
    sourceState: source,
    migratedAtIso: '2026-02-01T00:00:00.000Z',
  });

  // Should create settings, admin_auth, missing question it_1, code_1, and history entry; skip arduino_1
  assert.equal(
    ops.some((op) => op.collection === QUESTIONS_COLLECTION && op.docId === 'arduino_1'),
    false,
  );
  assert.equal(
    ops.some((op) => op.collection === QUESTIONS_COLLECTION && op.docId === 'it_1'),
    true,
  );
  assert.equal(
    ops.some((op) => op.collection === PORTAL_CONFIG_COLLECTION && op.docId === SETTINGS_DOC_ID),
    true,
  );
  assert.equal(
    ops.some((op) => op.collection === PORTAL_CONFIG_COLLECTION && op.docId === ADMIN_AUTH_DOC_ID),
    true,
  );
  assert.equal(
    ops.some((op) => op.collection === ACCESS_CODES_COLLECTION && op.docId === 'code_1'),
    true,
  );
  assert.equal(
    ops.some(
      (op) =>
        op.collection === CANDIDATE_HISTORY_COLLECTION &&
        op.docId === toCandidateHistoryDocId('STU/2026/01'),
    ),
    true,
  );
});

test('completed migration does not resurrect questions deleted later in Firestore', () => {
  const source = makeBaseState();
  const ops = buildNonDestructiveMigrationOps({
    firestoreHasSettings: true,
    firestoreAlreadyMigrated: true,
    firestoreHasAdminAuth: true,
    existingQuestionIds: new Set(['it_1']), // arduino_1 was deliberately deleted in Firestore
    existingCodeIds: new Set(),
    existingSubmissionIds: new Set(),
    existingHistoryDocIds: new Set(),
    sourceState: source,
    migratedAtIso: '2026-02-01T00:00:00.000Z',
  });

  assert.equal(ops.length, 0);
});

test('computeStateDiffOps emits targeted set and delete operations and chunkWriteOps respects batch limits', () => {
  const before = makeBaseState();
  const after = structuredClone(before);

  after.settings.durationMinutes = 90;
  after.adminPasscodeHash = 'new:hash';
  after.questions = after.questions.filter((q) => q.id !== 'it_1');
  after.accessCodes[0].status = 'in_progress';
  after.submissions.push({
    id: 'sub_1',
    codeId: 'code_1',
    admissionNumber: 'STU/2026/01',
    studentName: 'Amina',
    optionalSectionId: 'arduino_kit',
    optionalBreakdown: {
      sectionId: 'arduino_kit',
      sectionTitle: 'Arduino Kit',
      kind: 'optional',
      totalPresented: 1,
      passScore: 1,
      passed: true,
      attempted: 1,
      correct: 1,
      wrong: 0,
      percentage: 100,
    },
    compulsoryBreakdown: {
      sectionId: 'it_science',
      sectionTitle: 'IT & Science',
      kind: 'compulsory',
      totalPresented: 1,
      passScore: 1,
      passed: true,
      attempted: 1,
      correct: 1,
      wrong: 0,
      percentage: 100,
    },
    totalCorrect: 2,
    totalQuestions: 2,
    totalPassTarget: 2,
    totalPercentage: 100,
    passed: true,
    startedAt: '2026-01-01T00:00:00.000Z',
    submittedAt: '2026-01-01T00:05:00.000Z',
    durationUsedSeconds: 300,
    answers: { arduino_1: 1 },
  });

  const ops = computeStateDiffOps(before, after, '2026-02-01T00:00:00.000Z');
  assert.equal(
    ops.some((op) => op.type === 'set' && op.collection === PORTAL_CONFIG_COLLECTION && op.docId === ADMIN_AUTH_DOC_ID),
    true,
  );
  assert.equal(
    ops.some((op) => op.type === 'set' && op.collection === PORTAL_CONFIG_COLLECTION && op.docId === SETTINGS_DOC_ID),
    true,
  );
  assert.equal(
    ops.some((op) => op.type === 'delete' && op.collection === QUESTIONS_COLLECTION && op.docId === 'it_1'),
    true,
  );
  assert.equal(
    ops.some((op) => op.type === 'set' && op.collection === ACCESS_CODES_COLLECTION && op.docId === 'code_1'),
    true,
  );
  assert.equal(
    ops.some((op) => op.type === 'set' && op.collection === SUBMISSIONS_COLLECTION && op.docId === 'sub_1'),
    true,
  );

  // Verify chunking respects Firestore batch limits
  const many = Array.from({ length: 850 }, (_, i) => i);
  const chunks = chunkWriteOps(many, 400);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 400);
  assert.equal(chunks[1].length, 400);
  assert.equal(chunks[2].length, 50);
});
