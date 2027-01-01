import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPULSORY_SECTION_ID } from '../lib/examRules.ts';
import type { AccessCodeRecord, QuestionRecord } from '../lib/types.ts';
import {
  ACCESS_CODES_COLLECTION,
  CANDIDATE_HISTORY_COLLECTION,
  PORTAL_CONFIG_COLLECTION,
  QUESTIONS_COLLECTION,
  SETTINGS_DOC_ID,
  SUBMISSIONS_COLLECTION,
  toCandidateHistoryDocId,
  type CandidateQuestionHistoryEntry,
} from './firestoreSync.ts';
import {
  advanceSectionTx,
  claimAdminPasscodeTx,
  createSingleAccessCodeTx,
  saveProgressTx,
  startExamTx,
  submitExamTx,
  updateAccessCodeTx,
  type RunFirestoreTransaction,
  type TxStore,
} from './firestoreTransactions.ts';
import { buildSeedQuestions } from './seedQuestions.ts';
import { resolveSessionSecret, shouldRunBootJsonMigration } from './store.ts';

/**
 * In-memory optimistic-locking Firestore transaction simulator.
 * Tracks per-document & per-collection versions read during a transaction,
 * yields between reads and commit to force real interleavings in Promise.all tests,
 * and retries on conflict (just like Cloud Firestore's runTransaction).
 */
function createInMemoryTxHarness(initialQuestions: readonly QuestionRecord[] = []) {
  const collections = new Map<string, Map<string, { version: number; data: Record<string, unknown> }>>();
  const collectionVersions = new Map<string, number>();

  const ensureCol = (name: string) => {
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
      collectionVersions.set(name, 1);
    }
    return col;
  };

  const qCol = ensureCol(QUESTIONS_COLLECTION);
  for (const q of initialQuestions) {
    qCol.set(q.id, { version: 1, data: structuredClone(q) as unknown as Record<string, unknown> });
  }

  let conflictRetries = 0;

  const runTx: RunFirestoreTransaction = async (fn) => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const readDocVersions = new Map<string, number>();
      const readCollectionVersions = new Map<string, number>();
      const pendingWrites: Array<
        | { type: 'set'; col: string; id: string; data: Record<string, unknown>; merge: boolean }
        | { type: 'delete'; col: string; id: string }
      > = [];

      const store: TxStore = {
        async getDoc<T>(colName: string, docId: string): Promise<T | null> {
          const col = ensureCol(colName);
          const entry = col.get(docId);
          readDocVersions.set(`${colName}/${docId}`, entry?.version ?? 0);
          await Promise.resolve();
          return entry ? (structuredClone(entry.data) as T) : null;
        },
        async listDocs<T>(colName: string) {
          const col = ensureCol(colName);
          readCollectionVersions.set(colName, collectionVersions.get(colName) ?? 1);
          await Promise.resolve();
          return Array.from(col.entries()).map(([id, entry]) => ({
            id,
            data: structuredClone(entry.data) as T,
          }));
        },
        async queryEqual<T>(colName: string, field: string, value: string) {
          const col = ensureCol(colName);
          readCollectionVersions.set(colName, collectionVersions.get(colName) ?? 1);
          await Promise.resolve();
          return Array.from(col.entries())
            .filter(([, entry]) => entry.data[field] === value)
            .map(([id, entry]) => ({
              id,
              data: structuredClone(entry.data) as T,
            }));
        },
        setDoc(col: string, id: string, data: Record<string, unknown>, merge = false) {
          pendingWrites.push({ type: 'set', col, id, data: structuredClone(data), merge });
        },
        deleteDoc(col: string, id: string) {
          pendingWrites.push({ type: 'delete', col, id });
        },
      };

      const result = await fn(store);
      await new Promise((resolve) => setTimeout(resolve, 1));

      // Verify optimistic concurrency across all read docs & queried collections
      let hasConflict = false;
      for (const [key, expectedVersion] of readDocVersions.entries()) {
        const [colName, docId] = key.split('/');
        const currentVersion = ensureCol(colName).get(docId)?.version ?? 0;
        if (currentVersion !== expectedVersion) {
          hasConflict = true;
          break;
        }
      }
      if (!hasConflict) {
        for (const [colName, expectedColVer] of readCollectionVersions.entries()) {
          if ((collectionVersions.get(colName) ?? 1) !== expectedColVer) {
            hasConflict = true;
            break;
          }
        }
      }

      if (hasConflict) {
        conflictRetries += 1;
        continue;
      }

      for (const write of pendingWrites) {
        const col = ensureCol(write.col);
        if (write.type === 'delete') {
          col.delete(write.id);
        } else {
          const prev = col.get(write.id);
          const nextData =
            write.merge && prev ? { ...prev.data, ...write.data } : write.data;
          col.set(write.id, {
            version: (prev?.version ?? 0) + 1,
            data: nextData,
          });
        }
        collectionVersions.set(write.col, (collectionVersions.get(write.col) ?? 1) + 1);
      }

      return result;
    }

    throw new Error('Transaction exceeded max contention retries.');
  };

  return {
    runTx,
    getCollectionMap(colName: string) {
      return ensureCol(colName);
    },
    getConflictRetries() {
      return conflictRetries;
    },
  };
}

