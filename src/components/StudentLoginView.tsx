import React, { useState } from 'react';
import { ArrowRight, BookOpen, Cpu, Film, FlaskConical, KeyRound, ShieldCheck } from 'lucide-react';
import type { ExamSettings, SectionConfig } from '../lib/types';

interface StudentLoginViewProps {
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  countsBySection: Record<string, number>;
  onLogin: (admissionNumber: string, accessCode: string) => Promise<void>;
}

const SECTION_ICONS: Record<string, React.ReactNode> = {
  arduino_kit: <Cpu className="h-5 w-5 text-[#0F766E]" aria-hidden="true" />,
  ai_scientist: <FlaskConical className="h-5 w-5 text-[#0F766E]" aria-hidden="true" />,
  video_maker: <Film className="h-5 w-5 text-[#0F766E]" aria-hidden="true" />,
  it_science: <BookOpen className="h-5 w-5 text-[#0F766E]" aria-hidden="true" />,
};

export const StudentLoginView: React.FC<StudentLoginViewProps> = ({
  settings,
  sectionConfigs,
  countsBySection,
  onLogin,
}) => {
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const optionalSections = sectionConfigs.filter((s) => s.kind === 'optional');
  const compulsorySection = sectionConfigs.find((s) => s.kind === 'compulsory');
  const totalQuestions = settings.optionalTotalQuestions + settings.compulsoryTotalQuestions;
  const totalPassTarget = settings.optionalPassScore + settings.compulsoryPassScore;
  const totalBankQuestions = sectionConfigs.reduce(
    (sum, sec) => sum + (countsBySection[sec.id] ?? sec.totalQuestions),
    0,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!admissionNumber.trim() || !accessCode.trim()) {
      setError('Enter both your Admission Number and 4-digit Access Code.');
      return;
    }
    setSubmitting(true);
    try {
      await onLogin(admissionNumber, accessCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-screen-2xl px-3.5 py-6 sm:px-6 sm:py-10 lg:px-8 lg:py-14">
      {/* Hero Split */}
      <section
        id="exam-overview"
        className="grid grid-cols-1 items-stretch gap-6 sm:gap-8 lg:grid-cols-12 lg:gap-10"
      >
        {/* Left Column: Institution Briefing + Hero Visual */}
        <div className="flex min-w-0 flex-col justify-between gap-6 sm:gap-8 lg:col-span-7">
          <div className="space-y-3 sm:space-y-4">
            <p className="text-xs sm:text-sm font-semibold text-[#0F766E]">
              {settings.institutionName} · Admission-Verified MCQ Exam
            </p>
            <h1 className="fluid-hero-title font-bold tracking-tight text-[#134E4A]">
              {settings.portalTitle}
            </h1>
            <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600">
              Select 1 optional specialization track (40 questions, pass 30+), then advance
              directly into the compulsory IT &amp; Science Department paper (60 questions, pass 40+)
              within 1 hour total.
            </p>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-teal-900/10 bg-white shadow-sm">
            {!imgFailed ? (
              <img
                src="/src/assets/images/exam_portal_hero_1798214323728.jpg"
                alt="STEM laboratory workbench with Arduino microcontroller, neural network schematic, and cinema lens"
                referrerPolicy="no-referrer"
                decoding="async"
                onError={() => setImgFailed(true)}
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center bg-[#CCFBF1]/40 p-6 sm:p-8 text-center">
                <Cpu className="mb-3 h-10 w-10 text-[#0F766E]" aria-hidden="true" />
                <p className="text-base font-semibold text-[#134E4A]">
                  STEM &amp; IT Assessment Workbench
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Arduino Kit · AI Scientist · Video Maker · IT &amp; Science Department
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Student Login Card */}
        <div className="flex min-w-0 flex-col justify-center lg:col-span-5">
          <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-sm sm:p-7 lg:p-9">
            <div className="mb-6 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F766E]">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>Candidate Sign-In</span>
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-[#134E4A]">
                Start Your Examination
              </h2>
              <p className="text-sm text-slate-600">
                Enter your Admission Number and the 4-digit code issued by your administrator.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              <div>
                <label
                  htmlFor="student-admission-input"
                  className="block text-sm font-semibold text-[#134E4A]"
                >
                  Admission Number
                </label>
                <input
                  id="student-admission-input"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. ADM-2026-001"
                  value={admissionNumber}
                  onChange={(e) => setAdmissionNumber(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-teal-900/20 bg-white px-3.5 py-2.5 font-mono text-sm uppercase text-[#134E4A] placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="student-code-input"
                  className="block text-sm font-semibold text-[#134E4A]"
                >
                  4-Digit Access Code
                </label>
                <input
                  id="student-code-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  autoComplete="off"
                  placeholder="e.g. 4829"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value.replace(/\D+/g, '').slice(0, 4))}
                  className="mt-1.5 w-full rounded-lg border border-teal-900/20 bg-white px-3.5 py-2.5 font-mono text-base tracking-[0.25em] text-[#134E4A] tabular-nums placeholder:tracking-normal placeholder:font-sans placeholder:text-sm placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-3 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
              >
                <span>{submitting ? 'Verifying Credentials...' : 'Enter Student Portal'}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            </form>

            <div className="mt-6 border-t border-teal-900/10 pt-5 text-xs leading-relaxed text-slate-600 sm:mt-7">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
                <p>
                  Already completed your exam? Sign in with your Admission Number and 4-digit Access
                  Code to reopen your Mystery Result Box and section breakdown.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Full-width 4-column Summary Strip */}
      <section id="tracks-section" className="mt-10 border-t border-teal-900/10 pt-8 sm:mt-14 sm:pt-10">
        <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="fluid-section-title font-bold text-[#134E4A]">Examination Paper Structure</h2>
            <p className="mt-1 text-sm text-slate-600">
              Stage 1: Choose 1 optional track · Stage 2: Mandatory IT &amp; Science Department · 60
              Minutes Total
            </p>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-[#0F766E] tabular-nums">
            {totalQuestions} Exam Questions ({totalBankQuestions} Question Bank) · Pass Target: {totalPassTarget}+ Correct
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {optionalSections.map((sec) => (
            <div
              key={sec.id}
              className="flex flex-col justify-between rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                  <span>Stage 1 · Choose 1 of 3</span>
                  <span className="tabular-nums">
                    {countsBySection[sec.id] ?? sec.totalQuestions} in bank
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2.5">
                  {SECTION_ICONS[sec.id]}
                  <h3 className="text-base font-bold text-[#134E4A]">{sec.title}</h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{sec.description}</p>
              </div>
              <div className="mt-5 border-t border-teal-900/10 pt-3 text-xs font-semibold text-[#134E4A] tabular-nums">
                {sec.totalQuestions} Questions · Pass {sec.passScore}+
              </div>
            </div>
          ))}

          {compulsorySection && (
            <div className="flex flex-col justify-between rounded-xl border border-[#0F766E]/30 bg-[#CCFBF1]/40 p-5 shadow-xs">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F766E]">
                  <span>Stage 2 · Compulsory</span>
                  <span className="tabular-nums">
                    {countsBySection[compulsorySection.id] ?? compulsorySection.totalQuestions} in bank
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2.5">
                  {SECTION_ICONS[compulsorySection.id]}
                  <h3 className="text-base font-bold text-[#134E4A]">
                    {compulsorySection.title}
                  </h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                  {compulsorySection.description}
                </p>
              </div>
              <div className="mt-5 border-t border-[#0F766E]/20 pt-3 text-xs font-semibold text-[#115E59] tabular-nums">
                {compulsorySection.totalQuestions} Questions · Pass {compulsorySection.passScore}+
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Candidate Guidelines */}
      <section
        id="candidate-rules"
        className="mt-10 rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs sm:mt-12 sm:p-8"
      >
        <h2 className="fluid-section-title font-bold text-[#134E4A]">Candidate Instructions</h2>
        <div className="mt-4 grid grid-cols-1 gap-6 text-sm leading-relaxed text-slate-600 md:grid-cols-3">
          <div>
            <p className="font-semibold text-[#134E4A]">1. Choose 1 Optional Track</p>
            <p className="mt-1">
              Pick Arduino Kit, AI Scientist, or Video Maker. You must attempt all 40 questions and
              score 30+ correct to clear Stage 1.
            </p>
          </div>
          <div>
            <p className="font-semibold text-[#134E4A]">2. Complete IT &amp; Science</p>
            <p className="mt-1">
              Once Stage 1 finishes, IT &amp; Science Department starts immediately under your 1-hour
              timer. Score 40+ out of 60 to clear Stage 2.
            </p>
          </div>
          <div>
            <p className="font-semibold text-[#134E4A]">3. Open Your Mystery Result Box</p>
            <p className="mt-1">
              Submit your test to unlock your Mystery Result Box with a live count-up score reveal,
              {totalBankQuestions}-question bank overview, and section-by-section results.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
};
