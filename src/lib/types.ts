export type OptionalSectionId = 'arduino_kit' | 'ai_scientist' | 'video_maker';
export type SectionId = OptionalSectionId | 'it_science';
export type ExamPhase = 'optional' | 'compulsory';

export interface SectionConfig {
  id: SectionId;
  title: string;
  shortTitle: string;
  kind: 'optional' | 'compulsory';
  description: string;
  totalQuestions: number;
  passScore: number;
}

export interface QuestionRecord {
  id: string;
  sectionId: SectionId;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  createdAt: string;
}

export interface PublicQuestion {
  id: string;
  sectionId: SectionId;
  prompt: string;
  options: [string, string, string, string];
}

export type AnswerMap = Record<string, 0 | 1 | 2 | 3>;

export type AccessCodeStatus = 'unused' | 'in_progress' | 'submitted' | 'revoked';

export interface AccessCodeRecord {
  id: string;
  admissionNumber: string;
  studentName: string;
  accessCode: string;
  status: AccessCodeStatus;
  chosenOptionalSection: OptionalSectionId | null;
  examPhase: ExamPhase | null;
  startedAt: string | null;
  submittedAt: string | null;
  answers: AnswerMap;
  flaggedIds: string[];
  questionIdsBySection: Partial<Record<SectionId, string[]>>;
  createdAt: string;
  resultStatus?: 'PASS' | 'FAIL' | null;
  passed?: boolean | null;
  scoreSummary?: string | null;
  optionalResult?: string | null;
  compulsoryResult?: string | null;
  submissionId?: string | null;
}

export interface SectionScoreBreakdown {
  sectionId: SectionId;
  sectionTitle: string;
  kind: 'optional' | 'compulsory';
  totalPresented: number;
  passScore: number;
  passed: boolean;
  attempted: number;
  correct: number;
  wrong: number;
  percentage: number;
}

export interface SubmissionRecord {
  id: string;
  codeId: string;
  admissionNumber: string;
  studentName: string;
  optionalSectionId: OptionalSectionId;
  optionalBreakdown: SectionScoreBreakdown;
  compulsoryBreakdown: SectionScoreBreakdown;
  totalCorrect: number;
  totalQuestions: number;
  totalPassTarget: number;
  totalPercentage: number;
  passed: boolean;
  resultStatus?: 'PASS' | 'FAIL';
  scoreSummary?: string;
  startedAt: string;
  submittedAt: string;
  durationUsedSeconds: number;
  answers: AnswerMap;
  reviewItems?: QuestionReviewItem[];
}

export interface ExamSettings {
  portalTitle: string;
  institutionName: string;
  durationMinutes: number;
  optionalTotalQuestions: number;
  optionalPassScore: number;
  compulsoryTotalQuestions: number;
  compulsoryPassScore: number;
  showInstantResults: boolean;
}

export interface AdminAuthStatus {
  configured: boolean;
  envControlled: boolean;
}

export interface ParsedBulkQuestion {
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export interface QuestionReviewItem {
  questionId: string;
  sectionId: SectionId;
  prompt: string;
  options: [string, string, string, string];
  selectedIndex: 0 | 1 | 2 | 3 | null;
  correctIndex: 0 | 1 | 2 | 3 | null;
  status: 'correct' | 'incorrect' | 'unanswered';
}

export interface SectionReportEntry {
  sectionId: SectionId;
  sectionTitle: string;
  kind: 'optional' | 'compulsory';
  selected: boolean;
  totalQuestions: number;
  attempted: number;
  correct: number;
  wrong: number;
  unanswered: number;
  couldNotAnswer: number;
  passScore: number;
  passed: boolean;
  percentage: number;
}

export interface FullBankReport {
  totalBankQuestions: number;
  examQuestionsCount: number;
  answeredCorrectly: number;
  examAttempted: number;
  examWrong: number;
  examUnanswered: number;
  examCouldNotAnswer: number;
  bankCouldNotAnswer: number;
  sections: SectionReportEntry[];
}