test('resolveSessionSecret requires a stable >= 32-char secret in production and Vercel', () => {
  assert.throws(
    () => resolveSessionSecret({ NODE_ENV: 'production' }),
    /SESSION_SECRET environment variable is required/,
  );
  assert.throws(
    () => resolveSessionSecret({ VERCEL: '1' }),
    /SESSION_SECRET environment variable is required/,
  );
  assert.throws(
    () => resolveSessionSecret({ VERCEL_ENV: 'preview', SESSION_SECRET: 'too-short' }),
    /at least 32 characters/,
  );

  const validSecret = 'a'.repeat(32);
  assert.equal(
    resolveSessionSecret({ NODE_ENV: 'production', VERCEL: '1', SESSION_SECRET: validSecret }),
    validSecret,
  );

  // Non-production dev keeps an in-memory fallback without throwing
  const dev1 = resolveSessionSecret({ NODE_ENV: 'development' });
  const dev2 = resolveSessionSecret({ NODE_ENV: 'development' });
  assert.equal(dev1.length >= 32, true);
  assert.equal(dev1, dev2);
});

test('shouldRunBootJsonMigration is disabled on Vercel and production cold starts', () => {
  assert.equal(shouldRunBootJsonMigration({ NODE_ENV: 'production' }), false);
  assert.equal(shouldRunBootJsonMigration({ VERCEL: '1' }), false);
  assert.equal(shouldRunBootJsonMigration({ VERCEL_ENV: 'preview' }), false);
  assert.equal(shouldRunBootJsonMigration({ VERCEL_ENV: 'production' }), false);
  assert.equal(shouldRunBootJsonMigration({ NODE_ENV: 'development' }), true);
});

test('claimAdminPasscodeTx prevents concurrent double-claim race across instances', async () => {
  const harness = createInMemoryTxHarness();
  const [resA, resB] = await Promise.all([
    claimAdminPasscodeTx(harness.runTx, {
      passcodeHash: 'hashA',
      nowIso: '2026-01-01T00:00:00.000Z',
    }),
    claimAdminPasscodeTx(harness.runTx, {
      passcodeHash: 'hashB',
      nowIso: '2026-01-01T00:00:00.000Z',
    }),
  ]);

  const successes = [resA, resB].filter((r) => !r.conflict);
  const conflicts = [resA, resB].filter((r) => r.conflict);
  assert.equal(successes.length, 1);
  assert.equal(conflicts.length, 1);
});

test('createSingleAccessCodeTx prevents duplicate active admission numbers under concurrency', async () => {
  const harness = createInMemoryTxHarness();
  const [r1, r2] = await Promise.all([
    createSingleAccessCodeTx(harness.runTx, {
      admissionNumber: 'ADM-2026-01',
      studentName: 'Alice',
      nowIso: '2026-01-01T00:00:00.000Z',
      newId: () => 'code_1',
    }),
    createSingleAccessCodeTx(harness.runTx, {
      admissionNumber: 'ADM-2026-01',
      studentName: 'Alice',
      nowIso: '2026-01-01T00:00:00.000Z',
      newId: () => 'code_2',
    }),
  ]);

  const createdCount = [r1, r2].filter((r) => 'record' in r).length;
  const errorCount = [r1, r2].filter((r) => 'error' in r).length;
  assert.equal(createdCount, 1);
  assert.equal(errorCount, 1);
  assert.equal(harness.getCollectionMap(ACCESS_CODES_COLLECTION).size, 1);
});

