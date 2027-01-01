import React, { useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { AdminAuthStatus } from '../lib/types';

interface AdminAuthViewProps {
  authStatus: AdminAuthStatus;
  statusError?: string | null;
  onClaim: (passcode: string) => Promise<void>;
  onLogin: (passcode: string) => Promise<void>;
  onBack: () => void;
}

export const AdminAuthView: React.FC<AdminAuthViewProps> = ({
  authStatus,
  statusError = null,
  onClaim,
  onLogin,
  onBack,
}) => {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isClaimMode = !authStatus.configured && !authStatus.envControlled;
  const displayError = error || statusError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isClaimMode) {
      if (passcode.trim().length < 6) {
        setError('Passcode must be at least 6 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Passcodes do not match.');
        return;
      }
      setSubmitting(true);
      try {
        await onClaim(passcode.trim());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to claim admin access.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!passcode.trim()) {
      setError('Enter your administrator passcode.');
      return;
    }
    setSubmitting(true);
    try {
      await onLogin(passcode.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid passcode.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 py-8 sm:px-6 sm:py-16">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-[#134E4A]/80 hover:text-[#0F766E] sm:mb-6"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Back to Student Portal</span>
      </button>

      <div className="rounded-xl border border-teal-900/10 bg-white p-5 shadow-sm sm:p-8">
        <div className="mb-6 space-y-2">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F766E]">
            {isClaimMode ? (
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{isClaimMode ? 'First-Run Setup' : 'Administrator Access'}</span>
          </div>

          <h1 className="fluid-page-title font-bold tracking-tight text-[#134E4A]">
            {isClaimMode ? 'Claim Admin Access' : 'Admin Sign-In'}
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            {isClaimMode
              ? 'Set an administrator passcode to lock the Admin Panel. You will use this passcode to generate student admission codes, edit MCQ questions, and review results.'
              : 'Enter your administrator passcode to manage admission codes, MCQ question banks, and candidate scores.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="admin-passcode-input"
              className="block text-sm font-semibold text-[#134E4A]"
            >
              {isClaimMode ? 'Create Admin Passcode' : 'Admin Passcode'}
            </label>
            <input
              id="admin-passcode-input"
              type="password"
              autoComplete={isClaimMode ? 'new-password' : 'current-password'}
              placeholder="Minimum 6 characters"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-teal-900/20 bg-white px-3.5 py-2.5 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
            />
          </div>

          {isClaimMode && (
            <div>
              <label
                htmlFor="admin-passcode-confirm"
                className="block text-sm font-semibold text-[#134E4A]"
              >
                Confirm Passcode
              </label>
              <input
                id="admin-passcode-confirm"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter passcode"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-teal-900/20 bg-white px-3.5 py-2.5 text-sm text-[#134E4A] focus:border-[#0F766E] focus:outline-2 focus:outline-[#0F766E]/20"
              />
            </div>
          )}

          {displayError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
            >
              {displayError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>
              {submitting
                ? 'Authenticating...'
                : isClaimMode
                  ? 'Set Passcode & Open Admin Panel'
                  : 'Sign In to Admin Panel'}
            </span>
          </button>
        </form>
      </div>
    </main>
  );
};
