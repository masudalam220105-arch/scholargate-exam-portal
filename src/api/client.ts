import type {
  AccessCodeRecord,
  AdminAuthStatus,
  AnswerMap,
  ExamPhase,
  ExamSettings,
  OptionalSectionId,
  PublicQuestion,
  QuestionRecord,
  QuestionReviewItem,
  SectionConfig,
  SectionId,
  SubmissionRecord,
} from '../lib/types';

export interface PortalInfoResponse {
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  countsBySection: Record<string, number>;
}

export interface AdminDashboardResponse {
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  questions: QuestionRecord[];
  accessCodes: AccessCodeRecord[];
  submissions: SubmissionRecord[];
  envControlled: boolean;
}

export interface StudentSessionData {
  admissionNumber: string;
  studentName: string;
  chosenOptionalSection: OptionalSectionId | null;
  examPhase: ExamPhase | null;
  startedAt: string | null;
  remainingSeconds: number;
  answers: AnswerMap;
  flaggedIds: string[];
}

export interface ExamQuestionsPayload {
  optionalQuestions: PublicQuestion[];
  compulsoryQuestions: PublicQuestion[];
}

export interface StudentLoginResponse {
  status: 'unused' | 'in_progress' | 'submitted';
  codeId?: string;
  token?: string;
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  student: StudentSessionData | { admissionNumber: string; studentName: string };
  examQuestions?: ExamQuestionsPayload | null;
  submission?: SubmissionRecord | null;
  reviewItems?: QuestionReviewItem[];
}

export interface StartExamResponse {
  settings: ExamSettings;
  sectionConfigs: SectionConfig[];
  student: StudentSessionData;
  examQuestions: ExamQuestionsPayload;
}

export interface AdvanceSectionResponse {
  autoSubmitted?: boolean;
  submission?: SubmissionRecord | null;
  reviewItems?: QuestionReviewItem[];
  student?: StudentSessionData;
  examQuestions?: ExamQuestionsPayload;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  getPortalInfo: () => apiRequest<PortalInfoResponse>('/api/public/portal-info'),

  // Admin auth
  getAdminAuthStatus: () => apiRequest<AdminAuthStatus>('/api/admin/auth-status'),
  claimAdmin: (passcode: string) =>
    apiRequest<{ token: string }>('/api/admin/claim', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  loginAdmin: (passcode: string) =>
    apiRequest<{ token: string }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),

  // Admin operations
  getAdminDashboard: (token: string) =>
    apiRequest<AdminDashboardResponse>('/api/admin/dashboard', {}, token),

  createAccessCode: (
    token: string,
    payload: { admissionNumber: string; studentName: string },
  ) =>
    apiRequest<AccessCodeRecord>(
      '/api/admin/access-codes',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  bulkCreateAccessCodes: (
    token: string,
    entries: Array<{ admissionNumber: string; studentName: string }>,
  ) =>
    apiRequest<{ created: AccessCodeRecord[]; skipped: string[] }>(
      '/api/admin/access-codes/bulk',
      { method: 'POST', body: JSON.stringify({ entries }) },
      token,
    ),

  updateAccessCode: (
    token: string,
    id: string,
    action: 'revoke' | 'reset' | 'regenerate_code',
  ) =>
    apiRequest<AccessCodeRecord>(
      `/api/admin/access-codes/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ action }) },
      token,
    ),

  deleteAccessCode: (token: string, id: string) =>
    apiRequest<{ deleted: boolean }>(
      `/api/admin/access-codes/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token,
    ),

  createQuestion: (
    token: string,
    payload: {
      sectionId: SectionId;
      prompt: string;
      options: [string, string, string, string];
      correctIndex: 0 | 1 | 2 | 3;
    },
  ) =>
    apiRequest<QuestionRecord>(
      '/api/admin/questions',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  bulkImportQuestions: (
    token: string,
    payload: {
      sectionId: SectionId;
      replaceExisting: boolean;
      questions: Array<{
        prompt: string;
        options: [string, string, string, string];
        correctIndex: 0 | 1 | 2 | 3;
      }>;
    },
  ) =>
    apiRequest<{ importedCount: number; questions: QuestionRecord[] }>(
      '/api/admin/questions/bulk',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  updateQuestion: (
    token: string,
    id: string,
    payload: {
      prompt: string;
      options: [string, string, string, string];
      correctIndex: 0 | 1 | 2 | 3;
    },
  ) =>
    apiRequest<QuestionRecord>(
      `/api/admin/questions/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token,
    ),

  deleteQuestion: (token: string, id: string) =>
    apiRequest<{ deleted: boolean }>(
      `/api/admin/questions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token,
    ),

  resetDefaultQuestions: (token: string) =>
    apiRequest<{ questions: QuestionRecord[] }>(
      '/api/admin/questions/reset-defaults',
      { method: 'POST' },
      token,
    ),

  updateSettings: (token: string, settings: Partial<ExamSettings>) =>
    apiRequest<{ settings: ExamSettings; sectionConfigs: SectionConfig[] }>(
      '/api/admin/settings',
      { method: 'PUT', body: JSON.stringify(settings) },
      token,
    ),

  changeAdminPasscode: (token: string, currentPasscode: string, newPasscode: string) =>
    apiRequest<{ updated: boolean }>(
      '/api/admin/change-passcode',
      { method: 'POST', body: JSON.stringify({ currentPasscode, newPasscode }) },
      token,
    ),

  deleteSubmission: (token: string, id: string) =>
    apiRequest<{ deleted: boolean }>(
      `/api/admin/submissions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token,
    ),

  // Student operations
  loginStudent: (admissionNumber: string, accessCode: string) =>
    apiRequest<StudentLoginResponse>('/api/student/login', {
      method: 'POST',
      body: JSON.stringify({ admissionNumber, accessCode }),
    }),

  startExam: (token: string, optionalSection: OptionalSectionId) =>
    apiRequest<StartExamResponse>(
      '/api/student/start-exam',
      { method: 'POST', body: JSON.stringify({ optionalSection }) },
      token,
    ),

  advanceSection: (token: string, answers: AnswerMap, flaggedIds: string[]) =>
    apiRequest<AdvanceSectionResponse>(
      '/api/student/advance-section',
      { method: 'POST', body: JSON.stringify({ answers, flaggedIds }) },
      token,
    ),

  saveProgress: (
    token: string,
    payload: { answers: AnswerMap; flaggedIds: string[] },
  ) =>
    apiRequest<{
      autoSubmitted?: boolean;
      submission?: SubmissionRecord | null;
      reviewItems?: QuestionReviewItem[];
      answers?: AnswerMap;
      flaggedIds?: string[];
      remainingSeconds?: number;
    }>(
      '/api/student/save-progress',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  submitExam: (token: string, answers: AnswerMap) =>
    apiRequest<{
      status: 'submitted';
      submission: SubmissionRecord | null;
      reviewItems?: QuestionReviewItem[];
    }>(
      '/api/student/submit-exam',
      { method: 'POST', body: JSON.stringify({ answers }) },
      token,
    ),
};
