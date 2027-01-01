import React, { useState } from 'react';
import { CheckCircle2, Lock, Save } from 'lucide-react';
import type { ExamSettings } from '../../lib/types';

interface SettingsTabProps {
  settings: ExamSettings;
  onSaveSettings: (next: Partial<ExamSettings>) => Promise<void>;
  onChangePasscode: (currentPasscode: string, newPasscode: string) => Promise<void>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  onSaveSettings,
  onChangePasscode,
}) => {
  const [portalTitle, setPortalTitle] = useState(settings.portalTitle);
  const [institutionName, setInstitutionName] = useState(settings.institutionName);
  const [durationMinutes, setDurationMinutes] = useState(settings.durationMinutes);
  const [optionalTotalQuestions, setOptionalTotalQuestions] = useState(
    settings.optionalTotalQuestions,
  );
  const [optionalPassScore, setOptionalPassScore] = useState(settings.optionalPassScore);
  const [compulsoryTotalQuestions, setCompulsoryTotalQuestions] = useState(
    settings.compulsoryTotalQuestions,
  );
  const [compulsoryPassScore, setCompulsoryPassScore] = useState(
    settings.compulsoryPassScore,
  );
  const [showInstantResults, setShowInstantResults] = useState(settings.showInstantResults);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [passFeedback, setPassFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [updatingPass, setUpdatingPass] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMessage(null);
    setSaving(true);
    try {
      await onSaveSettings({
        portalTitle,
        institutionName,
        durationMinutes: Number(durationMinutes),
        optionalTotalQuestions: Number(optionalTotalQuestions),
        optionalPassScore: Number(optionalPassScore),
        compulsoryTotalQuestions: Number(compulsoryTotalQuestions),
        compulsoryPassScore: Number(compulsoryPassScore),
        showInstantResults,
      });
      setSaveMessage('Exam configuration saved.');
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassFeedback(null);

    if (!currentPasscode.trim()) {
      setPassFeedback({ ok: false, text: 'Enter your current admin password.' });
      return;
    }
    if (newPasscode.trim().length < 6) {
      setPassFeedback({ ok: false, text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPasscode.trim() !== confirmPasscode.trim()) {
      setPassFeedback({ ok: false, text: 'New password and confirmation do not match.' });
      return;
    }

    setUpdatingPass(true);
    try {
      await onChangePasscode(currentPasscode.trim(), newPasscode.trim());
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setPassFeedback({
        ok: true,
        text: 'Admin password updated. Use your new password on your next Admin Sign-In.',
      });
    } catch (err) {
      setPassFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to update admin password.',
      });
    } finally {
      setUpdatingPass(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="min-w-0 rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-6 lg:col-span-7">
        <h2 className="text-lg font-bold text-[#134E4A]">Examination Configuration</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          Control question counts, Pass/Fail thresholds, exam duration, and Mystery Box result
          visibility.
        </p>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cfg-title" className="block text-xs font-semibold text-[#134E4A]">
                Portal Title
              </label>
              <input
                id="cfg-title"
                type="text"
                value={portalTitle}
                onChange={(e) => setPortalTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-inst" className="block text-xs font-semibold text-[#134E4A]">
                Institution Name
              </label>
              <input
                id="cfg-inst"
                type="text"
                value={institutionName}
                onChange={(e) => setInstitutionName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="cfg-duration" className="block text-xs font-semibold text-[#134E4A]">
                Total Duration (Minutes)
              </label>
              <input
                id="cfg-duration"
                type="number"
                min={5}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 font-mono text-sm text-[#134E4A] tabular-nums focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-opt-total" className="block text-xs font-semibold text-[#134E4A]">
                Optional Track Questions
              </label>
              <input
                id="cfg-opt-total"
                type="number"
                min={1}
                max={100}
                value={optionalTotalQuestions}
                onChange={(e) => setOptionalTotalQuestions(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 font-mono text-sm text-[#134E4A] tabular-nums focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-opt-pass" className="block text-xs font-semibold text-[#134E4A]">
                Optional Pass Target
              </label>
              <input
                id="cfg-opt-pass"
                type="number"
                min={1}
                max={optionalTotalQuestions}
                value={optionalPassScore}
                onChange={(e) => setOptionalPassScore(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 font-mono text-sm text-[#134E4A] tabular-nums focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cfg-comp-total" className="block text-xs font-semibold text-[#134E4A]">
                IT &amp; Science Questions
              </label>
              <input
                id="cfg-comp-total"
                type="number"
                min={1}
                max={150}
                value={compulsoryTotalQuestions}
                onChange={(e) => setCompulsoryTotalQuestions(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 font-mono text-sm text-[#134E4A] tabular-nums focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>

            <div>
              <label htmlFor="cfg-comp-pass" className="block text-xs font-semibold text-[#134E4A]">
                IT &amp; Science Pass Target
              </label>
              <input
                id="cfg-comp-pass"
                type="number"
                min={1}
                max={compulsoryTotalQuestions}
                value={compulsoryPassScore}
                onChange={(e) => setCompulsoryPassScore(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 font-mono text-sm text-[#134E4A] tabular-nums focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-2 text-sm font-medium text-[#134E4A]">
            <input
              type="checkbox"
              checked={showInstantResults}
              onChange={(e) => setShowInstantResults(e.target.checked)}
              className="h-4 w-4 rounded border-teal-900/30 text-[#0F766E]"
            />
            <span>
              Show Mystery Box Pass/Fail reveal, 180-question summary, and answer review after
              submission
            </span>
          </label>

          {saveMessage && <p className="text-sm font-medium text-[#0F766E]">{saveMessage}</p>}

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 sm:w-auto"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="min-w-0 rounded-xl border border-teal-900/10 bg-white p-4 shadow-xs sm:p-6 lg:col-span-5">
        <div className="flex items-center gap-2 text-[#0F766E]">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[#134E4A]">Change Admin Password</h2>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Update the password used to sign in to the Admin Panel. Verify your current password to
          set a new one.
        </p>

        <form onSubmit={handlePasscodeSubmit} className="mt-5 space-y-3.5" noValidate>
          <div>
            <label
              htmlFor="cfg-current-pass"
              className="block text-xs font-semibold text-[#134E4A]"
            >
              Current Admin Password
            </label>
            <input
              id="cfg-current-pass"
              type="password"
              autoComplete="current-password"
              placeholder="Enter current password"
              value={currentPasscode}
              onChange={(e) => setCurrentPasscode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>

          <div>
            <label htmlFor="cfg-new-pass" className="block text-xs font-semibold text-[#134E4A]">
              New Admin Password
            </label>
            <input
              id="cfg-new-pass"
              type="password"
              autoComplete="new-password"
              placeholder="Minimum 6 characters"
              value={newPasscode}
              onChange={(e) => setNewPasscode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>

          <div>
            <label
              htmlFor="cfg-confirm-pass"
              className="block text-xs font-semibold text-[#134E4A]"
            >
              Confirm New Password
            </label>
            <input
              id="cfg-confirm-pass"
              type="password"
              autoComplete="new-password"
              placeholder="Re-enter new password"
              value={confirmPasscode}
              onChange={(e) => setConfirmPasscode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-teal-900/20 bg-white px-3 py-2 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>

          {passFeedback && (
            <div
              role={passFeedback.ok ? 'status' : 'alert'}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium ${
                passFeedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {passFeedback.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
              <span>{passFeedback.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={updatingPass}
            className="w-full rounded-lg bg-[#115E59] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
          >
            {updatingPass ? 'Updating Password...' : 'Update Admin Password'}
          </button>
        </form>
      </section>
    </div>
  );
};
