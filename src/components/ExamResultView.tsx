import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Gift,
  Home,
  ListChecks,
  MinusCircle,
  Sparkles,
  Star,
  Trophy,
  XCircle,
} from 'lucide-react';
import { buildFullBankReport } from '../lib/examRules';
import type { QuestionReviewItem, SectionConfig, SubmissionRecord } from '../lib/types';
import { RedSmokeCanvas } from './RedSmokeCanvas';

interface ExamResultViewProps {
  admissionNumber: string;
  studentName: string;
  submission: SubmissionRecord | null;
  sectionConfigs: SectionConfig[];
  reviewItems?: QuestionReviewItem[];
  onExit: () => void;
}

type ResultTab = 'summary' | 'analytics' | 'review';
type ReviewFilter = 'correct' | 'incorrect' | 'unanswered';
type BoxStage = 'sealed' | 'opening' | 'counting' | 'unlocked';

const LETTERS = ['A', 'B', 'C', 'D'] as const;
const MYSTERY_BOX_IMG =
  '/assets/aistudio/Mystery-Sunday_____What_s_Inside_the_Mystery_Box__2dcebae0.jpg';

export const ExamResultView: React.FC<ExamResultViewProps> = ({
  admissionNumber,
  studentName,
  submission,
  sectionConfigs,
  reviewItems = [],
  onExit,
}) => {
  const [boxStage, setBoxStage] = useState<BoxStage>('sealed');
  const [displayScore, setDisplayScore] = useState(0);
  const [boxImgError, setBoxImgError] = useState(false);
  const [activeTab, setActiveTab] = useState<ResultTab>('summary');
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>(() => {
    if (reviewItems.some((item) => item.status === 'correct')) return 'correct';
    if (reviewItems.some((item) => item.status === 'incorrect')) return 'incorrect';
    if (reviewItems.some((item) => item.status === 'unanswered')) return 'unanswered';
    return 'correct';
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const report = useMemo(
    () => (submission ? buildFullBankReport(submission, sectionConfigs) : null),
    [submission, sectionConfigs],
  );

  // Stage 1 -> Stage 2: Billowing red smoke reveal (~2.75s) before landing on the Red Result Page
  useEffect(() => {
    if (boxStage !== 'opening' || !submission) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setDisplayScore(submission.totalCorrect);
      setBoxStage('unlocked');
      return;
    }

    const openTimer = window.setTimeout(() => {
      setDisplayScore(0);
      setBoxStage('counting');
    }, 2750);

    return () => {
      window.clearTimeout(openTimer);
    };
  }, [boxStage, submission]);

  // Stage 2 -> Stage 3: Medium-speed steady 1, 2, 3... live score count-up until target score
  useEffect(() => {
    if (boxStage !== 'counting' || !submission) return;
    const target = Math.max(0, submission.totalCorrect);

    if (target === 0) {
      setDisplayScore(0);
      setBoxStage('unlocked');
      return;
    }

    setDisplayScore(0);
    // Medium steady step pace (~42ms to 95ms per +1 tick) so 0, 1, 2, 3... reads clearly live
    const stepMs = Math.min(95, Math.max(42, Math.round(3600 / target)));
    let current = 0;

    const timerId = window.setInterval(() => {
      current += 1;
      setDisplayScore(current);
      if (current >= target) {
        window.clearInterval(timerId);
        setBoxStage('unlocked');
      }
    }, stepMs);

    return () => {
      window.clearInterval(timerId);
    };
  }, [boxStage, submission]);

  // Celebratory confetti burst once score finishes counting up on Pass
  useEffect(() => {
    if (boxStage !== 'unlocked' || !submission?.passed) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#FDE047', '#F59E0B', '#FFFFFF', '#FCA5A5', '#EF4444'];
    const particles = Array.from({ length: 75 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 140,
      vx: (Math.random() - 0.5) * 4,
      vy: 2.5 + Math.random() * 3.5,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.15,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    let frameId = 0;
    let frame = 0;
    const render = () => {
      frame += 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      }
      if (frame < 160) {
        frameId = window.requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
    frameId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [boxStage, submission?.passed]);

  const reviewCounts = useMemo(() => {
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;
    for (const item of reviewItems) {
      if (item.status === 'correct') correct += 1;
      else if (item.status === 'incorrect') incorrect += 1;
      else unanswered += 1;
    }
    return { correct, incorrect, unanswered, total: reviewItems.length };
  }, [reviewItems]);

  const filteredReview = useMemo(() => {
    return reviewItems.filter((item) => item.status === reviewFilter);
  }, [reviewItems, reviewFilter]);

  if (!submission || !report) {
    return (
      <main className="mx-auto max-w-3xl px-3.5 py-8 sm:px-6 sm:py-12">
        <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 text-emerald-700">
            <CheckCircle2 className="h-7 w-7 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold">Examination Submitted</p>
              <h1 className="fluid-section-title font-bold text-[#134E4A]">Answer Sheet Recorded</h1>
            </div>
          </div>

          <p className="mt-3 break-words text-sm text-slate-600">
            Candidate <span className="font-mono font-semibold text-[#134E4A]">{admissionNumber}</span>
            <span aria-hidden="true"> · </span>
            <span>{studentName}</span>
          </p>

          <div className="mt-6 flex items-start gap-3 border-y border-teal-900/10 py-5 text-sm text-slate-700">
            <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E]" aria-hidden="true" />
            <p>
              Your responses have been locked and stored securely. Detailed marks and Pass/Fail
              status will be published by your institution administrator.
            </p>
          </div>

          <div className="mt-8 flex justify-end">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] sm:w-auto"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>Return to Login</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const opt = submission.optionalBreakdown;
  const comp = submission.compulsoryBreakdown;
  const optGap = Math.max(0, opt.passScore - opt.correct);
  const compGap = Math.max(0, comp.passScore - comp.correct);

  // Phase 1 & Phase 2: Sealed Box + Dramatic Red Smoke Opening Sequence
  if (boxStage === 'sealed' || boxStage === 'opening') {
    const isOpening = boxStage === 'opening';
    return (
      <div className="relative min-h-[calc(100vh-4rem)] w-full overflow-hidden bg-gradient-to-b from-[#2B0606] via-[#450A0A] to-[#2B0606] px-3.5 py-6 sm:px-6 sm:py-12">
        {isOpening && <RedSmokeCanvas mode="burst" />}

        <main className="relative z-10 mx-auto max-w-2xl">
          <div
            data-box-stage={boxStage}
            className="overflow-hidden rounded-2xl border border-red-400/25 bg-[#3A0909]/90 shadow-2xl shadow-red-950/60 backdrop-blur-sm"
          >
            <div className="relative flex justify-center overflow-hidden bg-gradient-to-b from-[#1F0404] via-[#450A0A] to-[#5C0D0D] px-4 pt-5 pb-4 sm:pt-6">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(239,68,68,0.52)_0%,rgba(153,27,27,0.28)_48%,transparent_75%)] ${
                  isOpening ? 'animate-red-halo' : 'opacity-70'
                }`}
              />

              {!boxImgError ? (
                <div className="relative z-10 mx-auto h-60 w-full max-w-sm overflow-hidden rounded-2xl border border-red-400/25 shadow-xl shadow-red-950/70 sm:h-80 md:h-96">
                  <img
                    src={MYSTERY_BOX_IMG}
                    alt="Glowing Mystery Result Box ready to release red smoke"
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={() => setBoxImgError(true)}
                    className={`h-full w-full object-cover ${
                      isOpening ? 'animate-red-box-open' : 'animate-mystery-float'
                    }`}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_42%,rgba(69,10,10,0.72)_100%)]"
                  />
                </div>
              ) : (
                <div className="relative z-10 flex h-60 w-full flex-col items-center justify-center text-white sm:h-80 md:h-96">
                  <div
                    className={`inline-flex h-20 w-20 items-center justify-center rounded-2xl bg-red-600 text-white shadow-lg shadow-red-950/60 ${
                      isOpening ? 'animate-red-box-open' : 'animate-mystery-float'
                    }`}
                  >
                    <Gift className="h-10 w-10" aria-hidden="true" />
                  </div>
                  <p className="mt-4 text-sm font-semibold text-red-100">Mystery Result Box</p>
                </div>
              )}
            </div>

            <div className="bg-white p-5 text-center sm:p-8">
              <p className="break-words text-xs font-semibold uppercase tracking-wider text-[#B91C1C]">
                Exam Completed · {admissionNumber} · {studentName}
              </p>
              <h1 className="fluid-section-title mt-2 font-bold tracking-tight text-[#450A0A]">
                {isOpening
                  ? 'Releasing Red Smoke & Unlocking Your Result...'
                  : 'Your Mystery Result Box Is Ready!'}
              </h1>
              <p className="mx-auto mt-2.5 max-w-lg text-sm leading-relaxed text-slate-600">
                {isOpening
                  ? 'Red smoke is clearing to reveal your complete Red Result Page, live score count-up, and full section report.'
                  : `Open the Surprise Box to release the red smoke reveal and unlock your full Red Result Page (${report.totalBankQuestions}-question total, all 4 sections, analytics, and answer review).`}
              </p>

              {isOpening ? (
                <div className="mx-auto mt-6 max-w-sm space-y-2 sm:mt-7">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#991B1B]">
                    <span>Releasing Red Smoke...</span>
                    <span>Opening Red Result Page</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-red-100">
                    <div className="animate-mystery-fill h-full rounded-full bg-gradient-to-r from-[#991B1B] via-[#DC2626] to-[#EF4444]" />
                  </div>
                </div>
              ) : (
                <div className="mt-6 flex justify-center sm:mt-7">
                  <button
                    type="button"
                    onClick={() => setBoxStage('opening')}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-[#B91C1C] px-7 py-3.5 text-base font-semibold text-white shadow-md shadow-red-900/25 transition-colors hover:bg-[#991B1B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C] sm:w-auto"
                  >
                    <Sparkles className="h-5 w-5" aria-hidden="true" />
                    <span>Open Surprise Box</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const animationDone = boxStage === 'unlocked';

  const bankFillPercent = Math.min(
    100,
    Math.round((displayScore / Math.max(1, report.totalBankQuestions)) * 1000) / 10,
  );
  const examFillPercent = Math.min(
    100,
    Math.round((displayScore / Math.max(1, report.examQuestionsCount)) * 1000) / 10,
  );

  // Phase 3 & Phase 4: Full-Bleed Red Result Page with all results and report
  return (
    <div className="relative min-h-[calc(100vh-4rem)] w-full overflow-hidden bg-gradient-to-b from-[#450A0A] via-[#7F1D1D] to-[#450A0A]">
      <RedSmokeCanvas mode="ambient" />

      {/* Lingering red smoke parting smoothly over the newly unveiled Red Result Page */}
      <div
        aria-hidden="true"
        className="animate-red-smoke-clear pointer-events-none fixed inset-0 z-30 bg-[radial-gradient(circle_at_center,rgba(220,38,38,0.88)_0%,rgba(127,29,29,0.95)_60%,rgba(69,10,10,0.98)_100%)]"
      />

      <main className="animate-red-page-reveal relative z-10 mx-auto max-w-6xl px-3.5 py-6 sm:px-6 sm:py-10 lg:px-8">
        {animationDone && submission.passed && (
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-40"
          />
        )}

        <div className="rounded-2xl border border-red-300/35 bg-[#FFF5F5] p-4 shadow-2xl shadow-red-950/50 sm:p-6 lg:p-8">
          {/* Top Live Count-Up + 180-Question Total Result Banner */}
          <section
            aria-label="180-question total examination result"
            data-box-stage={boxStage}
            data-score-target={submission.totalCorrect}
            data-score-display={displayScore}
            data-score-animating={animationDone ? 'false' : 'true'}
            className="rounded-xl border border-red-400/30 bg-gradient-to-br from-[#7F1D1D] via-[#991B1B] to-[#B91C1C] p-4 text-white shadow-lg sm:p-6"
          >
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3.5 sm:gap-4">
                <div
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm sm:h-12 sm:w-12 ${
                    !animationDone
                      ? 'bg-white/20 text-white'
                      : submission.passed
                        ? 'bg-emerald-500 text-white'
                        : 'bg-[#450A0A] text-red-100'
                  }`}
                >
                {!animationDone ? (
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                ) : submission.passed ? (
                  <Trophy className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <Star className="h-6 w-6" aria-hidden="true" />
                )}
              </div>

              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-red-100">
                  {!animationDone
                    ? 'Red Smoke Cleared · Calculating Your Score...'
                    : submission.passed
                      ? 'PASS — Red Surprise Result Unlocked'
                      : 'FAIL — Red Surprise Result Unlocked'}
                </p>

                <h1 className="fluid-section-title mt-1 break-words font-bold text-white">
                  {!animationDone
                    ? `Revealing Score for ${studentName}...`
                    : submission.passed
                      ? `Congratulations, ${studentName}! You Passed!`
                      : `Keep Pushing, ${studentName}!`}
                </h1>

                <p className="mt-1 text-sm text-red-50">
                  {!animationDone ? (
                    'Watch your earned marks count up and lock onto your final result.'
                  ) : submission.passed ? (
                    <>
                      You cleared {opt.sectionTitle} ({opt.passScore}+) and {comp.sectionTitle} (
                      {comp.passScore}+) with{' '}
                      <span className="font-mono font-bold text-white tabular-nums">
                        {submission.totalCorrect} / {report.totalBankQuestions}
                      </span>{' '}
                      across the 180-question portal.
                    </>
                  ) : (
                    <>
                      Result: <span className="font-bold text-amber-200">FAIL</span>. You answered{' '}
                      <span className="font-mono font-bold text-white tabular-nums">
                        {submission.totalCorrect}
                      </span>{' '}
                      questions correctly out of{' '}
                      <span className="font-mono font-bold text-white tabular-nums">
                        {report.totalBankQuestions}
                      </span>{' '}
                      total portal questions.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="w-full rounded-xl border border-white/25 bg-white px-4 py-3 text-left shadow-sm sm:w-auto sm:shrink-0 sm:px-5 sm:text-right">
              <p className="text-xs font-semibold text-red-800/80">
                Total Score ({report.totalBankQuestions} Questions)
              </p>
              <p className="mt-0.5 font-mono text-2xl font-bold text-[#7F1D1D] tabular-nums sm:text-3xl">
                {displayScore}
                <span className="text-lg font-medium text-red-900/50">
                  {' '}
                  / {report.totalBankQuestions}
                </span>
              </p>
              <p
                className={`mt-1 inline-flex items-center gap-1 text-sm font-bold ${
                  !animationDone
                    ? 'text-[#B91C1C]'
                    : submission.passed
                      ? 'text-emerald-700'
                      : 'text-red-700'
                }`}
              >
                {!animationDone ? (
                  <span>Counting...</span>
                ) : submission.passed ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>FINAL: PASS</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    <span>FINAL: FAIL</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Synchronized Score Count-Up Bar */}
          <div className="mt-5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs font-semibold text-red-50 tabular-nums">
              <span>
                180-Question Score Meter: {displayScore} / {report.totalBankQuestions} ({bankFillPercent}%)
              </span>
              <span>
                Your Exam Attempted Paper: {displayScore} / {report.examQuestionsCount} (
                {examFillPercent}%)
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-white/25 ring-1 ring-white/20">
              <div
                className={`h-full rounded-full ${
                  !animationDone
                    ? 'bg-amber-300'
                    : submission.passed
                      ? 'bg-emerald-400'
                      : 'bg-amber-400'
                }`}
                style={{ width: `${bankFillPercent}%` }}
              />
            </div>
          </div>
        </section>

        <p className="mt-5 break-words text-sm text-red-950/80">
          Candidate <span className="font-mono font-semibold text-[#7F1D1D]">{admissionNumber}</span>
          <span aria-hidden="true"> · </span>
          <span>{studentName}</span>
          <span aria-hidden="true"> · </span>
          <span>Selected Track: {opt.sectionTitle}</span>
        </p>

        {/* Top 180-Question + Right vs Wrong Answer Summary Strip */}
        <div className="mt-4 grid grid-cols-1 gap-4 border-y border-red-200 py-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-red-200 bg-white p-4">
            <p className="text-xs font-semibold text-[#991B1B]">
              Total Result ({report.totalBankQuestions} Questions)
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#450A0A] tabular-nums">
              {displayScore}{' '}
              <span className="text-base font-medium text-red-900/50">
                / {report.totalBankQuestions}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              Exam Paper: {displayScore} / {report.examQuestionsCount} (
              {animationDone ? submission.totalPercentage : examFillPercent}%)
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4">
            <p className="text-xs font-semibold text-emerald-800">Right Answers (Correct)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
              {displayScore}
            </p>
            <p className="mt-1 text-xs text-emerald-700 tabular-nums">
              Attempted {report.examAttempted} of {report.examQuestionsCount} exam questions
            </p>
          </div>

          <div className="rounded-xl border border-red-300 bg-red-100/75 p-4">
            <p className="text-xs font-semibold text-red-900">Wrong Answers</p>
            <p className="mt-1 font-mono text-2xl font-bold text-red-900 tabular-nums">
              {report.examWrong}
            </p>
            <p className="mt-1 text-xs text-red-800 tabular-nums">
              {report.examUnanswered} skipped · {report.examCouldNotAnswer} missed total
            </p>
          </div>

          <div className="rounded-xl border border-red-200 bg-white p-4">
            <p className="text-xs font-semibold text-[#991B1B]">
              Could Not Answer (All {report.totalBankQuestions} Qs)
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#450A0A] tabular-nums">
              {report.bankCouldNotAnswer}
            </p>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              Time: {Math.floor(submission.durationUsedSeconds / 60)}m{' '}
              {submission.durationUsedSeconds % 60}s
            </p>
          </div>
        </div>

        {/* Sub-navigation Tabs (No Leaderboard) */}
        <div
          role="tablist"
          aria-label="Result sections"
          className="mt-6 grid grid-cols-1 gap-1.5 rounded-lg border border-red-200 bg-white p-1.5 sm:flex sm:flex-wrap sm:items-center sm:p-1"
        >
          {(
            [
              {
                id: 'summary',
                label: '180 Total & All Section Results',
                icon: <Award className="h-4 w-4 shrink-0" aria-hidden="true" />,
              },
              {
                id: 'analytics',
                label: 'Performance Analytics',
                icon: <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />,
              },
              {
                id: 'review',
                label: 'Your Answers & Admin Key',
                icon: <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />,
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors sm:w-auto sm:justify-start ${
                  active ? 'bg-[#B91C1C] text-white shadow-xs' : 'text-[#7F1D1D] hover:bg-red-50'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: 180 Total + All 4 Section Results */}
        {activeTab === 'summary' && (
          <div className="mt-6 space-y-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#7F1D1D]">
                  All Section Results (4 Sections · {report.totalBankQuestions} Total Questions)
                </h2>
                <span className="text-xs font-semibold text-red-900/75 tabular-nums">
                  Answered Correctly: {report.answeredCorrectly} · Could Not Answer (180):{' '}
                  {report.bankCouldNotAnswer}
                </span>
              </div>

              <div className="mt-3 divide-y divide-red-200/80 rounded-xl border border-red-200 bg-white">
                {report.sections.map((sec) => {
                  const gap = Math.max(0, sec.passScore - sec.correct);
                  return (
                    <div
                      key={sec.sectionId}
                      className={`flex flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5 sm:py-4 ${
                        !sec.selected ? 'bg-red-50/45' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-500">
                          {sec.kind === 'compulsory'
                            ? 'Stage 2 · Compulsory Section'
                            : sec.selected
                              ? 'Stage 1 · Selected Optional Track'
                              : 'Stage 1 · Optional Track (Not Selected)'}
                        </p>
                        <p className="text-base font-bold text-[#450A0A]">{sec.sectionTitle}</p>
                        {sec.selected ? (
                          <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                            Answered Correctly:{' '}
                            <span className="font-semibold text-emerald-700">{sec.correct}</span> ·
                            Could Not Answer:{' '}
                            <span className="font-semibold text-red-700">{sec.couldNotAnswer}</span>{' '}
                            ({sec.wrong} wrong, {sec.unanswered} skipped) · Pass Target:{' '}
                            {sec.passScore}+
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            Answered Correctly: 0 · Could Not Answer / Not Attempted:{' '}
                            {sec.couldNotAnswer} of {sec.totalQuestions}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-6 sm:text-right">
                        <div>
                          <p className="text-xs text-slate-500">Marks</p>
                          <p className="font-mono text-xl font-bold text-[#7F1D1D] tabular-nums">
                            {sec.correct} / {sec.totalQuestions}
                          </p>
                        </div>
                        <div className="min-w-[115px]">
                          <p className="text-xs text-slate-500">Status</p>
                          {sec.selected ? (
                            <p
                              className={`text-sm font-bold tabular-nums ${
                                sec.passed ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {sec.passed ? 'Pass' : `Fail (Need ${gap} more)`}
                            </p>
                          ) : (
                            <p className="text-xs font-semibold text-slate-500">Not Selected</p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {!submission.passed && (
              <div className="rounded-lg border border-red-200 bg-white p-4 text-sm text-red-950/85">
                <p className="font-semibold text-[#991B1B]">Next-Attempt Focus</p>
                <p className="mt-1">
                  {optGap > 0 && compGap > 0
                    ? `Score ${optGap} more correct in ${opt.sectionTitle} and ${compGap} more correct in ${comp.sectionTitle} to achieve an overall Pass.`
                    : optGap > 0
                      ? `You cleared ${comp.sectionTitle}! Score ${optGap} more correct in ${opt.sectionTitle} to pass overall.`
                      : `You cleared ${opt.sectionTitle}! Score ${compGap} more correct in ${comp.sectionTitle} to pass overall.`}
                </p>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Performance Analytics */}
        {activeTab === 'analytics' && (
          <div className="mt-6 space-y-6">
            <h2 className="text-base font-bold text-[#7F1D1D]">
              Performance Analytics &amp; Answer Distribution
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Answered Correctly</span>
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
                  {report.answeredCorrectly} / {report.examQuestionsCount}
                </p>
              </div>

              <div className="rounded-xl border border-red-200 bg-red-50/60 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-red-800">
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Wrong Answers</span>
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-red-800 tabular-nums">
                  {report.examWrong} / {report.examQuestionsCount}
                </p>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                  <MinusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Skipped / Unanswered</span>
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-amber-800 tabular-nums">
                  {report.examUnanswered} / {report.examQuestionsCount}
                </p>
              </div>
            </div>

            <div className="space-y-5 rounded-xl border border-red-200 bg-white p-5">
              {report.sections.map((sec) => {
                const targetPct = Math.round((sec.passScore / Math.max(1, sec.totalQuestions)) * 100);
                return (
                  <div key={sec.sectionId} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-bold text-[#450A0A]">
                        {sec.sectionTitle}
                        {!sec.selected && (
                          <span className="ml-2 text-xs font-normal text-slate-500">
                            (Not Selected)
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-xs font-semibold text-red-900/75 tabular-nums">
                        Correct: {sec.correct}/{sec.totalQuestions} · Could Not Answer:{' '}
                        {sec.couldNotAnswer} · Target: {sec.passScore}+ ({targetPct}%)
                      </span>
                    </div>
                    <div className="relative h-3.5 w-full overflow-hidden rounded-full bg-red-100">
                      <div
                        className={`h-full rounded-full transition-all ${
                          !sec.selected
                            ? 'bg-red-200'
                            : sec.passed
                              ? 'bg-[#B91C1C]'
                              : 'bg-amber-500'
                        }`}
                        style={{ width: `${Math.min(100, sec.percentage)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: Answer Key Review */}
        {activeTab === 'review' && (
          <div className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#7F1D1D]">
                Question-by-Question Answer Review
              </h2>

              <div className="grid w-full grid-cols-3 gap-1 rounded-lg border border-red-200 bg-white p-1 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                {(
                  [
                    { id: 'correct', label: `Correct (${reviewCounts.correct})` },
                    { id: 'incorrect', label: `Incorrect (${reviewCounts.incorrect})` },
                    { id: 'unanswered', label: `Unanswered (${reviewCounts.unanswered})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setReviewFilter(f.id)}
                    className={`min-h-9 rounded-md px-2 py-1.5 text-center text-xs font-semibold transition-colors tabular-nums sm:px-3 ${
                      reviewFilter === f.id
                        ? 'bg-[#B91C1C] text-white'
                        : 'text-[#7F1D1D] hover:bg-red-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredReview.length === 0 ? (
              <div className="rounded-xl border border-teal-900/10 bg-[#F8FAFC] p-6 text-center text-sm text-slate-600 sm:p-8">
                {reviewItems.length === 0
                  ? 'Detailed question-by-question answer review is only recorded for newly completed sessions.'
                  : 'No questions match the selected filter.'}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredReview.map((item, idx) => (
                  <article
                    key={item.questionId}
                    className="rounded-xl border border-red-200 bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                        Question #{idx + 1} ·{' '}
                        {item.sectionId === 'it_science'
                          ? 'IT & Science Department'
                          : opt.sectionTitle}
                      </span>

                      {item.status === 'correct' && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Correct</span>
                        </span>
                      )}
                      {item.status === 'incorrect' && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          <span>Incorrect</span>
                        </span>
                      )}
                      {item.status === 'unanswered' && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                          <MinusCircle className="h-4 w-4" aria-hidden="true" />
                          <span>Unanswered</span>
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 break-words text-base font-semibold text-[#450A0A]">{item.prompt}</h3>

                    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-medium">
                      <span className="break-words text-slate-600">
                        Your Answer:{' '}
                        <strong
                          className={
                            item.selectedIndex === null
                              ? 'text-amber-700'
                              : item.selectedIndex === item.correctIndex
                                ? 'text-emerald-700'
                                : 'text-red-700'
                          }
                        >
                          {item.selectedIndex !== null
                            ? `${LETTERS[item.selectedIndex]}. ${item.options[item.selectedIndex]}`
                            : 'Not Answered'}
                        </strong>
                      </span>
                      {item.status !== 'unanswered' && item.correctIndex !== null ? (
                        <span className="break-words text-slate-600">
                          Admin Correct Answer:{' '}
                          <strong className="text-emerald-700">
                            {LETTERS[item.correctIndex]}. {item.options[item.correctIndex]}
                          </strong>
                        </span>
                      ) : (
                        <span className="text-amber-700">
                          Correct Answer: Hidden for unanswered questions
                        </span>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {item.options.map((optText, optIdx) => {
                        const revealCorrect =
                          item.status !== 'unanswered' && item.correctIndex !== null;
                        const isCorrectOpt = revealCorrect && optIdx === item.correctIndex;
                        const isSelectedOpt = optIdx === item.selectedIndex;

                        let boxClass = 'border-teal-900/10 bg-[#F8FAFC] text-slate-700';
                        if (isCorrectOpt) {
                          boxClass =
                            'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold';
                        } else if (isSelectedOpt && !isCorrectOpt) {
                          boxClass = 'border-red-300 bg-red-50 text-red-900 font-semibold';
                        }

                        return (
                          <div
                            key={optIdx}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${boxClass}`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="shrink-0 font-mono text-xs font-bold">{LETTERS[optIdx]}.</span>
                              <span className="min-w-0 break-words">{optText}</span>
                            </div>
                            {isCorrectOpt && (
                              <span className="shrink-0 text-xs font-bold text-emerald-700">
                                {isSelectedOpt ? 'Your Pick · Admin Correct' : 'Admin Correct'}
                              </span>
                            )}
                            {isSelectedOpt && !isCorrectOpt && (
                              <span className="shrink-0 text-xs font-bold text-red-700">
                                Your Pick (Wrong)
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="mt-8 flex justify-end border-t border-red-200 pt-6">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#B91C1C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#991B1B] sm:w-auto"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Return to Login</span>
          </button>
        </div>
      </div>
    </main>
    </div>
  );
};
