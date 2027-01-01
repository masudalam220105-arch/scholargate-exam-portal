import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  KeyRound,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import type {
  AccessCodeRecord,
  ExamSettings,
  QuestionRecord,
  SectionConfig,
  SectionId,
  SubmissionRecord,
} from '../lib/types';
import { AccessCodesTab } from './admin/AccessCodesTab';
import { QuestionsTab } from './admin/QuestionsTab';
import { ResultsTab } from './admin/ResultsTab';
import { SettingsTab } from './admin/SettingsTab';

type AdminTabId = 'codes' | 'questions' | 'results' | 'settings';

interface AdminDashboardProps {
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  questions: QuestionRecord[];
  accessCodes: AccessCodeRecord[];
  submissions: SubmissionRecord[];
  onCreateCode: (admissionNumber: string, studentName: string) => Promise<void>;
  onBulkCreateCodes: (entries: Array<{ admissionNumber: string; studentName: string }>) => Promise<{
    createdCount: number;
    skipped: string[];
  }>;
  onCodeAction: (id: string, action: 'revoke' | 'reset' | 'regenerate_code') => Promise<void>;
  onDeleteCode: (id: string) => Promise<void>;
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
  onBulkImportQuestions: (payload: {
    sectionId: SectionId;
    replaceExisting: boolean;
    questions: Array<{
      prompt: string;
      options: [string, string, string, string];
      correctIndex: 0 | 1 | 2 | 3;
    }>;
  }) => Promise<number>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onResetDefaultQuestions: () => Promise<void>;
  onSaveSettings: (next: Partial<ExamSettings>) => Promise<void>;
  onChangePasscode: (currentPasscode: string, newPasscode: string) => Promise<void>;
  onDeleteSubmission: (id: string) => Promise<void>;
  onLogout: () => void;
  onGoStudentPortal: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  settings,
  sectionConfigs,
  questions,
  accessCodes,
  submissions,
  onCreateCode,
  onBulkCreateCodes,
  onCodeAction,
  onDeleteCode,
  onCreateQuestion,
  onUpdateQuestion,
  onBulkImportQuestions,
  onDeleteQuestion,
  onResetDefaultQuestions,
  onSaveSettings,
  onChangePasscode,
  onDeleteSubmission,
  onLogout,
  onGoStudentPortal,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>('codes');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mobileMenuOpen]);

  const navItems: Array<{ id: AdminTabId; label: string; icon: React.ReactNode; count?: number }> = [
    {
      id: 'codes',
      label: 'Admission Codes',
      icon: <KeyRound className="h-4 w-4" aria-hidden="true" />,
      count: accessCodes.length,
    },
    {
      id: 'questions',
      label: 'Question Bank',
      icon: <BookOpenCheck className="h-4 w-4" aria-hidden="true" />,
      count: questions.length,
    },
    {
      id: 'results',
      label: 'Exam Results',
      icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />,
      count: submissions.length,
    },
    {
      id: 'settings',
      label: 'Settings & Password',
      icon: <Settings className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  const activeTitle = navItems.find((n) => n.id === activeTab)?.label || 'Admin Console';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#134E4A]">
      {/* Admin Top Header */}
      <header ref={headerRef} className="sticky top-0 z-30 border-b border-teal-900/10 bg-white">
        <div className="mx-auto flex h-16 max-w-screen-2xl items-center justify-between gap-3 px-3.5 sm:gap-6 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onGoStudentPortal();
              }}
              className="truncate text-base font-bold tracking-tight text-[#134E4A] sm:text-lg"
            >
              ScholarGate
            </button>
            <span className="truncate text-xs font-medium text-slate-500 lg:hidden">
              / {activeTitle}
            </span>
          </div>

          <p className="hidden truncate text-sm font-medium text-slate-500 lg:block">
            Admin Console / <span className="font-semibold text-[#134E4A]">{activeTitle}</span>
          </p>

          <div className="hidden items-center gap-2.5 lg:flex shrink-0">
            <button
              type="button"
              onClick={onGoStudentPortal}
              className="h-9 rounded-lg border border-teal-900/20 bg-white px-3.5 text-xs font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40 whitespace-nowrap"
            >
              Student Portal
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#115E59] px-3.5 text-xs font-semibold text-white hover:bg-[#0F766E] whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>

          {/* Mobile/Tablet Hamburger Toggle */}
          <div className="flex items-center gap-2 lg:hidden shrink-0">
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign Out"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#115E59] px-2.5 text-xs font-semibold text-white hover:bg-[#0F766E] sm:px-3"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="admin-mobile-menu"
              aria-label={mobileMenuOpen ? 'Close admin menu' : 'Open admin menu'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-teal-900/15 bg-white text-[#134E4A] transition-colors hover:bg-[#CCFBF1]/40"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Dropdown Navigation */}
        {mobileMenuOpen && (
          <nav
            id="admin-mobile-menu"
            aria-label="Admin mobile navigation"
            className="border-t border-teal-900/10 bg-white px-3.5 py-3 shadow-md lg:hidden"
          >
            <div className="flex flex-col gap-1.5">
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#0F766E] text-white'
                        : 'text-[#134E4A] hover:bg-[#CCFBF1]/40'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          isActive ? 'text-[#CCFBF1]' : 'text-slate-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="mt-1 grid grid-cols-1 gap-2 border-t border-teal-900/10 pt-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onGoStudentPortal();
                  }}
                  className="min-h-10 rounded-lg border border-teal-900/20 bg-white px-3.5 py-2 text-sm font-semibold text-[#134E4A] hover:bg-[#CCFBF1]/40"
                >
                  Student Portal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#115E59] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#0F766E]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </nav>
        )}
      </header>

      {/* Sidebar + Main Viewport */}
      <div className="mx-auto grid max-w-screen-2xl grid-cols-1 gap-6 px-3.5 py-6 sm:px-6 sm:py-8 lg:grid-cols-12 lg:gap-8 lg:px-8">
        <aside className="min-w-0 lg:col-span-3">
          <nav aria-label="Admin sections" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:flex lg:flex-col">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-10 items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm lg:px-3.5 lg:py-2.5 ${
                    isActive
                      ? 'bg-[#0F766E] text-white'
                      : 'border border-teal-900/10 bg-white text-[#134E4A] hover:bg-[#CCFBF1]/30 lg:border-0 lg:bg-transparent lg:hover:bg-white'
                  }`}
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span
                      className={`shrink-0 font-mono text-xs tabular-nums ${
                        isActive ? 'text-[#CCFBF1]' : 'text-slate-500'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        <main className="min-w-0 space-y-5 lg:col-span-9">
          {activeTab === 'codes' && (
            <AccessCodesTab
              accessCodes={accessCodes}
              sectionConfigs={sectionConfigs}
              onCreateSingle={onCreateCode}
              onCreateBulk={onBulkCreateCodes}
              onAction={onCodeAction}
              onDelete={onDeleteCode}
            />
          )}

          {activeTab === 'questions' && (
            <QuestionsTab
              questions={questions}
              sectionConfigs={sectionConfigs}
              onCreateQuestion={onCreateQuestion}
              onUpdateQuestion={onUpdateQuestion}
              onBulkImport={onBulkImportQuestions}
              onDeleteQuestion={onDeleteQuestion}
              onResetDefaults={onResetDefaultQuestions}
            />
          )}

          {activeTab === 'results' && (
            <ResultsTab
              submissions={submissions}
              sectionConfigs={sectionConfigs}
              activeCodeCount={accessCodes.length}
              onDeleteSubmission={onDeleteSubmission}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsTab
              settings={settings}
              onSaveSettings={onSaveSettings}
              onChangePasscode={onChangePasscode}
            />
          )}
        </main>
      </div>
    </div>
  );
};
