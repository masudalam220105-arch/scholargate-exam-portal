import React, { useEffect, useMemo, useState } from 'react';
import { FileUp, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { parseBulkQuestions } from '../../lib/examRules';
import type { QuestionRecord, SectionConfig, SectionId } from '../../lib/types';

interface QuestionsTabProps {
  questions: QuestionRecord[];
  sectionConfigs: SectionConfig[];
  onCreateQuestion: (payload: {
    sectionId: SectionId;
    prompt: string;
    options: [string, string, string, string];
    correctIndex: 0 | 1 | 2 | 3;
  }) => Promise<void>;
  onUpdateQuestion: (
    id: string,
    payload: {
      prompt: string;
      options: [string, string, string, string];
      correctIndex: 0 | 1 | 2 | 3;
    },
  ) => Promise<void>;
  onBulkImport: (payload: {
    sectionId: SectionId;
    replaceExisting: boolean;
    questions: Array<{
      prompt: string;
      options: [string, string, string, string];
      correctIndex: 0 | 1 | 2 | 3;
    }>;
  }) => Promise<number>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;

export const QuestionsTab: React.FC<QuestionsTabProps> = ({
  questions,
  sectionConfigs,
  onCreateQuestion,
  onUpdateQuestion,
  onBulkImport,
  onDeleteQuestion,
  onResetDefaults,
}) => {
  const [activeSection, setActiveSection] = useState<SectionId>('arduino_kit');
  const [searchQuery, setSearchQuery] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctIndex, setCorrectIndex] = useState<0 | 1 | 2 | 3>(0);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRaw, setBulkRaw] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [bulkResultMsg, setBulkResultMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!editorOpen && !bulkOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!saving) setEditorOpen(false);
        if (!importing) setBulkOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorOpen, bulkOpen, saving, importing]);

  const countsBySection = useMemo(() => {
    const map: Record<string, number> = {};
    for (const cfg of sectionConfigs) {
      map[cfg.id] = questions.filter((q) => q.sectionId === cfg.id).length;
    }
    return map;
  }, [questions, sectionConfigs]);

  const filteredQuestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return questions.filter((item) => {
      if (item.sectionId !== activeSection) return false;
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        item.options.some((o) => o.toLowerCase().includes(q))
      );
    });
  }, [questions, activeSection, searchQuery]);

  const activeConfig = sectionConfigs.find((c) => c.id === activeSection)!;

  const openCreateModal = () => {
    setEditingId(null);
    setPrompt('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectIndex(0);
    setEditorError(null);
    setEditorOpen(true);
  };

  const openEditModal = (q: QuestionRecord) => {
    setEditingId(q.id);
    setPrompt(q.prompt);
    setOptA(q.options[0]);
    setOptB(q.options[1]);
    setOptC(q.options[2]);
    setOptD(q.options[3]);
    setCorrectIndex(q.correctIndex);
    setEditorError(null);
    setEditorOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditorError(null);
    if (!prompt.trim() || !optA.trim() || !optB.trim() || !optC.trim() || !optD.trim()) {
      setEditorError('Fill in the question prompt and all 4 options.');
      return;
    }
    setSaving(true);
    try {
      const options: [string, string, string, string] = [
        optA.trim(),
        optB.trim(),
        optC.trim(),
        optD.trim(),
      ];
      if (editingId) {
        await onUpdateQuestion(editingId, { prompt: prompt.trim(), options, correctIndex });
      } else {
        await onCreateQuestion({
          sectionId: activeSection,
          prompt: prompt.trim(),
          options,
          correctIndex,
        });
      }
      setEditorOpen(false);
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Unable to save question.');
    } finally {
      setSaving(false);
    }
  };

  const parsedBulk = useMemo(() => parseBulkQuestions(bulkRaw), [bulkRaw]);

  const handleBulkImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkResultMsg(null);
    if (parsedBulk.questions.length === 0) {
      setBulkResultMsg(parsedBulk.errors[0] || 'No valid questions parsed.');
      return;
    }
    setImporting(true);
    try {
      const count = await onBulkImport({
        sectionId: activeSection,
        replaceExisting,
        questions: parsedBulk.questions,
      });
      setBulkResultMsg(`Imported ${count} question(s) into ${activeConfig.title}.`);
      setBulkRaw('');
    } catch (err) {
      setBulkResultMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section Tabs + Actions */}
      <section className="rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="grid w-full grid-cols-1 gap-1.5 rounded-lg bg-[#F8FAFC] p-1 sm:grid-cols-2 lg:flex lg:w-auto lg:flex-wrap lg:items-center">
            {sectionConfigs.map((sec) => {
              const count = countsBySection[sec.id] ?? 0;
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`min-h-9 rounded-md px-3 py-1.5 text-left text-xs font-semibold transition-colors lg:text-center ${
                    isActive
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-[#134E4A] hover:bg-white'
                  }`}
                >
                  {sec.title} <span className="ml-1 font-mono tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
            <button
              type="button"
              disabled={resetting}
              onClick={async () => {
                setResetting(true);
                try {
                  await onResetDefaults();
                } finally {
                  setResetting(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-xs font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{resetting ? 'Restoring...' : 'Restore PDF Bank'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBulkResultMsg(null);
                setBulkOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-900/20 bg-white px-3.5 py-2 text-xs font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40 whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bulk Import MCQs</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Question</span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-teal-900/10 pt-4">
          <div className="text-sm text-slate-600">
            <span className="font-semibold text-[#134E4A]">{activeConfig.title}</span>
            <span aria-hidden="true"> · </span>
            <span>{activeConfig.kind === 'compulsory' ? 'Compulsory' : 'Optional'}</span>
            <span aria-hidden="true"> · </span>
            <span className="tabular-nums">
              {countsBySection[activeSection] ?? 0} questions in bank (Exam presents{' '}
              {activeConfig.totalQuestions}, pass target {activeConfig.passScore}+)
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search questions"
              placeholder="Filter questions..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-teal-900/20 bg-white py-1.5 pr-3 pl-9 text-sm text-[#134E4A] placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>
        </div>
      </section>

      {/* Question List */}
      <section className="space-y-3">
        {filteredQuestions.length === 0 ? (
          <div className="rounded-xl border border-teal-900/10 bg-white px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#134E4A]">No questions match your filter</p>
            <p className="mt-1 text-xs text-slate-500">
              Add a new MCQ or use Bulk Import to paste questions into {activeConfig.title}.
            </p>
          </div>
        ) : (
          filteredQuestions.map((q, idx) => (
            <article
              key={q.id}
              className="rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-5"
            >
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-500 tabular-nums">
                    Question #{idx + 1} · {activeConfig.shortTitle}
                  </p>
                  <h3 className="mt-1 break-words text-base font-semibold text-[#134E4A]">{q.prompt}</h3>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = q.correctIndex === optIdx;
                      return (
                        <div
                          key={optIdx}
                          className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                            isCorrect
                              ? 'border-emerald-300 bg-emerald-50/80 font-semibold text-emerald-900'
                              : 'border-teal-900/10 bg-[#F8FAFC] text-slate-700'
                          }`}
                        >
                          <span className="shrink-0 font-mono text-xs font-bold">{LETTERS[optIdx]}.</span>
                          <span className="min-w-0 break-words">{opt}</span>
                          {isCorrect && (
                            <span className="ml-auto shrink-0 text-xs font-semibold text-emerald-700">
                              Correct
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-start">
                  <button
                    type="button"
                    onClick={() => openEditModal(q)}
                    aria-label={`Edit question ${idx + 1}`}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-teal-900/15 bg-white p-2 text-slate-600 hover:bg-[#CCFBF1]/40"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteQuestion(q.id)}
                    aria-label={`Delete question ${idx + 1}`}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-teal-900/15 bg-white p-2 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))
        )}
      </section>

      {/* Single Question Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="question-editor-title"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-teal-900/15 bg-white p-5 shadow-xl sm:p-6">
            <h3 id="question-editor-title" className="text-lg font-bold text-[#134E4A]">
              {editingId ? 'Edit MCQ Question' : `Add MCQ to ${activeConfig.title}`}
            </h3>

            <form onSubmit={handleSaveQuestion} className="mt-4 space-y-4">
              <div>
                <label htmlFor="q-prompt" className="block text-xs font-semibold text-[#134E4A]">
                  Question Prompt
                </label>
                <textarea
                  id="q-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Enter your multiple-choice question..."
                  className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white p-3 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  { label: 'Option A', val: optA, set: setOptA },
                  { label: 'Option B', val: optB, set: setOptB },
                  { label: 'Option C', val: optC, set: setOptC },
                  { label: 'Option D', val: optD, set: setOptD },
                ].map((item, idx) => (
                  <div key={item.label}>
                    <label
                      htmlFor={`q-opt-${idx}`}
                      className="block text-xs font-semibold text-[#134E4A]"
                    >
                      {item.label}
                    </label>
                    <input
                      id={`q-opt-${idx}`}
                      type="text"
                      value={item.val}
                      onChange={(e) => item.set(e.target.value)}
                      className="mt-1 min-h-10 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label htmlFor="q-correct" className="block text-xs font-semibold text-[#134E4A]">
                  Correct Option
                </label>
                <select
                  id="q-correct"
                  value={correctIndex}
                  onChange={(e) => setCorrectIndex(Number(e.target.value) as 0 | 1 | 2 | 3)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm font-medium text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
                >
                  <option value={0}>Option A</option>
                  <option value={1}>Option B</option>
                  <option value={2}>Option C</option>
                  <option value={3}>Option D</option>
                </select>
              </div>

              {editorError && (
                <p role="alert" className="text-sm font-medium text-red-600">
                  {editorError}
                </p>
              )}

              <div className="flex flex-col-reverse items-stretch justify-end gap-2.5 pt-2 sm:flex-row sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="min-h-10 rounded-lg border border-teal-900/20 bg-white px-4 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-10 rounded-lg bg-[#0F766E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-mcq-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-teal-900/15 bg-white p-5 shadow-xl sm:p-6">
            <h3 id="bulk-mcq-title" className="text-lg font-bold text-[#134E4A]">
              Bulk Import MCQs into {activeConfig.title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Paste formatted MCQ text or a JSON array. Example text format:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-teal-900/10 bg-[#F8FAFC] p-3 font-mono text-xs text-[#134E4A]">
{`1. Which pin is PWM capable on Arduino Uno?
A) Pin 2
B) Pin 3
C) Pin 7
D) Pin 12
Answer: B`}
            </pre>

            <form onSubmit={handleBulkImportSubmit} className="mt-4 space-y-4">
              <textarea
                rows={8}
                value={bulkRaw}
                onChange={(e) => setBulkRaw(e.target.value)}
                placeholder="Paste your questions here..."
                className="w-full rounded-lg border border-teal-900/20 bg-white p-3 font-mono text-xs text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => setReplaceExisting(e.target.checked)}
                    className="h-4 w-4 rounded border-teal-900/30 text-[#0F766E]"
                  />
                  <span>Replace existing questions in {activeConfig.title}</span>
                </label>

                {bulkRaw.trim() && (
                  <span className="text-xs font-semibold text-slate-700 tabular-nums">
                    Detected {parsedBulk.questions.length} valid · {parsedBulk.errors.length}{' '}
                    error(s)
                  </span>
                )}
              </div>

              {parsedBulk.errors.length > 0 && bulkRaw.trim() && (
                <div className="max-h-24 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  {parsedBulk.errors.slice(0, 4).map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              )}

              {bulkResultMsg && (
                <p className="rounded-lg border border-teal-900/10 bg-[#F8FAFC] p-3 text-xs font-semibold text-[#134E4A]">
                  {bulkResultMsg}
                </p>
              )}

              <div className="flex flex-col-reverse items-stretch justify-end gap-2.5 sm:flex-row sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="min-h-10 rounded-lg border border-teal-900/20 bg-white px-4 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={importing || parsedBulk.questions.length === 0}
                  className="min-h-10 rounded-lg bg-[#0F766E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-50"
                >
                  {importing
                    ? 'Importing...'
                    : `Import ${parsedBulk.questions.length} Question(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
