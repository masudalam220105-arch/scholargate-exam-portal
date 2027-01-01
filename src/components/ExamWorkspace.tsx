import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  Lock,
  Send,
} from 'lucide-react';
import { countAnsweredForQuestions } from '../lib/examRules';
import type {
  AnswerMap,
  ExamPhase,
  ExamSettings,
  OptionalSectionId,
  PublicQuestion,
  SectionConfig,
} from '../lib/types';

interface ExamWorkspaceProps {
  admissionNumber: string;
  studentName: string;
  chosenOptionalSection: OptionalSectionId;
  examPhase: ExamPhase;
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  optionalQuestions: PublicQuestion[];
  compulsoryQuestions: PublicQuestion[];
  initialAnswers: AnswerMap;
  initialFlaggedIds: string[];
  initialRemainingSeconds: number;
  onSaveProgress: (answers: AnswerMap, flaggedIds: string[]) => Promise<{ autoSubmitted?: boolean }>;
  onAdvanceSection: (answers: AnswerMap, flaggedIds: string[]) => Promise<void>;
  onSubmitExam: (answers: AnswerMap) => Promise<void>;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamWorkspace: React.FC<ExamWorkspaceProps> = ({
  admissionNumber,
  studentName,
  chosenOptionalSection,
  examPhase,
  settings,
  sectionConfigs,
  optionalQuestions,
  compulsoryQuestions,
  initialAnswers,
  initialFlaggedIds,
  initialRemainingSeconds,
  onSaveProgress,
  onAdvanceSection,
  onSubmitExam,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<AnswerMap>(initialAnswers);
  const [flaggedIds, setFlaggedIds] = useState<string[]>(initialFlaggedIds);
  const [remainingSeconds, setRemainingSeconds] = useState(initialRemainingSeconds);
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncMessage, setSyncMessage] = useState<'Saved' | 'Saving...' | 'Sync error'>('Saved');
  const [actionError, setActionError] = useState<string | null>(null);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const hasSubmittedRef = useRef(false);

  useEffect(() => {
    setCurrentIndex(0);
    setShowAdvanceModal(false);
    setShowReviewModal(false);
    setActionError(null);
  }, [examPhase]);

  useEffect(() => {
    setAnswers(initialAnswers);
  }, [initialAnswers]);

  useEffect(() => {
    setFlaggedIds(initialFlaggedIds);
  }, [initialFlaggedIds]);

  useEffect(() => {
    if (!showAdvanceModal && !showReviewModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!advancing) setShowAdvanceModal(false);
        if (!submitting) setShowReviewModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAdvanceModal, showReviewModal, advancing, submitting]);

  const optionalConfig = sectionConfigs.find((c) => c.id === chosenOptionalSection)!;
  const compulsoryConfig = sectionConfigs.find((c) => c.id === 'it_science')!;

  const activeQuestions = examPhase === 'optional' ? optionalQuestions : compulsoryQuestions;
  const activeConfig = examPhase === 'optional' ? optionalConfig : compulsoryConfig;
  const activeQIds = useMemo(() => activeQuestions.map((q) => q.id), [activeQuestions]);
  const activeAnswered = useMemo(
    () => countAnsweredForQuestions(answers, activeQIds),
    [answers, activeQIds],
  );
  const firstUnansweredIdx = useMemo(
    () => activeQuestions.findIndex((q) => answers[q.id] === undefined),
    [activeQuestions, answers],
  );

  const currentQuestion = activeQuestions[currentIndex] || activeQuestions[0];

  const triggerSave = useCallback(
    async (nextAnswers: AnswerMap, nextFlags: string[]) => {
      setSyncMessage('Saving...');
      try {
        const res = await onSaveProgress(nextAnswers, nextFlags);
        if (res.autoSubmitted) {
          hasSubmittedRef.current = true;
          return;
        }
        setSyncMessage('Saved');
      } catch {
        setSyncMessage('Sync error');
      }
    },
    [onSaveProgress],
  );

  const saveTimerRef = useRef<number | null>(null);
  const scheduleSave = useCallback(
    (nextAnswers: AnswerMap, nextFlags: string[]) => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void triggerSave(nextAnswers, nextFlags);
      }, 350);
    },
    [triggerSave],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Shared 1-hour countdown timer & auto-submit on 0
  useEffect(() => {
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          if (!hasSubmittedRef.current) {
            hasSubmittedRef.current = true;
            setSubmitting(true);
            void onSubmitExam(answersRef.current);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [onSubmitExam]);

  const handleSelectOption = (optionIndex: 0 | 1 | 2 | 3) => {
    if (!currentQuestion) return;
    const nextAnswers: AnswerMap = {
      ...answers,
      [currentQuestion.id]: optionIndex,
    };
    setAnswers(nextAnswers);
    scheduleSave(nextAnswers, flaggedIds);
  };

  const handleClearAnswer = () => {
    if (!currentQuestion) return;
    if (!(currentQuestion.id in answers)) return;
    const nextAnswers = { ...answers };
    delete nextAnswers[currentQuestion.id];
    setAnswers(nextAnswers);
    scheduleSave(nextAnswers, flaggedIds);
  };

  const handleToggleFlag = () => {
    if (!currentQuestion) return;
    const exists = flaggedIds.includes(currentQuestion.id);
    const nextFlags = exists
      ? flaggedIds.filter((id) => id !== currentQuestion.id)
      : [...flaggedIds, currentQuestion.id];
    setFlaggedIds(nextFlags);
    scheduleSave(answers, nextFlags);
  };

  const handleConfirmAdvance = async () => {
    if (advancing) return;
    setActionError(null);
    setAdvancing(true);
    try {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      await onAdvanceSection(answers, flaggedIds);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to start IT & Science section.');
    } finally {
      setAdvancing(false);
    }
  };

  const handleFinalSubmit = async () => {
    if (hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      await onSubmitExam(answers);
    } catch (err) {
      hasSubmittedRef.current = false;
      setSubmitting(false);
      setActionError(err instanceof Error ? err.message : 'Unable to submit exam.');
    }
  };

  const isLowTime = remainingSeconds <= 300;
  const selectedOption = currentQuestion ? answers[currentQuestion.id] : undefined;
  const isFlagged = currentQuestion ? flaggedIds.includes(currentQuestion.id) : false;

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      {/* Exam Workspace Header */}
      <header className="sticky top-0 z-30 border-b border-teal-900/10 bg-white">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-4 sm:px-6 sm:py-3 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <span className="max-w-[140px] truncate text-sm font-bold text-[#134E4A] sm:max-w-none sm:text-base">
              {settings.portalTitle}
            </span>
            <span className="hidden truncate text-sm text-slate-600 sm:inline">
              {admissionNumber} · {studentName}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <span className="hidden text-xs font-medium text-slate-500 md:inline">
              {syncMessage}
            </span>

            <div
              aria-label="Time remaining"
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-xs font-semibold tabular-nums sm:gap-2 sm:px-3 sm:text-sm ${
                isLowTime
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-teal-900/15 bg-[#CCFBF1]/45 text-[#115E59]'
              }`}
            >
              <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
              <span>{formatTimer(remainingSeconds)}</span>
            </div>

            {examPhase === 'optional' ? (
              <button
                type="button"
                onClick={() => setShowAdvanceModal(true)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#0F766E] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#115E59] sm:gap-2 sm:px-4 sm:text-sm"
              >
                <span>Start {compulsoryConfig.shortTitle}</span>
                <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowReviewModal(true)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#0F766E] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#115E59] sm:gap-2 sm:px-4 sm:text-sm"
              >
                <Send className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                <span>Review &amp; Submit</span>
              </button>
            )}
          </div>
        </div>

        {/* Sequential Stage Progress Bar */}
        <div className="border-t border-teal-900/10 bg-[#F8FAFC]">
          <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 px-3.5 py-2 sm:gap-3 sm:px-6 sm:py-2.5 lg:px-8">
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
              <div
                className={`inline-flex min-w-0 flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-sm ${
                  examPhase === 'optional'
                    ? 'bg-white text-[#0F766E] shadow-xs ring-1 ring-teal-900/15'
                    : 'text-emerald-700'
                }`}
              >
                {examPhase === 'compulsory' && (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>Stage 1: {optionalConfig.title}</span>
                {examPhase === 'optional' ? (
                  <span className="font-mono text-xs tabular-nums">
                    ({activeAnswered}/{activeQuestions.length})
                  </span>
                ) : (
                  <span className="text-xs font-medium text-emerald-700">Completed</span>
                )}
              </div>

              <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-400 sm:block" aria-hidden="true" />

              <div
                className={`inline-flex min-w-0 flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-sm ${
                  examPhase === 'compulsory'
                    ? 'bg-white text-[#0F766E] shadow-xs ring-1 ring-teal-900/15'
                    : 'text-slate-500'
                }`}
              >
                {examPhase === 'optional' && (
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>Stage 2: {compulsoryConfig.title}</span>
                {examPhase === 'compulsory' ? (
                  <span className="font-mono text-xs tabular-nums">
                    ({activeAnswered}/{activeQuestions.length})
                  </span>
                ) : (
                  <span className="text-xs font-normal text-slate-500">Starts after Stage 1</span>
                )}
              </div>
            </div>

            <p className="text-xs font-medium text-slate-600 tabular-nums">
              Pass target for {activeConfig.shortTitle}: {activeConfig.passScore}+ correct out of{' '}
              {activeQuestions.length}
            </p>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="mx-auto grid max-w-screen-2xl grid-cols-1 gap-6 px-3.5 py-5 sm:px-6 sm:py-8 lg:grid-cols-12 lg:px-8">
        {/* Question Card Area */}
        <section className="min-w-0 lg:col-span-8">
          {currentQuestion ? (
            <div className="rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-6 lg:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-teal-900/10 pb-4">
                <div className="min-w-0 text-sm font-medium text-slate-600 tabular-nums">
                  <span className="font-bold text-[#134E4A]">
                    Question {currentIndex + 1} of {activeQuestions.length}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span className="break-words">{activeConfig.title}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleFlag}
                    aria-pressed={isFlagged}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      isFlagged
                        ? 'border-amber-300 bg-amber-50 text-amber-800'
                        : 'border-teal-900/15 bg-white text-[#134E4A] hover:bg-[#CCFBF1]/40'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isFlagged ? 'Flagged' : 'Flag for Review'}</span>
                  </button>

                  {selectedOption !== undefined && (
                    <button
                      type="button"
                      onClick={handleClearAnswer}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-teal-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
                    >
                      <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clear Answer</span>
                    </button>
                  )}
                </div>
              </div>

              <h2 className="mt-5 break-words text-base font-semibold leading-relaxed text-[#134E4A] sm:mt-6 sm:text-xl">
                {currentQuestion.prompt}
              </h2>

              <div className="mt-5 space-y-2.5 sm:mt-6 sm:space-y-3" role="radiogroup" aria-label="Answer options">
                {currentQuestion.options.map((optionText, idx) => {
                  const optIdx = idx as 0 | 1 | 2 | 3;
                  const isChosen = selectedOption === optIdx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      role="radio"
                      aria-checked={isChosen}
                      onClick={() => handleSelectOption(optIdx)}
                      className={`group flex w-full items-center gap-3.5 rounded-xl border px-4 py-3.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                        isChosen
                          ? 'border-[#0F766E] bg-[#CCFBF1]/55 text-[#134E4A] ring-1 ring-[#0F766E]'
                          : 'border-teal-900/10 bg-white text-slate-800 hover:-translate-y-0.5 hover:border-[#0F766E]/50 hover:bg-[#CCFBF1]/25'
                      }`}
                    >
                      <span
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-bold transition-colors ${
                          isChosen
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-[#F8FAFC] text-[#134E4A] group-hover:bg-[#CCFBF1]'
                        }`}
                      >
                        {OPTION_LETTERS[idx]}
                      </span>
                      <span className="min-w-0 break-words text-sm font-medium leading-snug sm:text-base">
                        {optionText}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Navigation Footer */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-teal-900/10 pt-5 sm:mt-8">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-teal-900/20 bg-white px-3.5 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40 disabled:opacity-40 sm:px-4"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Previous</span>
                </button>

                {currentIndex < activeQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((i) => Math.min(activeQuestions.length - 1, i + 1))
                    }
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#115E59] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#0F766E] sm:px-4"
                  >
                    <span>Next Question</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : examPhase === 'optional' ? (
                  <button
                    type="button"
                    onClick={() => setShowAdvanceModal(true)}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#115E59] sm:px-4"
                  >
                    <span>Finish &amp; Start {compulsoryConfig.shortTitle}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowReviewModal(true)}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#115E59] sm:px-4"
                  >
                    <span>Review &amp; Submit</span>
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-teal-900/10 bg-white p-8 text-center text-sm text-slate-600">
              No questions found in this section.
            </div>
          )}
        </section>

        {/* Question Palette Sidebar */}
        <aside className="min-w-0 lg:col-span-4">
          <div className="rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-900/10 pb-3">
              <h3 className="text-sm font-bold text-[#134E4A]">Question Navigation</h3>
              <span className="font-mono text-xs font-semibold text-[#0F766E] tabular-nums">
                {activeAnswered} / {activeQuestions.length} answered
              </span>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              Answer all <span className="font-semibold text-[#134E4A]">{activeQuestions.length}</span>{' '}
              questions in {activeConfig.title}. Get at least{' '}
              <span className="font-semibold text-[#134E4A]">{activeConfig.passScore}+</span> right
              to pass this section.
            </p>

            <div className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-5">
              {activeQuestions.map((q, idx) => {
                const answered = answers[q.id] !== undefined;
                const flagged = flaggedIds.includes(q.id);
                const isCurrent = idx === currentIndex;

                let btnClass =
                  'border-teal-900/15 bg-white text-[#134E4A] hover:bg-[#CCFBF1]/40';
                if (answered) {
                  btnClass = 'border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#115E59]';
                } else if (flagged) {
                  btnClass = 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-label={`Question ${idx + 1}${answered ? ', answered' : ''}${flagged ? ', flagged' : ''}`}
                    onClick={() => setCurrentIndex(idx)}
                    className={`relative h-9 rounded-lg border font-mono text-xs font-semibold tabular-nums transition-colors ${btnClass} ${
                      isCurrent ? 'ring-2 ring-[#115E59] ring-offset-1' : ''
                    }`}
                  >
                    {idx + 1}
                    {flagged && answered && <span className="sr-only">(flagged)</span>}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-teal-900/10 pt-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                Answered
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Flag className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                Flagged
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-3 w-3 rounded-xs border border-teal-900/25 bg-white"
                  aria-hidden="true"
                />
                Unanswered
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* Advance to Stage 2 (IT & Science) Modal */}
      {showAdvanceModal && examPhase === 'optional' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="advance-dialog-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-teal-900/15 bg-white p-5 shadow-xl sm:p-6">
            <h2 id="advance-dialog-title" className="text-lg font-bold text-[#134E4A] sm:text-xl">
              Finish {optionalConfig.title} &amp; Start {compulsoryConfig.title}?
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Once you proceed to {compulsoryConfig.title} ({compulsoryQuestionsCountLabel(settings)}
              ), your answers for {optionalConfig.title} are locked.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-y border-teal-900/10 py-3.5 text-sm">
              <span className="font-medium text-slate-700">Stage 1 Answered</span>
              <span className="font-mono font-bold text-[#134E4A] tabular-nums">
                {activeAnswered} / {activeQuestions.length} questions
              </span>
            </div>

            {activeAnswered < activeQuestions.length && (
              <div className="mt-4 flex flex-wrap items-start justify-between gap-3 border-b border-amber-200 bg-amber-50/80 p-3 text-xs font-medium text-amber-900">
                <div className="flex min-w-0 items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    {activeQuestions.length - activeAnswered} question(s) are still unanswered in{' '}
                    {optionalConfig.title}.
                  </span>
                </div>
                {firstUnansweredIdx >= 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentIndex(firstUnansweredIdx);
                      setShowAdvanceModal(false);
                    }}
                    className="shrink-0 font-semibold text-[#0F766E] underline hover:text-[#115E59]"
                  >
                    Jump to #{firstUnansweredIdx + 1}
                  </button>
                )}
              </div>
            )}

            {actionError && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-600">
                {actionError}
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse items-stretch justify-end gap-2.5 sm:flex-row sm:items-center sm:gap-3">
              <button
                type="button"
                disabled={advancing}
                onClick={() => setShowAdvanceModal(false)}
                className="min-h-10 rounded-lg border border-teal-900/20 bg-white px-4 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
              >
                Continue Stage 1
              </button>
              <button
                type="button"
                disabled={advancing}
                onClick={handleConfirmAdvance}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
              >
                <span>{advancing ? 'Loading Stage 2...' : `Start ${compulsoryConfig.title}`}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Final Review & Submit Modal (Stage 2) */}
      {showReviewModal && examPhase === 'compulsory' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-dialog-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-teal-900/15 bg-white p-5 shadow-xl sm:p-6">
            <h2 id="submit-dialog-title" className="text-lg font-bold text-[#134E4A] sm:text-xl">
              Submit Final Examination
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Review your Stage 2 progress before submitting your exam to unlock your Mystery Result
              Box.
            </p>

            <div className="mt-5 divide-y divide-teal-900/10 border-y border-teal-900/10 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="font-medium text-slate-700">Stage 1: {optionalConfig.title}</span>
                <span className="font-semibold text-emerald-700">Completed &amp; Locked</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="font-medium text-slate-700">Stage 2: {compulsoryConfig.title}</span>
                <span className="font-mono font-bold text-[#134E4A] tabular-nums">
                  {activeAnswered} / {activeQuestions.length} answered
                </span>
              </div>
            </div>

            {activeAnswered < activeQuestions.length && (
              <div className="mt-4 flex flex-wrap items-start justify-between gap-3 border-b border-amber-200 bg-amber-50/80 p-3 text-xs font-medium text-amber-900">
                <div className="flex min-w-0 items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    You still have {activeQuestions.length - activeAnswered} unanswered question(s)
                    in {compulsoryConfig.title}.
                  </span>
                </div>
                {firstUnansweredIdx >= 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentIndex(firstUnansweredIdx);
                      setShowReviewModal(false);
                    }}
                    className="shrink-0 font-semibold text-[#0F766E] underline hover:text-[#115E59]"
                  >
                    Jump to #{firstUnansweredIdx + 1}
                  </button>
                )}
              </div>
            )}

            {actionError && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-600">
                {actionError}
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse items-stretch justify-end gap-2.5 sm:flex-row sm:items-center sm:gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowReviewModal(false)}
                className="min-h-10 rounded-lg border border-teal-900/20 bg-white px-4 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
              >
                Return to Exam
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="min-h-10 rounded-lg bg-[#0F766E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Submit & Open Mystery Box'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function compulsoryQuestionsCountLabel(settings: ExamSettings): string {
  return `${settings.compulsoryTotalQuestions} MCQs`;
}