test('startExamTx + saveProgressTx + concurrent submitExamTx enforce exact-once grading and non-repeat history', async () => {
  const seedQuestions = buildSeedQuestions();
  const harness = createInMemoryTxHarness(seedQuestions);

  // Use generous 60m timer and instant results visible
  harness.getCollectionMap(PORTAL_CONFIG_COLLECTION).set(SETTINGS_DOC_ID, {
    version: 1,
    data: {
      durationMinutes: 60,
      optionalTotalQuestions: 5,
      optionalPassScore: 3,
      compulsoryTotalQuestions: 5,
      compulsoryPassScore: 3,
      showInstantResults: true,
    },
  });

  const codeCreate = await createSingleAccessCodeTx(harness.runTx, {
    admissionNumber: 'IT-750',
    studentName: 'Masud',
    nowIso: '2026-01-01T00:00:00.000Z',
    newId: () => 'code_masud_1',
  });
  assert.equal('record' in codeCreate, true);

  const startedAt = new Date().toISOString();
  const [startA, startB] = await Promise.all([
    startExamTx(harness.runTx, {
      codeId: 'code_masud_1',
      optionalSection: 'arduino_kit',
      nowIso: startedAt,
    }),
    startExamTx(harness.runTx, {
      codeId: 'code_masud_1',
      optionalSection: 'arduino_kit',
      nowIso: startedAt,
    }),
  ]);

  assert.equal('error' in startA, false);
  assert.equal('error' in startB, false);
  if ('error' in startA || 'error' in startB) throw new Error('Expected valid start');

  assert.deepEqual(
    startA.record.questionIdsBySection.arduino_kit,
    startB.record.questionIdsBySection.arduino_kit,
  );
  assert.equal(startA.examQuestions.optionalQuestions.length, 5);

  const optIds = startA.record.questionIdsBySection.arduino_kit ?? [];
  const compIds = startA.record.questionIdsBySection[COMPULSORY_SECTION_ID] ?? [];
  const qMap = new Map(seedQuestions.map((q) => [q.id, q]));

  // Answer all 5 optional questions correctly
  const optAnswers = Object.fromEntries(optIds.map((id) => [id, qMap.get(id)!.correctIndex]));
  const advanceRes = await advanceSectionTx(harness.runTx, {
    codeId: 'code_masud_1',
    rawAnswers: optAnswers,
    rawFlags: [],
    nowIso: new Date().toISOString(),
  });
  assert.equal('error' in advanceRes, false);
  assert.equal(advanceRes && !('error' in advanceRes) && advanceRes.autoSubmitted, false);

  // Answer all 5 compulsory questions correctly via saveProgressTx
  const compAnswers = Object.fromEntries(compIds.map((id) => [id, qMap.get(id)!.correctIndex]));
  const saveRes = await saveProgressTx(harness.runTx, {
    codeId: 'code_masud_1',
    rawAnswers: compAnswers,
    rawFlags: [compIds[0]],
    nowIso: new Date().toISOString(),
  });
  assert.equal('error' in saveRes, false);
  assert.equal(saveRes && !('error' in saveRes) && !saveRes.autoSubmitted, true);

  // Fire two concurrent submissions for the exact same attempt
  const [subA, subB] = await Promise.all([
    submitExamTx(harness.runTx, {
      codeId: 'code_masud_1',
      rawAnswers: compAnswers,
      fromExamWorkspace: true,
      nowIso: new Date().toISOString(),
    }),
    submitExamTx(harness.runTx, {
      codeId: 'code_masud_1',
      rawAnswers: compAnswers,
      fromExamWorkspace: true,
      nowIso: new Date().toISOString(),
    }),
  ]);

  assert.equal('error' in subA, false);
  assert.equal('error' in subB, false);
  if ('error' in subA || 'error' in subB) throw new Error('Expected valid submission');

  assert.equal(harness.getCollectionMap(SUBMISSIONS_COLLECTION).size, 1);
  assert.equal(subA.submission?.id, 'sub_code_masud_1');
  assert.equal(subB.submission?.id, 'sub_code_masud_1');
  assert.equal(subA.submission?.resultStatus, 'PASS');

  const storedCode = harness
    .getCollectionMap(ACCESS_CODES_COLLECTION)
    .get('code_masud_1')?.data as unknown as AccessCodeRecord;
  assert.equal(storedCode.status, 'submitted');
  assert.equal(storedCode.resultStatus, 'PASS');
  assert.equal(storedCode.passed, true);
  assert.equal(storedCode.submissionId, 'sub_code_masud_1');

  // Subsequent save-progress must fail cleanly after submission
  const postSubmitSave = await saveProgressTx(harness.runTx, {
    codeId: 'code_masud_1',
    rawAnswers: compAnswers,
    rawFlags: [],
    nowIso: new Date().toISOString(),
  });
  assert.deepEqual(postSubmitSave, { error: 'Exam is not active.', status: 409 });

  // Resetting the access code deletes the submission, clears PASS/FAIL summary,
  // and keeps seen questions in candidate_history so the next attempt avoids repeats.
  const resetCode = await updateAccessCodeTx(harness.runTx, {
    id: 'code_masud_1',
    action: 'reset',
    nowIso: new Date().toISOString(),
  });
  assert.equal(resetCode?.status, 'unused');
  assert.equal(resetCode?.resultStatus, null);
  assert.equal(harness.getCollectionMap(SUBMISSIONS_COLLECTION).size, 0);

  const histEntry = harness
    .getCollectionMap(CANDIDATE_HISTORY_COLLECTION)
    .get(toCandidateHistoryDocId('IT-750'))?.data as unknown as CandidateQuestionHistoryEntry;
  assert.equal(histEntry.questionIds.length >= 10, true);

  const secondStart = await startExamTx(harness.runTx, {
    codeId: 'code_masud_1',
    optionalSection: 'arduino_kit',
    nowIso: new Date().toISOString(),
  });
  assert.equal('error' in secondStart, false);
  if ('error' in secondStart) throw new Error('Expected second start to succeed');
  const nextOptIds = new Set(secondStart.record.questionIdsBySection.arduino_kit ?? []);
  const repeatedOpt = optIds.filter((id) => nextOptIds.has(id));
  assert.equal(repeatedOpt.length, 0);
});

