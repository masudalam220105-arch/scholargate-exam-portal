/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiError,
  type AdminDashboardResponse,
  type ExamQuestionsPayload,
  type StudentSessionData,
} from './api/client';
import { AdminAuthView } from './components/AdminAuthView';
import { AdminDashboard } from './components/AdminDashboard';
import { ExamResultView } from './components/ExamResultView';
import { ExamWorkspace } from './components/ExamWorkspace';
import { StudentLoginView } from './components/StudentLoginView';
import { TopBar } from './components/TopBar';
import { TrackSelectionView } from './components/TrackSelectionView';
import { DEFAULT_EXAM_SETTINGS, getSectionConfigs } from './lib/examRules';
import { exitExamFullscreen } from './lib/fullscreen';
import type {
  AdminAuthStatus,
  AnswerMap,
  ExamSettings,
  OptionalSectionId,
  QuestionReviewItem,
  SectionConfig,
  SubmissionRecord,
} from './lib/types';

type AppScreen =
  | 'student-login'
  | 'track-select'
  | 'exam'
  | 'result'
  | 'admin-auth'
  | 'admin-dashboard'
  | 'not-found';

function getScreenFromPathname(pathname: string): AppScreen {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/index.html') return 'student-login';
  if (clean === '/admin') return 'admin-auth';
  return 'not-found';
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>(() =>
    typeof window !== 'undefined' ? getScreenFromPathname(window.location.pathname) : 'student-login',
  );

  // Public portal config
  const [settings, setSettings] = useState<ExamSettings>(DEFAULT_EXAM_SETTINGS);
  const [sectionConfigs, setSectionConfigs] = useState<SectionConfig[]>(
    getSectionConfigs(DEFAULT_EXAM_SETTINGS),
  );
  const [countsBySection, setCountsBySection] = useState<Record<string, number>>({
    arduino_kit: 80,
    ai_scientist: 80,
    video_maker: 80,
    it_science: 120,
  });

  // Student session (held strictly in JS memory)
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [studentSession, setStudentSession] = useState<StudentSessionData | null>(null);
  const [examQuestions, setExamQuestions] = useState<ExamQuestionsPayload | null>(null);
  const [submissionResult, setSubmissionResult] = useState<{
    admissionNumber: string;
    studentName: string;
    submission: SubmissionRecord | null;
    reviewItems: QuestionReviewItem[];
  } | null>(null);

  // Admin session (held strictly in JS memory)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminAuthStatus, setAdminAuthStatus] = useState<AdminAuthStatus>({
    configured: false,
    envControlled: false,
  });
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminData, setAdminData] = useState<AdminDashboardResponse | null>(null);

  const loadPortalInfo = useCallback(async () => {
    try {
      const info = await api.getPortalInfo();
      setSettings(info.settings);
      setSectionConfigs(info.sectionConfigs);
      setCountsBySection(info.countsBySection);
    } catch {
      // Keep defaults on transient load failure
    }
  }, []);

  useEffect(() => {
    void loadPortalInfo();
  }, [loadPortalInfo]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncMetadataAndRoute = () => {
      const canonicalHref = `${window.location.origin}${window.location.pathname}`;
      let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.rel = 'canonical';
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.href = canonicalHref;
      let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
      if (!ogUrlMeta) {
        ogUrlMeta = document.createElement('meta');
        ogUrlMeta.setAttribute('property', 'og:url');
        document.head.appendChild(ogUrlMeta);
      }
      ogUrlMeta.content = canonicalHref;
    };
    syncMetadataAndRoute();

    const handlePopState = () => {
      const next = getScreenFromPathname(window.location.pathname);
      setScreen(next);
      syncMetadataAndRoute();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (screen === 'admin-auth' && adminAuthStatus.configured === false) {
      void api
        .getAdminAuthStatus()
        .then((status) => {
          setAdminAuthStatus(status);
          setAdminAuthError(null);
        })
        .catch((err) => {
          setAdminAuthError(err instanceof Error ? err.message : 'Unable to check admin status.');
        });
    }
  }, [screen, adminAuthStatus.configured]);

  useEffect(() => {
    if (screen !== 'exam') {
      void exitExamFullscreen();
    }
  }, [screen]);

  const runAdminAction = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAdminToken(null);
          setAdminData(null);
          setAdminAuthError('Your admin session expired. Please sign in again.');
          setScreen('admin-auth');
        }
        throw err;
      }
    },
    [],
  );

  const refreshAdminDashboard = useCallback(async (token: string) => {
    const data = await api.getAdminDashboard(token);
    setAdminData(data);
    setSettings(data.settings);
    setSectionConfigs(data.sectionConfigs);
    return data;
  }, []);

  const handleOpenAdmin = async () => {
    if (adminToken) {
      try {
        await refreshAdminDashboard(adminToken);
        setAdminAuthError(null);
        setScreen('admin-dashboard');
        return;
      } catch {
        setAdminToken(null);
      }
    }
    try {
      const status = await api.getAdminAuthStatus();
      setAdminAuthStatus(status);
      setAdminAuthError(null);
    } catch (err) {
      setAdminAuthError(err instanceof Error ? err.message : 'Unable to check admin status.');
    }
    setScreen('admin-auth');
  };

  const handleAdminClaim = async (passcode: string) => {
    const res = await api.claimAdmin(passcode);
    setAdminToken(res.token);
    await refreshAdminDashboard(res.token);
    setScreen('admin-dashboard');
  };

  const handleAdminLogin = async (passcode: string) => {
    const res = await api.loginAdmin(passcode);
    setAdminToken(res.token);
    await refreshAdminDashboard(res.token);
    setScreen('admin-dashboard');
  };

  const handleStudentLogin = async (admissionNumber: string, accessCode: string) => {
    const res = await api.loginStudent(admissionNumber, accessCode);
    setSettings(res.settings);
    setSectionConfigs(res.sectionConfigs);

    if (res.status === 'submitted') {
      setStudentToken(null);
      setStudentSession(null);
      setExamQuestions(null);
      setSubmissionResult({
        admissionNumber: res.student.admissionNumber,
        studentName: res.student.studentName,
        submission: res.submission ?? null,
        reviewItems: res.reviewItems ?? [],
      });
      setScreen('result');
      return;
    }

    const session = res.student as StudentSessionData;
    setStudentToken(res.token || null);
    setStudentSession(session);

    if (res.status === 'in_progress' && session.chosenOptionalSection && res.examQuestions) {
      setExamQuestions(res.examQuestions);
      setScreen('exam');
    } else {
      setExamQuestions(null);
      setScreen('track-select');
    }
  };

  const handleStartExam = async (optionalSection: OptionalSectionId) => {
    if (!studentToken) return;
    const res = await api.startExam(studentToken, optionalSection);
    setSettings(res.settings);
    setSectionConfigs(res.sectionConfigs);
    setStudentSession(res.student);
    setExamQuestions(res.examQuestions);
    setScreen('exam');
  };

  const handleSaveProgress = useCallback(
    async (answers: AnswerMap, flaggedIds: string[]) => {
      if (!studentToken) return {};
      const res = await api.saveProgress(studentToken, { answers, flaggedIds });
      if (res.autoSubmitted && studentSession) {
        setSubmissionResult({
          admissionNumber: studentSession.admissionNumber,
          studentName: studentSession.studentName,
          submission: res.submission ?? null,
          reviewItems: res.reviewItems ?? [],
        });
        setScreen('result');
      }
      return { autoSubmitted: res.autoSubmitted };
    },
    [studentToken, studentSession],
  );

  const handleAdvanceSection = useCallback(
    async (answers: AnswerMap, flaggedIds: string[]) => {
      if (!studentToken || !studentSession) return;
      const res = await api.advanceSection(studentToken, answers, flaggedIds);
      if (res.autoSubmitted) {
        setSubmissionResult({
          admissionNumber: studentSession.admissionNumber,
          studentName: studentSession.studentName,
          submission: res.submission ?? null,
          reviewItems: res.reviewItems ?? [],
        });
        setScreen('result');
        return;
      }
      if (res.student && res.examQuestions) {
        setStudentSession(res.student);
        setExamQuestions(res.examQuestions);
      }
    },
    [studentToken, studentSession],
  );

  const handleSubmitExam = useCallback(
    async (answers: AnswerMap) => {
      if (!studentToken || !studentSession) return;
      const res = await api.submitExam(studentToken, answers);
      void exitExamFullscreen();
      setSubmissionResult({
        admissionNumber: studentSession.admissionNumber,
        studentName: studentSession.studentName,
        submission: res.submission,
        reviewItems: res.reviewItems ?? [],
      });
      setScreen('result');
    },
    [studentToken, studentSession],
  );

  const handleExitStudent = () => {
    void exitExamFullscreen();
    setStudentToken(null);
    setStudentSession(null);
    setExamQuestions(null);
    setSubmissionResult(null);
    void loadPortalInfo();
    setScreen('student-login');
  };

  const handleScrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  if (screen === 'exam' && studentSession && studentSession.chosenOptionalSection && examQuestions) {
    return (
      <ExamWorkspace
        admissionNumber={studentSession.admissionNumber}
        studentName={studentSession.studentName}
        chosenOptionalSection={studentSession.chosenOptionalSection}
        examPhase={studentSession.examPhase || 'optional'}
        settings={settings}
        sectionConfigs={sectionConfigs}
        optionalQuestions={examQuestions.optionalQuestions}
        compulsoryQuestions={examQuestions.compulsoryQuestions}
        initialAnswers={studentSession.answers}
        initialFlaggedIds={studentSession.flaggedIds}
        initialRemainingSeconds={studentSession.remainingSeconds}
        onSaveProgress={handleSaveProgress}
        onAdvanceSection={handleAdvanceSection}
        onSubmitExam={handleSubmitExam}
      />
    );
  }

  if (screen === 'admin-dashboard' && adminToken && adminData) {
    return (
      <AdminDashboard
        settings={adminData.settings}
        sectionConfigs={adminData.sectionConfigs}
        questions={adminData.questions}
        accessCodes={adminData.accessCodes}
        submissions={adminData.submissions}
        onCreateCode={(adm, name) =>
          runAdminAction(async () => {
            await api.createAccessCode(adminToken, {
              admissionNumber: adm,
              studentName: name,
            });
            await refreshAdminDashboard(adminToken);
          })
        }
        onBulkCreateCodes={(entries) =>
          runAdminAction(async () => {
            const res = await api.bulkCreateAccessCodes(adminToken, entries);
            await refreshAdminDashboard(adminToken);
            return { createdCount: res.created.length, skipped: res.skipped };
          })
        }
        onCodeAction={(id, action) =>
          runAdminAction(async () => {
            await api.updateAccessCode(adminToken, id, action);
            await refreshAdminDashboard(adminToken);
          })
        }
        onDeleteCode={(id) =>
          runAdminAction(async () => {
            await api.deleteAccessCode(adminToken, id);
            await refreshAdminDashboard(adminToken);
          })
        }
        onCreateQuestion={(payload) =>
          runAdminAction(async () => {
            await api.createQuestion(adminToken, payload);
            await refreshAdminDashboard(adminToken);
          })
        }
        onUpdateQuestion={(id, payload) =>
          runAdminAction(async () => {
            await api.updateQuestion(adminToken, id, payload);
            await refreshAdminDashboard(adminToken);
          })
        }
        onBulkImportQuestions={(payload) =>
          runAdminAction(async () => {
            const res = await api.bulkImportQuestions(adminToken, payload);
            await refreshAdminDashboard(adminToken);
            return res.importedCount;
          })
        }
        onDeleteQuestion={(id) =>
          runAdminAction(async () => {
            await api.deleteQuestion(adminToken, id);
            await refreshAdminDashboard(adminToken);
          })
        }
        onResetDefaultQuestions={() =>
          runAdminAction(async () => {
            await api.resetDefaultQuestions(adminToken);
            await refreshAdminDashboard(adminToken);
          })
        }
        onSaveSettings={(next) =>
          runAdminAction(async () => {
            await api.updateSettings(adminToken, next);
            await refreshAdminDashboard(adminToken);
          })
        }
        onChangePasscode={(currentPasscode, newPasscode) =>
          runAdminAction(async () => {
            await api.changeAdminPasscode(adminToken, currentPasscode, newPasscode);
          })
        }
        onDeleteSubmission={(id) =>
          runAdminAction(async () => {
            await api.deleteSubmission(adminToken, id);
            await refreshAdminDashboard(adminToken);
          })
        }
        onLogout={() => {
          setAdminToken(null);
          setAdminData(null);
          void loadPortalInfo();
          setScreen('student-login');
        }}
        onGoStudentPortal={() => {
          void loadPortalInfo();
          setScreen('student-login');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#134E4A]">
      <TopBar
        brandName="ScholarGate"
        activeArea={screen === 'admin-auth' ? 'admin' : 'student'}
        showLandingLinks={screen === 'student-login'}
        onScrollTo={handleScrollTo}
        onGoStudent={() => {
          if (typeof window !== 'undefined' && window.location.pathname !== '/') {
            window.history.pushState({}, '', '/');
          }
          if (screen === 'track-select' || screen === 'result') {
            handleExitStudent();
          } else {
            void loadPortalInfo();
            setScreen('student-login');
          }
        }}
        onGoAdmin={() => {
          if (typeof window !== 'undefined' && window.location.pathname !== '/admin') {
            window.history.pushState({}, '', '/admin');
          }
          void handleOpenAdmin();
        }}
      />

      {screen === 'student-login' && (
        <StudentLoginView
          settings={settings}
          sectionConfigs={sectionConfigs}
          countsBySection={countsBySection}
          onLogin={handleStudentLogin}
        />
      )}

      {screen === 'track-select' && studentSession && (
        <TrackSelectionView
          admissionNumber={studentSession.admissionNumber}
          studentName={studentSession.studentName}
          settings={settings}
          sectionConfigs={sectionConfigs}
          onStartExam={handleStartExam}
          onLogout={handleExitStudent}
        />
      )}

      {screen === 'result' && submissionResult && (
        <ExamResultView
          admissionNumber={submissionResult.admissionNumber}
          studentName={submissionResult.studentName}
          submission={submissionResult.submission}
          sectionConfigs={sectionConfigs}
          reviewItems={submissionResult.reviewItems}
          onExit={handleExitStudent}
        />
      )}

      {screen === 'admin-auth' && (
        <AdminAuthView
          authStatus={adminAuthStatus}
          statusError={adminAuthError}
          onClaim={handleAdminClaim}
          onLogin={handleAdminLogin}
          onBack={() => {
            if (typeof window !== 'undefined' && window.location.pathname !== '/') {
              window.history.pushState({}, '', '/');
            }
            setScreen('student-login');
          }}
        />
      )}

      {screen === 'not-found' && (
        <main className="mx-auto flex max-w-2xl flex-col items-center justify-center px-4 py-14 text-center sm:px-6 sm:py-20">
          <p className="font-mono text-sm font-semibold uppercase tracking-widest text-[#0F766E]">
            Error 404
          </p>
          <h1 className="fluid-page-title mt-2 font-bold tracking-tight text-[#134E4A]">
            Page Not Found
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600">
            The examination page you requested does not exist or may have moved. Return to the
            ScholarGate Student Portal to sign in and begin your assessment.
          </p>
          <div className="mt-8 flex w-full max-w-sm flex-col items-stretch justify-center gap-3 sm:max-w-none sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.location.pathname !== '/') {
                  window.history.pushState({}, '', '/');
                }
                void loadPortalInfo();
                setScreen('student-login');
              }}
              className="min-h-11 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59]"
            >
              Return to Exam Portal
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.location.pathname !== '/') {
                  window.history.pushState({}, '', '/admin');
                }
                void handleOpenAdmin();
              }}
              className="min-h-11 rounded-lg border border-teal-900/20 bg-white px-5 py-2.5 text-sm font-semibold text-[#134E4A] transition-colors hover:bg-teal-50"
            >
              Admin Portal
            </button>
          </div>
        </main>
      )}
    </div>
  );
}
