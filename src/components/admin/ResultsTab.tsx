import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  ListChecks,
  MinusCircle,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { buildFullBankReport } from '../../lib/examRules';
import type { SectionConfig, SubmissionRecord } from '../../lib/types';

interface ResultsTabProps {
  submissions: SubmissionRecord[];
  sectionConfigs: SectionConfig[];
  activeCodeCount: number;
  onDeleteSubmission: (id: string) => Promise<void>;
}

type OutcomeFilter = 'all' | 'pass' | 'fail';
type ModalTab = 'summary' | 'answers';
type AnswerFilter = 'all' | 'correct' | 'incorrect' | 'unanswered';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export const ResultsTab: React.FC<ResultsTabProps> = ({
  submissions,
  sectionConfigs,
  activeCodeCount,
  onDeleteSubmission,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [selectedSubmission, setSelectedSubmission] = useState<SubmissionRecord | null>(null);
  const [modalTab, setModalTab] = useState<ModalTab>('summary');
  const [answerFilter, setAnswerFilter] = useState<AnswerFilter>('all');

  useEffect(() => {
    if (!selectedSubmission) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedSubmission(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedSubmission]);

  const sectionTitleMap = useMemo(
    () => new Map(sectionConfigs.map((s) => [s.id, s.shortTitle])),
    [sectionConfigs],
  );

  const totalBankQuestions = useMemo(
    () => sectionConfigs.reduce((sum, cfg) => sum + cfg.totalQuestions, 0),
    [sectionConfigs],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return submissions.filter((s) => {
      if (outcomeFilter === 'pass' && !s.passed) return false;
      if (outcomeFilter === 'fail' && s.passed) return false;
      if (!q) return true;
      return (
        s.admissionNumber.toLowerCase().includes(q) ||
        s.studentName.toLowerCase().includes(q) ||
        s.optionalBreakdown.sectionTitle.toLowerCase().includes(q)
      );
    });
  }, [submissions, searchQuery, outcomeFilter]);

  const metrics = useMemo(() => {
    if (submissions.length === 0) {
      return {
        avgPct: 0,
        passCount: 0,
        failCount: 0,
        passRate: 0,
        highScore: 0,
        highBankMax: totalBankQuestions || 180,
      };
    }
    const avgPct =
      Math.round(
        (submissions.reduce((acc, s) => acc + s.totalPercentage, 0) / submissions.length) * 10,
      ) / 10;
    const passCount = submissions.filter((s) => s.passed).length;
    const failCount = submissions.length - passCount;
    const passRate = Math.round((passCount / submissions.length) * 100);
    const top = submissions.reduce((best, s) =>
      s.totalCorrect > best.totalCorrect ? s : best,
    );
    return {
      avgPct,
      passCount,
      failCount,
      passRate,
      highScore: top.totalCorrect,
      highBankMax: totalBankQuestions || 180,
    };
  }, [submissions, totalBankQuestions]);

  const selectedReport = useMemo(
    () => (selectedSubmission ? buildFullBankReport(selectedSubmission, sectionConfigs) : null),
    [selectedSubmission, sectionConfigs],
  );

  const selectedReviewItems = useMemo(
    () => selectedSubmission?.reviewItems ?? [],
    [selectedSubmission],
  );

  const reviewCounts = useMemo(() => {
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;
    for (const item of selectedReviewItems) {
      if (item.status === 'correct') correct += 1;
      else if (item.status === 'incorrect') incorrect += 1;
      else unanswered += 1;
    }
    return { correct, incorrect, unanswered, total: selectedReviewItems.length };
  }, [selectedReviewItems]);

  const filteredReviewItems = useMemo(() => {
    if (answerFilter === 'all') return selectedReviewItems;
    return selectedReviewItems.filter((item) => item.status === answerFilter);
  }, [selectedReviewItems, answerFilter]);

  const handleExportCsv = () => {
    const headers = [
      'Admission Number',
      'Student Name',
      'Selected Track',
      'Total Result (180 Questions)',
      'Exam Score (100 Questions)',
      'Answered Correctly',
      'Could Not Answer (Exam)',
      'Could Not Answer (180 Bank)',
      'Arduino Kit',
      'AI Scientist',
      'Video Maker',
      'IT & Science Department',
      'Result',
      'Submitted At',
    ];
    const rows = filtered.map((s) => {
      const report = buildFullBankReport(s, sectionConfigs);
      const secById = new Map(report.sections.map((sec) => [sec.sectionId, sec]));
      const fmtSec = (id: 'arduino_kit' | 'ai_scientist' | 'video_maker' | 'it_science') => {
        const sec = secById.get(id);
        if (!sec) return '0 / 0';
        return sec.selected
          ? `${sec.correct}/${sec.totalQuestions} (Missed ${sec.couldNotAnswer})`
          : `Not Selected (0/${sec.totalQuestions})`;
      };
      return [
        s.admissionNumber,
        `"${s.studentName.replace(/"/g, '""')}"`,
        `"${s.optionalBreakdown.sectionTitle}"`,
        `${report.answeredCorrectly} / ${report.totalBankQuestions}`,
        `${report.answeredCorrectly} / ${report.examQuestionsCount}`,
        report.answeredCorrectly,
        report.examCouldNotAnswer,
        report.bankCouldNotAnswer,
        `"${fmtSec('arduino_kit')}"`,
        `"${fmtSec('ai_scientist')}"`,
        `"${fmtSec('video_maker')}"`,
        `"${fmtSec('it_science')}"`,
        s.passed ? 'Pass' : 'Fail',
        s.submittedAt,
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `exam-results-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Submitted / Issued Codes</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#134E4A] tabular-nums">
            {submissions.length}
            <span className="text-sm font-medium text-slate-500"> / {activeCodeCount}</span>
          </p>
        </div>

        <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Pass / Fail Breakdown</p>
          <p className="mt-1.5 font-mono text-lg font-bold tabular-nums">
            <span className="whitespace-nowrap text-emerald-700">{metrics.passCount} Pass</span>
            <span className="mx-1.5 text-slate-400">·</span>
            <span className="whitespace-nowrap text-red-700">{metrics.failCount} Fail</span>
          </p>
        </div>

        <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">
            Average Accuracy ({metrics.passRate}% Pass Rate)
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F766E] tabular-nums">
            {metrics.avgPct}%
          </p>
        </div>

        <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Highest Total (180 Questions)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {metrics.highScore} / {metrics.highBankMax}
          </p>
        </div>
      </div>

      {/* Results Table / Mobile Cards */}
      <section className="rounded-xl border border-teal-900/10 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-900/10 px-4 py-4 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-[#134E4A]">
              Candidate Score &amp; 180-Question Ledger
            </h2>

            <div className="flex items-center gap-1 rounded-lg bg-[#F8FAFC] p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pass', label: 'Pass' },
                  { id: 'fail', label: 'Fail' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOutcomeFilter(f.id)}
                  className={`min-h-8 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    outcomeFilter === f.id
                      ? 'bg-[#0F766E] text-white'
                      : 'text-[#134E4A] hover:bg-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:gap-3">
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search submissions"
                placeholder="Search admission or track..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="min-h-9 w-full rounded-lg border border-teal-900/20 bg-white py-1.5 pr-3 pl-9 text-sm text-[#134E4A] placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>

            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={handleExportCsv}
              className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-teal-900/20 bg-white px-3.5 py-1.5 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40 disabled:opacity-50 sm:w-auto"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <FileSpreadsheet className="h-8 w-8 text-[#0F766E]/40" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-[#134E4A]">No submissions recorded yet</p>
            <p className="mt-1 text-xs text-slate-500">
              180-question totals, Answered/Could-Not-Answer counts, and all 4 section breakdowns
              appear here after submission.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<768px) */}
            <div className="divide-y divide-teal-900/10 md:hidden">
              {filtered.map((s) => {
                const rowReport = buildFullBankReport(s, sectionConfigs);
                return (
                  <article key={s.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-all font-mono text-sm font-bold text-[#134E4A]">
                          {s.admissionNumber}
                        </p>
                        <p className="break-words text-sm text-slate-700">{s.studentName}</p>
                        <p className="text-xs text-slate-500">
                          {sectionTitleMap.get(s.optionalSectionId) || s.optionalBreakdown.sectionTitle}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-bold">
                        {s.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Pass</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-700">
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Fail</span>
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] p-2.5 text-center text-xs tabular-nums">
                      <div>
                        <p className="text-slate-500">Right</p>
                        <p className="font-mono font-bold text-emerald-700">
                          {rowReport.answeredCorrectly}/{rowReport.examQuestionsCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Missed</p>
                        <p className="font-mono font-bold text-red-700">
                          {rowReport.examCouldNotAnswer}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Total (180)</p>
                        <p className="font-mono font-bold text-[#0F766E]">
                          {rowReport.answeredCorrectly}/{rowReport.totalBankQuestions}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSubmission(s);
                          setModalTab('summary');
                          setAnswerFilter('all');
                        }}
                        aria-label={`Inspect submission for ${s.admissionNumber}`}
                        className="inline-flex min-h-9 items-center gap-1 rounded-md border border-teal-900/15 bg-white px-3 py-1 text-xs font-medium text-[#134E4A] hover:bg-[#CCFBF1]/40"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Details</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSubmission(s.id)}
                        aria-label={`Delete submission for ${s.admissionNumber}`}
                        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-teal-900/15 bg-white p-1.5 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Horizontally Scrollable Table (>=768px) */}
            <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-teal-900/10 bg-[#F8FAFC] text-xs font-semibold text-[#134E4A]/80">
                  <th className="px-6 py-3">Admission No.</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Optional Track</th>
                  <th className="px-4 py-3 text-right">Answered Right</th>
                  <th className="px-4 py-3 text-right">Could Not Answer</th>
                  <th className="px-4 py-3 text-right">Total (180 Qs)</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-teal-900/10">
                {filtered.map((s) => {
                  const rowReport = buildFullBankReport(s, sectionConfigs);
                  return (
                    <tr key={s.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-6 py-3 font-mono font-semibold text-[#134E4A] whitespace-nowrap">
                        {s.admissionNumber}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{s.studentName}</td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {sectionTitleMap.get(s.optionalSectionId) || s.optionalBreakdown.sectionTitle}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {rowReport.answeredCorrectly} / {rowReport.examQuestionsCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-red-700 tabular-nums whitespace-nowrap">
                        {rowReport.examCouldNotAnswer}{' '}
                        <span className="text-xs text-slate-500">
                          ({rowReport.bankCouldNotAnswer} of {rowReport.totalBankQuestions})
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#0F766E] tabular-nums whitespace-nowrap">
                        {rowReport.answeredCorrectly} / {rowReport.totalBankQuestions}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold whitespace-nowrap">
                        {s.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Pass</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-700">
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Fail</span>
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSubmission(s);
                              setModalTab('summary');
                              setAnswerFilter('all');
                            }}
                            aria-label={`Inspect submission for ${s.admissionNumber}`}
                            className="inline-flex items-center gap-1 rounded-md border border-teal-900/15 bg-white px-2.5 py-1 text-xs font-medium text-[#134E4A] hover:bg-[#CCFBF1]/40"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Details</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSubmission(s.id)}
                            aria-label={`Delete submission for ${s.admissionNumber}`}
                            className="rounded-md border border-teal-900/15 bg-white p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>

      {/* Submission Breakdown Modal: 180-Question Total + All 4 Sections + All Candidate Answers */}
      {selectedSubmission && selectedReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="submission-detail-title"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-teal-900/15 bg-white p-4 shadow-xl sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 id="submission-detail-title" className="break-words text-base font-bold text-[#134E4A] sm:text-lg">
                  Complete Result Report · {selectedSubmission.admissionNumber}
                </h3>
                <p className="mt-0.5 break-words text-xs text-slate-600 sm:text-sm">
                  {selectedSubmission.studentName} · Track:{' '}
                  {selectedSubmission.optionalBreakdown.sectionTitle} · Submitted{' '}
                  {new Date(selectedSubmission.submittedAt).toLocaleString()}
                </p>
              </div>
              <span
                className={`rounded-lg px-3 py-1 text-xs font-bold ${
                  selectedSubmission.passed
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                    : 'bg-red-50 text-red-700 ring-1 ring-red-200'
                }`}
              >
                {selectedSubmission.passed ? 'FINAL: PASS' : 'FINAL: FAIL'}
              </span>
            </div>

            {/* First: 180-Question Total + Right / Wrong Summary */}
            <div className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-teal-900/10 bg-[#F8FAFC] p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs font-semibold text-slate-500">
                  Total Result ({selectedReport.totalBankQuestions} Questions)
                </p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#0F766E] tabular-nums">
                  {selectedReport.answeredCorrectly} / {selectedReport.totalBankQuestions}
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  Exam Paper: {selectedReport.answeredCorrectly} / {selectedReport.examQuestionsCount}{' '}
                  ({selectedSubmission.totalPercentage}%)
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-emerald-800">Right Answers (Correct)</p>
                <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                  {selectedReport.answeredCorrectly}
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  Attempted: {selectedReport.examAttempted} / {selectedReport.examQuestionsCount}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-red-800">Wrong Answers</p>
                <p className="mt-1 font-mono text-2xl font-bold text-red-700 tabular-nums">
                  {selectedReport.examWrong}
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  {selectedReport.examUnanswered} skipped
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-500">Could Not Answer</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#134E4A] tabular-nums">
                  {selectedReport.examCouldNotAnswer}
                  <span className="text-sm font-medium text-slate-500"> (exam)</span>
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  {selectedReport.bankCouldNotAnswer} of {selectedReport.totalBankQuestions} total
                </p>
              </div>
            </div>

            {/* Modal Inner Switcher: Summary & 4 Sections OR All Questions & Answers */}
            <div
              role="tablist"
              aria-label="Candidate report views"
              className="mt-5 grid grid-cols-1 gap-1.5 rounded-lg bg-[#F8FAFC] p-1 sm:flex sm:flex-wrap sm:items-center"
            >
              <button
                type="button"
                role="tab"
                aria-selected={modalTab === 'summary'}
                onClick={() => setModalTab('summary')}
                className={`inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors sm:w-auto sm:justify-start ${
                  modalTab === 'summary'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-[#134E4A] hover:bg-white'
                }`}
              >
                <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>All 4 Sections Summary</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modalTab === 'answers'}
                onClick={() => setModalTab('answers')}
                className={`inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors sm:w-auto sm:justify-start ${
                  modalTab === 'answers'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-[#134E4A] hover:bg-white'
                }`}
              >
                <ListChecks className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>All Questions &amp; Candidate Answers ({reviewCounts.total})</span>
              </button>
            </div>

            {modalTab === 'summary' && (
              <>
                <h4 className="mt-5 text-xs font-bold uppercase tracking-wide text-[#134E4A]">
                  All 4 Sections Breakdown
                </h4>
                <div className="mt-2 divide-y divide-teal-900/10 rounded-xl border border-teal-900/10">
                  {selectedReport.sections.map((sec) => (
                    <div
                      key={sec.sectionId}
                      className={`px-4 py-3 text-sm ${!sec.selected ? 'bg-[#F8FAFC]/70' : ''}`}
                    >
                      <div className="flex items-center justify-between font-bold text-[#134E4A]">
                        <span>
                          {sec.sectionTitle}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            (
                            {sec.kind === 'compulsory'
                              ? 'Compulsory'
                              : sec.selected
                                ? 'Selected'
                                : 'Optional · Not Selected'}
                            )
                          </span>
                        </span>
                        <span className="font-mono tabular-nums">
                          {sec.correct} / {sec.totalQuestions}
                        </span>
                      </div>
                      {sec.selected ? (
                        <p className="mt-1 text-xs text-slate-600 tabular-nums">
                          Right:{' '}
                          <span className="font-semibold text-emerald-700">{sec.correct}</span> ·
                          Wrong: <span className="font-semibold text-red-700">{sec.wrong}</span> ·
                          Skipped: {sec.unanswered} · Could Not Answer: {sec.couldNotAnswer} ·
                          Target: {sec.passScore}+ ({sec.passed ? 'Pass' : 'Fail'})
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          Right: 0 · Could Not Answer / Not Attempted: {sec.couldNotAnswer} of{' '}
                          {sec.totalQuestions}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {modalTab === 'answers' && (
              <div className="mt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#134E4A]">
                    Candidate Answers vs Admin Correct Answer Key
                  </h4>
                  <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-[#F8FAFC] p-1 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                    {(
                      [
                        { id: 'all', label: `All (${reviewCounts.total})` },
                        { id: 'correct', label: `Right (${reviewCounts.correct})` },
                        { id: 'incorrect', label: `Wrong (${reviewCounts.incorrect})` },
                        { id: 'unanswered', label: `Unanswered (${reviewCounts.unanswered})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAnswerFilter(f.id)}
                        className={`min-h-8 rounded-md px-2.5 py-1 text-center text-xs font-semibold transition-colors tabular-nums ${
                          answerFilter === f.id
                            ? 'bg-[#0F766E] text-white'
                            : 'text-[#134E4A] hover:bg-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredReviewItems.length === 0 ? (
                  <div className="rounded-xl border border-teal-900/10 bg-[#F8FAFC] p-6 text-center text-sm text-slate-600">
                    {selectedReviewItems.length === 0
                      ? 'Per-question details are not available for this archived submission.'
                      : 'No questions match the selected filter.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredReviewItems.map((item, idx) => (
                      <article
                        key={item.questionId}
                        className="rounded-xl border border-teal-900/10 bg-white p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                            Q#{idx + 1} ·{' '}
                            {item.sectionId === 'it_science'
                              ? 'IT & Science Department'
                              : selectedSubmission.optionalBreakdown.sectionTitle}
                          </span>

                          {item.status === 'correct' && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Right</span>
                            </span>
                          )}
                          {item.status === 'incorrect' && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700">
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Wrong</span>
                            </span>
                          )}
                          {item.status === 'unanswered' && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700">
                              <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Unanswered</span>
                            </span>
                          )}
                        </div>

                        <p className="mt-1.5 break-words text-sm font-semibold text-[#134E4A]">{item.prompt}</p>

                        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                          <span className="break-words text-slate-600">
                            Candidate Pick:{' '}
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
                                ? `${OPTION_LETTERS[item.selectedIndex]}. ${item.options[item.selectedIndex]}`
                                : 'Not Answered'}
                            </strong>
                          </span>
                          {item.correctIndex !== null && (
                            <span className="break-words text-slate-600">
                              Admin Correct:{' '}
                              <strong className="text-emerald-700">
                                {OPTION_LETTERS[item.correctIndex]}. {item.options[item.correctIndex]}
                              </strong>
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {item.options.map((optText, optIdx) => {
                            const isCorrectOpt =
                              item.correctIndex !== null && optIdx === item.correctIndex;
                            const isSelectedOpt = optIdx === item.selectedIndex;
                            let optClass = 'border-teal-900/10 bg-[#F8FAFC] text-slate-700';
                            if (isCorrectOpt) {
                              optClass =
                                'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900';
                            } else if (isSelectedOpt && !isCorrectOpt) {
                              optClass = 'border-red-300 bg-red-50 font-semibold text-red-900';
                            }
                            return (
                              <div
                                key={optIdx}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${optClass}`}
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="shrink-0 font-mono font-bold">
                                    {OPTION_LETTERS[optIdx]}.
                                  </span>
                                  <span className="min-w-0 break-words">{optText}</span>
                                </span>
                                {isCorrectOpt && (
                                  <span className="shrink-0 font-bold text-emerald-700">
                                    {isSelectedOpt ? 'Pick · Correct' : 'Admin Key'}
                                  </span>
                                )}
                                {isSelectedOpt && !isCorrectOpt && (
                                  <span className="shrink-0 font-bold text-red-700">
                                    Wrong Pick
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

            <div className="mt-6 flex justify-end border-t border-teal-900/10 pt-4">
              <button
                type="button"
                onClick={() => setSelectedSubmission(null)}
                className="min-h-10 w-full rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#115E59] sm:w-auto"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