test('saveProgressTx auto-submits once when timer has expired', async () => {
  const seedQuestions = buildSeedQuestions();
  const harness = createInMemoryTxHarness(seedQuestions);

  harness.getCollectionMap(PORTAL_CONFIG_COLLECTION).set(SETTINGS_DOC_ID, {
    version: 1,
    data: {
      durationMinutes: 5,
      optionalTotalQuestions: 5,
      optionalPassScore: 3,
      compulsoryTotalQuestions: 5,
      compulsoryPassScore: 3,
      showInstantResults: true,
    },
  });

  await createSingleAccessCodeTx(harness.runTx, {
    admissionNumber: 'IT-900',
    studentName: 'Expiry Candidate',
    nowIso: '2026-01-01T00:00:00.000Z',
    newId: () => 'code_expiry_1',
  });

  const expiredStartedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const started = await startExamTx(harness.runTx, {
    codeId: 'code_expiry_1',
    optionalSection: 'ai_scientist',
    nowIso: expiredStartedAt,
  });
  assert.equal('error' in started, false);
  if ('error' in started) throw new Error('Expected start to succeed');

  const optIds = started.record.questionIdsBySection.ai_scientist ?? [];
  const res = await saveProgressTx(harness.runTx, {
    codeId: 'code_expiry_1',
    rawAnswers: { [optIds[0]]: 0 },
    rawFlags: [],
    nowIso: new Date().toISOString(),
  });

  assert.equal('error' in res, false);
  assert.equal(!('error' in res) && res.autoSubmitted, true);
  assert.equal(harness.getCollectionMap(SUBMISSIONS_COLLECTION).size, 1);
});

