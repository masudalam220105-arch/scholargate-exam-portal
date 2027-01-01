import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Cpu,
  Film,
  FlaskConical,
  HelpCircle,
  LogOut,
} from 'lucide-react';
import { enterExamFullscreen } from '../lib/fullscreen';
import type { ExamSettings, OptionalSectionId, SectionConfig } from '../lib/types';

interface TrackSelectionViewProps {
  admissionNumber: string;
  studentName: string;
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  onStartExam: (optionalSection: OptionalSectionId) => Promise<void>;
  onLogout: () => void;
}

type DashboardTab = 'setup' | 'guidelines';

const TRACK_ICONS: Record<OptionalSectionId, React.ReactNode> = {
  arduino_kit: <Cpu className="h-5 w-5" aria-hidden="true" />,
  ai_scientist: <FlaskConical className="h-5 w-5" aria-hidden="true" />,
  video_maker: <Film className="h-5 w-5" aria-hidden="true" />,
};

export const TrackSelectionView: React.FC<TrackSelectionViewProps> = ({
  admissionNumber,
  studentName,
  settings,
  sectionConfigs,
  onStartExam,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('setup');
  const [selected, setSelected] = useState<OptionalSectionId | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const optionalConfigs = sectionConfigs.filter(
    (s): s is SectionConfig & { id: OptionalSectionId } => s.kind === 'optional',
  );
  const compulsoryConfig = sectionConfigs.find((s) => s.kind === 'compulsory');
  const totalQuestions = settings.optionalTotalQuestions + settings.compulsoryTotalQuestions;

  const handleStart = async () => {
    if (!selected) {
      setError('Select one optional section before starting the exam.');
      return;
    }
    setError(null);
    setStarting(true);
    void enterExamFullscreen();
    try {
      await onStartExam(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start exam.');
      setStarting(false);
    }
  };

  const navItems: Array<{ id: DashboardTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'setup',
      label: 'Track Selection',
      icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'guidelines',
      label: 'Exam Rules',
      icon: <HelpCircle className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  return (
    <div className="mx-auto grid max-w-screen-2xl grid-cols-1 gap-6 px-3.5 py-6 sm:px-6 sm:py-8 lg:grid-cols-12 lg:gap-8 lg:px-8">
      {/* Sidebar Navigation */}
      <aside className="min-w-0 lg:col-span-3">
        <div className="rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-5">
          <p className="text-xs font-semibold text-[#0F766E]">Student Portal</p>
          <p className="mt-1 break-words text-base font-bold text-[#134E4A]">{studentName}</p>
          <p className="break-all font-mono text-xs text-slate-500">{admissionNumber}</p>

          <nav
            aria-label="Student dashboard navigation"
            className="mt-4 grid grid-cols-2 gap-1.5 border-t border-teal-900/10 pt-4 sm:mt-5 lg:flex lg:flex-col"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm lg:justify-start lg:px-3.5 lg:py-2.5 ${
                    active ? 'bg-[#0F766E] text-white' : 'text-[#134E4A] hover:bg-[#CCFBF1]/50'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-4 border-t border-teal-900/10 pt-4 sm:mt-5">
            <button
              type="button"
              onClick={onLogout}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-teal-900/20 bg-white px-3.5 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Dashboard Content */}
      <main className="min-w-0 lg:col-span-9">
        {activeTab === 'setup' && (
          <div className="space-y-6 sm:space-y-8">
            <div className="border-b border-teal-900/10 pb-4 sm:pb-5">
              <p className="text-xs font-semibold text-[#0F766E]">Examination Setup</p>
              <h1 className="fluid-page-title mt-1 font-bold tracking-tight text-[#134E4A]">
                Choose Your Optional Track
              </h1>
            </div>

            {/* Step 1: Choose 1 Optional Section */}
            <section>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#134E4A]">
                  Stage 1: Select 1 Optional Section
                </h2>
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  Answer all {settings.optionalTotalQuestions} MCQs · Pass target {settings.optionalPassScore}+
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {optionalConfigs.map((sec) => {
                  const isSelected = selected === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelected(sec.id);
                        setError(null);
                      }}
                      className={`flex flex-col justify-between rounded-xl border p-5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                        isSelected
                          ? 'border-[#0F766E] bg-[#CCFBF1]/45 ring-1 ring-[#0F766E]'
                          : 'border-teal-900/10 bg-white hover:border-[#0F766E]/50 hover:bg-[#CCFBF1]/20'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <div
                            className={`inline-flex h-10 w-10 items-center justify-center rounded-lg ${
                              isSelected
                                ? 'bg-[#0F766E] text-white'
                                : 'bg-[#CCFBF1]/70 text-[#115E59]'
                            }`}
                          >
                            {TRACK_ICONS[sec.id]}
                          </div>
                          {isSelected && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              Selected
                            </span>
                          )}
                        </div>
                        <h3 className="mt-4 text-lg font-bold text-[#134E4A]">{sec.title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                          {sec.description}
                        </p>
                      </div>

                      <p className="mt-5 border-t border-teal-900/10 pt-3 text-xs font-semibold text-[#134E4A] tabular-nums">
                        {sec.totalQuestions} Questions · Pass {sec.passScore}+
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Step 2: Compulsory Section */}
            {compulsoryConfig && (
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[#134E4A]">
                    Stage 2: Compulsory Section (Starts After Stage 1)
                  </h2>
                  <span className="text-xs font-semibold text-slate-600 tabular-nums">
                    Answer all {compulsoryConfig.totalQuestions} MCQs · Pass target {compulsoryConfig.passScore}+
                  </span>
                </div>

                <div className="flex flex-col justify-between gap-4 rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:p-5">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#115E59] text-white">
                      <BookOpen className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-[#134E4A]">
                        {compulsoryConfig.title}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">{compulsoryConfig.description}</p>
                    </div>
                  </div>
                  <div className="text-sm font-semibold text-[#0F766E] tabular-nums sm:shrink-0 sm:text-right">
                    Mandatory · {compulsoryConfig.totalQuestions} Questions (Pass{' '}
                    {compulsoryConfig.passScore}+)
                  </div>
                </div>
              </section>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
              >
                {error}
              </div>
            )}

            {/* Start CTA Bar */}
            <div className="flex flex-col items-stretch justify-between gap-4 rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:p-6">
              <div className="flex min-w-0 items-start gap-3 text-sm text-slate-600 sm:items-center">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E] sm:mt-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold text-[#134E4A] tabular-nums">
                    Total Time Allowed: {settings.durationMinutes} Minutes · {totalQuestions} Questions Total
                  </p>
                  <p className="text-xs text-slate-500">
                    Complete Stage 1 first, then Stage 2 (IT &amp; Science) begins immediately under
                    the same timer.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={!selected || starting}
                onClick={handleStart}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:w-auto sm:shrink-0"
              >
                <span>{starting ? 'Preparing Questions...' : 'Start Exam Now'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'guidelines' && (
          <div className="space-y-6 rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs sm:p-8">
            <h1 className="fluid-section-title font-bold text-[#134E4A]">Candidate Instructions</h1>
            <div className="grid grid-cols-1 gap-6 border-t border-teal-900/10 pt-5 text-sm leading-relaxed text-slate-600 md:grid-cols-3">
              <div>
                <p className="font-semibold text-[#134E4A]">1. Choose 1 Optional Track</p>
                <p className="mt-1">
                  Pick Arduino Kit, AI Scientist, or Video Maker. Attempt all{' '}
                  {settings.optionalTotalQuestions} randomized questions and score{' '}
                  {settings.optionalPassScore}+ correct to clear Stage 1.
                </p>
              </div>
              <div>
                <p className="font-semibold text-[#134E4A]">2. Complete IT &amp; Science</p>
                <p className="mt-1">
                  Once Stage 1 finishes, IT &amp; Science Department starts immediately under your{' '}
                  {settings.durationMinutes}-minute timer. Score {settings.compulsoryPassScore}+
                  out of {settings.compulsoryTotalQuestions} to clear Stage 2.
                </p>
              </div>
              <div>
                <p className="font-semibold text-[#134E4A]">3. Open Your Mystery Result Box</p>
                <p className="mt-1">
                  Submit your test to unlock your Mystery Result Box with a live count-up score
                  reveal, {totalQuestions}-question exam summary, and section-by-section results.
                </p>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
