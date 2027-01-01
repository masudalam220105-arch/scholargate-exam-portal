import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { formatAccessCodeDisplay } from '../../lib/examRules';
import type { AccessCodeRecord, SectionConfig } from '../../lib/types';

interface AccessCodesTabProps {
  accessCodes: AccessCodeRecord[];
  sectionConfigs: SectionConfig[];
  onCreateSingle: (admissionNumber: string, studentName: string) => Promise<void>;
  onCreateBulk: (entries: Array<{ admissionNumber: string; studentName: string }>) => Promise<{
    createdCount: number;
    skipped: string[];
  }>;
  onAction: (id: string, action: 'revoke' | 'reset' | 'regenerate_code') => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const STATUS_LABELS: Record<AccessCodeRecord['status'], string> = {
  unused: 'Unused',
  in_progress: 'In Progress',
  submitted: 'Submitted',
  revoked: 'Revoked',
};

const STATUS_TEXT_CLASS: Record<AccessCodeRecord['status'], string> = {
  unused: 'text-slate-700',
  in_progress: 'text-amber-700 font-semibold',
  submitted: 'text-emerald-700 font-semibold',
  revoked: 'text-red-700',
};

export const AccessCodesTab: React.FC<AccessCodesTabProps> = ({
  accessCodes,
  sectionConfigs,
  onCreateSingle,
  onCreateBulk,
  onAction,
  onDelete,
}) => {
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccessCodeRecord['status']>('all');

  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkFeedback, setBulkFeedback] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    if (!showBulkModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bulkBusy) setShowBulkModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showBulkModal, bulkBusy]);

  const sectionMap = useMemo(
    () => new Map(sectionConfigs.map((s) => [s.id, s.shortTitle])),
    [sectionConfigs],
  );

  const filteredCodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accessCodes.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.admissionNumber.toLowerCase().includes(q) ||
        item.studentName.toLowerCase().includes(q) ||
        item.accessCode.toLowerCase().includes(q)
      );
    });
  }, [accessCodes, searchQuery, statusFilter]);

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!admissionNumber.trim()) {
      setFormError('Enter an Admission Number.');
      return;
    }
    setCreating(true);
    try {
      await onCreateSingle(admissionNumber.trim(), studentName.trim());
      setAdmissionNumber('');
      setStudentName('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to generate code.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (record: AccessCodeRecord) => {
    const formatted = formatAccessCodeDisplay(record.accessCode);
    const text = `Admission No: ${record.admissionNumber} | Access Code: ${formatted}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(record.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === record.id ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkFeedback(null);
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setBulkFeedback('Enter one admission number per line (optional: AdmissionNo, Student Name).');
      return;
    }
    const entries = lines.map((line) => {
      const [adm, ...rest] = line.split(/[,\t]+/);
      return {
        admissionNumber: (adm || '').trim(),
        studentName: rest.join(' ').trim(),
      };
    });

    setBulkBusy(true);
    try {
      const res = await onCreateBulk(entries);
      setBulkFeedback(
        `Generated ${res.createdCount} code(s).${
          res.skipped.length > 0 ? ` Skipped existing: ${res.skipped.join(', ')}` : ''
        }`,
      );
      if (res.createdCount > 0) setBulkText('');
    } catch (err) {
      setBulkFeedback(err instanceof Error ? err.message : 'Bulk generation failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Generate Code Form */}
      <section className="rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#134E4A]">Generate Student Access Code</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Create a unique 4-digit numeric access code tied to a student’s admission number.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setBulkFeedback(null);
              setShowBulkModal(true);
            }}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-teal-900/20 bg-white px-3.5 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40 sm:w-auto sm:shrink-0"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Bulk Generate</span>
          </button>
        </div>

        <form onSubmit={handleSingleSubmit} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label htmlFor="new-adm-number" className="block text-xs font-semibold text-[#134E4A]">
              Admission Number
            </label>
            <input
              id="new-adm-number"
              type="text"
              placeholder="e.g. ADM-2026-001"
              value={admissionNumber}
              onChange={(e) => setAdmissionNumber(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 font-mono text-sm uppercase text-[#134E4A] placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>

          <div className="sm:col-span-5">
            <label
              htmlFor="new-student-name"
              className="block text-xs font-semibold text-[#134E4A]"
            >
              Student Name (Optional)
            </label>
            <input
              id="new-student-name"
              type="text"
              placeholder="e.g. Rahim Uddin"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>

          <div className="flex items-end sm:col-span-3">
            <button
              type="submit"
              disabled={creating}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{creating ? 'Generating...' : 'Generate Code'}</span>
            </button>
          </div>
        </form>

        {formError && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-600">
            {formError}
          </p>
        )}
      </section>

      {/* Filter + Table / Mobile Cards */}
      <section className="rounded-xl border border-teal-900/10 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-900/10 px-4 py-4 sm:gap-4 sm:px-6">
          <div className="flex w-full flex-wrap items-center gap-1 rounded-lg bg-[#F8FAFC] p-1 sm:w-auto">
            {(['all', 'unused', 'in_progress', 'submitted', 'revoked'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-8 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${
                  statusFilter === st
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-[#134E4A] hover:bg-white'
                }`}
              >
                {st === 'all' ? 'All' : STATUS_LABELS[st]}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search admission codes"
              placeholder="Search admission or code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-h-9 w-full rounded-lg border border-teal-900/20 bg-white py-1.5 pr-3 pl-9 text-sm text-[#134E4A] placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>
        </div>

        {filteredCodes.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <KeyRound className="h-8 w-8 text-[#0F766E]/40" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-[#134E4A]">No access codes found</p>
            <p className="mt-1 text-xs text-slate-500">
              Generate an access code above using a student’s admission number to get started.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (<768px) */}
            <div className="divide-y divide-teal-900/10 md:hidden">
              {filteredCodes.map((record) => (
                <article key={record.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all font-mono text-sm font-bold text-[#134E4A]">
                        {record.admissionNumber}
                      </p>
                      <p className="break-words text-sm text-slate-700">{record.studentName}</p>
                    </div>
                    <span
                      className={`shrink-0 text-xs ${
                        record.status === 'submitted' && record.resultStatus
                          ? record.resultStatus === 'PASS'
                            ? 'font-semibold text-emerald-700'
                            : 'font-semibold text-red-700'
                          : STATUS_TEXT_CLASS[record.status]
                      }`}
                    >
                      {record.status === 'submitted' && record.resultStatus
                        ? `${record.resultStatus}${record.scoreSummary ? ` (${record.scoreSummary})` : ''}`
                        : STATUS_LABELS[record.status]}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">
                    <span>
                      Code:{' '}
                      <strong className="font-mono tracking-wider text-[#0F766E] tabular-nums">
                        {formatAccessCodeDisplay(record.accessCode)}
                      </strong>
                    </span>
                    <span className="text-slate-600">
                      Track:{' '}
                      <strong className="text-[#134E4A]">
                        {record.chosenOptionalSection
                          ? sectionMap.get(record.chosenOptionalSection) || record.chosenOptionalSection
                          : 'Pending'}
                      </strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(record)}
                      aria-label={`Copy credentials for ${record.admissionNumber}`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-teal-900/15 bg-white px-2.5 py-1 text-xs font-medium text-[#134E4A] hover:bg-[#CCFBF1]/40"
                    >
                      {copiedId === record.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onAction(record.id, 'regenerate_code')}
                      title="Generate new access code"
                      aria-label={`Regenerate code for ${record.admissionNumber}`}
                      className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-teal-900/15 bg-white p-1.5 text-slate-600 hover:bg-[#CCFBF1]/40"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onAction(record.id, 'reset')}
                      title="Reset exam attempt"
                      aria-label={`Reset exam attempt for ${record.admissionNumber}`}
                      className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-teal-900/15 bg-white p-1.5 text-slate-600 hover:bg-[#CCFBF1]/40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    {record.status !== 'revoked' && (
                      <button
                        type="button"
                        onClick={() => onAction(record.id, 'revoke')}
                        title="Revoke access code"
                        aria-label={`Revoke code for ${record.admissionNumber}`}
                        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-teal-900/15 bg-white p-1.5 text-amber-700 hover:bg-amber-50"
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDelete(record.id)}
                      title="Delete record"
                      aria-label={`Delete ${record.admissionNumber}`}
                      className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-teal-900/15 bg-white p-1.5 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {/* Desktop Horizontally Scrollable Table (>=768px) */}
            <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-teal-900/10 bg-[#F8FAFC] text-xs font-semibold text-[#134E4A]/80">
                  <th className="px-6 py-3">Admission No.</th>
                  <th className="px-4 py-3">Student Name</th>
                  <th className="px-4 py-3">Access Code</th>
                  <th className="px-4 py-3">Optional Track</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-teal-900/10">
                {filteredCodes.map((record) => (
                  <tr key={record.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-6 py-3 font-mono font-semibold text-[#134E4A] whitespace-nowrap">
                      {record.admissionNumber}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{record.studentName}</td>
                    <td className="px-4 py-3 font-mono font-semibold tracking-wider text-[#0F766E] whitespace-nowrap tabular-nums">
                      {formatAccessCodeDisplay(record.accessCode)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      {record.chosenOptionalSection
                        ? sectionMap.get(record.chosenOptionalSection) || record.chosenOptionalSection
                        : 'Pending'}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs whitespace-nowrap ${
                        record.status === 'submitted' && record.resultStatus
                          ? record.resultStatus === 'PASS'
                            ? 'font-semibold text-emerald-700'
                            : 'font-semibold text-red-700'
                          : STATUS_TEXT_CLASS[record.status]
                      }`}
                    >
                      {record.status === 'submitted' && record.resultStatus
                        ? `${record.resultStatus}${record.scoreSummary ? ` · ${record.scoreSummary}` : ''}`
                        : STATUS_LABELS[record.status]}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(record)}
                          aria-label={`Copy credentials for ${record.admissionNumber}`}
                          className="inline-flex items-center gap-1 rounded-md border border-teal-900/15 bg-white px-2.5 py-1 text-xs font-medium text-[#134E4A] hover:bg-[#CCFBF1]/40"
                        >
                          {copiedId === record.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onAction(record.id, 'regenerate_code')}
                          title="Generate new access code"
                          aria-label={`Regenerate code for ${record.admissionNumber}`}
                          className="rounded-md border border-teal-900/15 bg-white p-1.5 text-slate-600 hover:bg-[#CCFBF1]/40"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onAction(record.id, 'reset')}
                          title="Reset exam attempt"
                          aria-label={`Reset exam attempt for ${record.admissionNumber}`}
                          className="rounded-md border border-teal-900/15 bg-white p-1.5 text-slate-600 hover:bg-[#CCFBF1]/40"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {record.status !== 'revoked' && (
                          <button
                            type="button"
                            onClick={() => onAction(record.id, 'revoke')}
                            title="Revoke access code"
                            aria-label={`Revoke code for ${record.admissionNumber}`}
                            className="rounded-md border border-teal-900/15 bg-white p-1.5 text-amber-700 hover:bg-amber-50"
                          >
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onDelete(record.id)}
                          title="Delete record"
                          aria-label={`Delete ${record.admissionNumber}`}
                          className="rounded-md border border-teal-900/15 bg-white p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>

      {/* Bulk Generate Modal */}
      {showBulkModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-codes-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-teal-900/15 bg-white p-5 shadow-xl sm:p-6">
            <h3 id="bulk-codes-title" className="text-lg font-bold text-[#134E4A]">
              Bulk Generate Access Codes
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Paste one student per line using <span className="font-mono text-xs">ADM-001</span> or{' '}
              <span className="font-mono text-xs">ADM-001, Student Name</span>.
            </p>

            <form onSubmit={handleBulkSubmit} className="mt-4 space-y-4">
              <textarea
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'ADM-2026-101, Nusrat Jahan\nADM-2026-102, Tanvir Hasan'}
                className="w-full rounded-lg border border-teal-900/20 bg-white p-3 font-mono text-xs text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />

              {bulkFeedback && (
                <p className="rounded-lg border border-teal-900/10 bg-[#F8FAFC] p-3 text-xs font-medium text-[#134E4A]">
                  {bulkFeedback}
                </p>
              )}

              <div className="flex flex-col-reverse items-stretch justify-end gap-2.5 sm:flex-row sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="min-h-10 rounded-lg border border-teal-900/20 bg-white px-4 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={bulkBusy}
                  className="min-h-10 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
                >
                  {bulkBusy ? 'Generating...' : 'Generate Codes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
