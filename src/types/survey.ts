export type TargetGroup = 'Học sinh' | 'CBQL/GV/NV';

export interface Participant {
  id: string;
  rowIndex: number; // 1-based data row (row 2 in spreadsheet is rowIndex 2)
  targetGroup: TargetGroup;
  unit: string; // Tên lớp / Tổ CM
  fullName: string;
  dob: string;
  gender: string;
  bestScore: number | null; // 0..20 raw score (null = chưa khảo sát)
  bestScore10: number | null; // 0..10 scale
  attempts: number;
  lastSubmittedAt: string | null;
  lastPassed: boolean | null;
  lastViolationCount: number;
}

export interface QuestionOption {
  id: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface BankQuestion {
  id: string;
  bank: TargetGroup;
  number: number;
  topic: string;
  prompt: string;
  options: QuestionOption[];
  correctOptionId: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

export interface ShuffledOption {
  displayLabel: 'A' | 'B' | 'C' | 'D';
  originalId: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface ShuffledQuestion {
  id: string;
  bank: TargetGroup;
  originalNumber: number;
  topic: string;
  prompt: string;
  options: ShuffledOption[];
  correctOriginalId: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

export interface ViolationEvent {
  timestamp: string;
  reason: string;
  count: number;
}

export interface QuestionReviewItem {
  questionId: string;
  orderIndex: number;
  topic: string;
  prompt: string;
  options: ShuffledOption[];
  selectedOriginalId: 'A' | 'B' | 'C' | 'D' | null;
  correctOriginalId: 'A' | 'B' | 'C' | 'D';
  isCorrect: boolean;
  explanation: string;
}

export interface ExamSubmissionResult {
  participantId: string;
  participantName: string;
  targetGroup: TargetGroup;
  unit: string;
  score: number; // 0..20
  totalQuestions: number;
  score10: number; // 0..10
  percentage: number;
  passThreshold: number; // 16 for CBQL/GV/NV, 15 for Học sinh
  passed: boolean;
  bestScore: number;
  bestScore10: number;
  isNewBest: boolean;
  attempts: number;
  durationSeconds: number;
  violationCount: number;
  autoSubmittedReason: 'manual' | 'timeout' | 'violations';
  submittedAt: string;
  review: QuestionReviewItem[];
}

export interface SheetConfig {
  spreadsheetUrl: string;
  spreadsheetId: string;
  sheetName: string;
  appsScriptUrl: string;
  lastSyncedAt: string | null;
  sourceLabel: string;
}

export interface UnitStats {
  unit: string;
  targetGroup: TargetGroup;
  gradeOrCategory: string; // 'Khối 10' | 'Khối 11' | 'Khối 12' | 'CBQL/GV/NV'
  total: number;
  completed: number;
  pending: number;
  completionRate: number;
  passedCount: number;
  passRateAmongCompleted: number;
  averageScore10: number | null;
  totalAttempts: number;
}

export interface GroupSummary {
  key: string;
  label: string;
  total: number;
  completed: number;
  pending: number;
  completionRate: number;
  passedCount: number;
  passRateAmongCompleted: number;
  averageScore10: number | null;
}

export interface MasteryDistribution {
  label: string;
  key: 'excellent' | 'passed' | 'needsReview';
  count: number;
  percentage: number;
  color: string;
}

export interface DashboardAnalytics {
  totalParticipants: number;
  completedCount: number;
  pendingCount: number;
  completionRate: number;
  passedCount: number;
  passRateAmongCompleted: number;
  averageScore10: number | null;
  totalAttempts: number;
  byTargetGroup: GroupSummary[];
  byGradeCategory: GroupSummary[];
  byUnit: UnitStats[];
  masteryDistribution: MasteryDistribution[];
}

export interface PublicParticipantSummary {
  id: string;
  targetGroup: TargetGroup;
  unit: string;
  fullName: string;
  dob: string;
  gender: string;
  hasCompleted: boolean;
  attempts: number;
}
