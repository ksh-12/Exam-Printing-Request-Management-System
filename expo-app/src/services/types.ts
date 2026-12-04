export type Role = 'faculty' | 'staff' | 'admin';

export type AuthUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_active?: boolean;
  employee_id?: string | null;
  department?: string | null;
  assigned_subjects?: string[];
  assigned_classes?: { program: string; yearLevel: string; section: string }[];
  phone?: string | null;
  created_at?: string;
  /** Changes whenever the profile photo changes; null when there is no photo. */
  avatar_version?: string | null;
};

export type Authorization = {
  access_token: string;
  token_type: string;
  expires_in: number;
};

export type ApiEnvelope<T> = {
  status: 'success';
  message: string;
  data: T;
};

/** JSON:API-style resource used by the existing Laravel API Resources. */
export type Resource<A> = {
  type: string;
  id: string;
  attributes: A;
  includes?: unknown;
};

export type PageMeta = {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
};

export type Paginated<T> = { data: T[]; meta: PageMeta };

/** Flattened entity: resource id merged with its attributes. */
export type Entity<A> = A & { id: string };

export type RequestStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'revision_required'
  | 'recommended_for_approval'
  | 'approved'
  | 'rejected'
  | 'queued'
  | 'printing'
  | 'completed'
  | 'released';

export type PrintFile = {
  id: string;
  fileType: 'questionnaire' | 'answer_key';
  originalName: string;
  mimeType: string | null;
  size: number;
  version: number;
  createdAt: string;
};

export type StatusHistoryItem = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  changedBy: string | null;
  remarks: string | null;
  createdAt: string;
};

export type DocumentReview = {
  id: string;
  reviewer: string | null;
  questionnaireComplete: boolean;
  answerKeyComplete: boolean;
  specificationsVerified: boolean;
  recommendation: 'recommend_approval' | 'recommend_rejection' | 'revision_required';
  remarks: string | null;
  reviewedAt: string;
};

export type ApprovalDecision = {
  id: string;
  approver: string | null;
  decision: 'approved' | 'rejected';
  remarks: string | null;
  decidedAt: string;
};

export type CostBreakdown = {
  rateId: string | number | null;
  rateName: string | null;
  pricingUnit: 'per_page' | 'per_sheet';
  ratePerUnit: string | number;
  pages: number;
  copies: number;
  unitsPerCopy: number;
  totalUnits: number;
  total: string | number;
};

export type PrintingRequestAttributes = {
  requestNumber?: string | null;
  examType: string;
  examTitle?: string;
  subject: string;
  program: string;
  yearLevel: string;
  section: string;
  examDate: string | null;
  pages: number;
  copies: number;
  paperSize: string;
  paperType: string;
  printingMode: string;
  printingSides: string;
  layout: string;
  additionalInstructions?: string | null;
  estimatedCost: string | null;
  costBreakdown?: CostBreakdown | null;
  status: RequestStatus;
  remarks?: string | null;
  submittedAt?: string | null;
  approvedAt?: string | null;
  completedAt?: string | null;
  releasedAt?: string | null;
  archived?: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  facultyName?: string;
  files?: PrintFile[];
  statusHistory?: StatusHistoryItem[];
  reviews?: DocumentReview[];
  approvals?: ApprovalDecision[];
  printingJobId?: string | null;
};

export type PrintingRequest = Entity<PrintingRequestAttributes>;

export type UserAttributes = {
  name: string;
  role: Role;
  email?: string;
  isActive?: boolean;
  emailVerifiedAt?: string | null;
  employeeId?: string | null;
  department?: string | null;
  phone?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ManagedUser = Entity<UserAttributes>;

export type PrintRateAttributes = {
  name: string;
  paperSize: string;
  paperType: string;
  printingMode: string;
  printingSides: string;
  pricingUnit: 'per_page' | 'per_sheet';
  ratePerUnit: string;
  isActive: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  createdAt?: string;
};

export type PrintRate = Entity<PrintRateAttributes>;

export type JobStatus = 'queued' | 'printing' | 'on_hold' | 'completed' | 'released';

export type PrintingIssueAttributes = {
  printingJobId: string;
  requestId?: string;
  subject?: string;
  issueType: string;
  description: string;
  status: 'open' | 'resolved';
  resolution: string | null;
  reportedBy: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
};

export type PrintingIssue = Entity<PrintingIssueAttributes>;

export type PrintingJobAttributes = {
  requestId: string;
  requestNumber?: string | null;
  subject: string;
  examType: string;
  facultyName: string;
  copies: number;
  pages: number;
  paperSize: string;
  printingMode: string;
  printingSides: string;
  status: JobStatus;
  queuePosition: number | null;
  assignedTo: string | null;
  startedAt: string | null;
  completedAt: string | null;
  releasedAt: string | null;
  releasedTo: string | null;
  notes: string | null;
  openIssues?: number;
  issues?: PrintingIssue[];
  /** Optional progress — copies printed so far (demo / some responses). */
  completedCopies?: number;
  createdAt: string;
};

export type PrintingJob = Entity<PrintingJobAttributes>;

export type LiquidationEntry = {
  id: string;
  type: 'collection' | 'expense';
  amount: string;
  paymentMethod: string | null;
  category: string | null;
  referenceNo: string | null;
  description: string | null;
  entryDate: string | null;
  createdBy?: string | null;
};

export type LiquidationAttributes = {
  liquidationNumber: string;
  requestId: string;
  requestNumber: string | null;
  subject: string | null;
  paidBy: string | null;
  collected: number;
  expenses: number;
  balance: number;
  status: string;
  remarks: string | null;
  returnReason: string | null;
  preparedBy: string | null;
  approvedBy: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  entries?: LiquidationEntry[];
};

export type Liquidation = Entity<LiquidationAttributes>;

export type LiquidationSummary = {
  totalCollected: number;
  totalExpenses: number;
  balance: number;
  counts: { draft: number; submitted: number; approved: number; returned: number };
};

export type AppNotification = {
  id: string;
  type: string;
  data: {
    title?: string;
    message?: string;
    requestId?: string | number | null;
    examinationId?: string | number | null;
    status?: string;
  };
  readAt: string | null;
  createdAt: string;
};

export type DashboardCard = { key: string; label: string; value: number | string; format?: 'number' | 'currency' };

export type DashboardData = {
  cards: DashboardCard[];
  requestsByStatus?: Record<string, number>;
  recentNotifications?: AppNotification[];
  examSummary?: {
    examinations: number;
    papersChecked: number;
    needsReview: number;
    finalized: number;
  };
  monthlyRequests?: { month: string; requests: number; copies: number }[];
};

export type ExamSectionType = 'multiple_choice' | 'true_false' | 'matching' | 'identification' | 'enumeration';

export type ExamSection = {
  title: string;
  type: ExamSectionType;
  items: number;
  points: number;
};

export type ExaminationAttributes = {
  title: string;
  subject: string;
  examType: string;
  program: string;
  yearLevel: string;
  section: string;
  examDate: string | null;
  questionCount: number;
  choices: string[];
  sections?: ExamSection[] | null;
  defaultPoints: string | number;
  totalPoints?: string | number;
  examPrintingRequestId?: string | null;
  answerKeyConfigured?: boolean;
  studentCount?: number;
  paperCount?: number;
  finalizedCount?: number;
  needsReviewCount?: number;
  /** Optional summary stats (present on demo records / some list responses). */
  meanScore?: number | string | null;
  passRate?: number | string | null;
  passingScore?: number | string | null;
  status?: string;
  createdAt: string;
};

export type Examination = Entity<ExaminationAttributes>;

export type AnswerKeyItem = { questionNumber: number; correctAnswer: string; points: number };

export type StudentAttributes = {
  studentNumber: string;
  name: string;
  program?: string | null;
  yearLevel?: string | null;
  section?: string | null;
  paperId?: string | null;
  paperStatus?: string | null;
};

export type Student = Entity<StudentAttributes>;

export type PaperStatus = 'uploaded' | 'processing' | 'processed' | 'needs_review' | 'draft' | 'finalized' | 'failed';

export type RecognizedAnswer = {
  id: string;
  questionNumber: number;
  detectedAnswer: string | null;
  selectedAnswer: string | null;
  correctAnswer: string | null;
  points: number;
  earnedPoints?: number;
  isCorrect: boolean;
  overrideMark?: string | null;
  status: 'answered' | 'blank' | 'multiple' | 'uncertain';
  confidence: number | null;
  isCorrected: boolean;
};

export type ResultHistoryItem = {
  id: string;
  changedBy: string | null;
  action: string;
  oldScore: string | number | null;
  newScore: string | number | null;
  reason: string | null;
  createdAt: string;
};

export type ExamResult = {
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  score: string | number;
  totalPoints: string | number;
  percentage: string | number;
  reviewStatus: 'pending' | 'needs_review' | 'draft' | 'finalized';
  checkedAt: string | null;
  finalizedAt: string | null;
};

export type StudentPaperAttributes = {
  examinationId: string;
  examinationTitle?: string;
  studentId: string;
  studentNumber: string;
  studentName: string;
  detectedStudentNumber?: string | null;
  originalName: string;
  mimeType: string | null;
  status: PaperStatus;
  processingMessage: string | null;
  qualityScore: number | null;
  processedAt: string | null;
  pageCount?: number;
  sheetPages?: number[];
  recognizedAnswers?: RecognizedAnswer[];
  result?: ExamResult | null;
  history?: ResultHistoryItem[];
  createdAt: string;
};

export type StudentPaper = Entity<StudentPaperAttributes>;

export type ClassResultRow = {
  paperId: string;
  studentNumber: string;
  studentName: string;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  score: string | number;
  totalPoints: string | number;
  percentage: string | number;
  reviewStatus: string;
  checkedAt: string | null;
  /** Optional count of manually corrected answers (demo / some responses). */
  overrides?: number;
};

export type ClassResults = {
  examination: { id: string; title: string; subject: string; section: string; totalPoints: string | number };
  summary: {
    totalStudents: number;
    totalChecked: number;
    needsReview: number;
    finalized: number;
    average: number | null;
    highest: number | null;
    lowest: number | null;
    distribution: { range: string; count: number }[];
  };
  results: ClassResultRow[];
};

export type PrintingReport = {
  totals: { requests: number; copies: number; pages: number; estimatedCost: number; issues: number };
  byStatus: Record<string, number>;
  byMonth: { month: string; requests: number; copies: number; cost: number }[];
  byPaperSize: { paperSize: string; copies: number }[];
  issuesByType: { issueType: string; count: number }[];
};

export type DemandForecast = {
  method: string;
  history: { month: string; copies: number }[];
  forecast: { month: string; copies: number }[];
};

export type AuditLog = {
  id: string;
  user: string | null;
  action: string;
  auditableType: string | null;
  auditableId: string | null;
  description: string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
};

export type AuditTrailEntry = {
  id: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  performedBy: string;
  performedByRole: string | null;
  remarks: string | null;
  createdAt: string;
};

export type AuditTrailRow = AuditTrailEntry & {
  requestNumber: string | null;
  subject: string | null;
};

export type AuditTrail = {
  requestNumber: string;
  subject: string | null;
  examType: string | null;
  facultyName: string | null;
  status: string;
  history: AuditTrailEntry[];
};

export type SystemSetting = {
  key: string;
  label: string;
  value: string;
  type: 'string' | 'number' | 'boolean' | 'text';
  description?: string | null;
};

/** A local file chosen by the user, normalised across web and native. */
export type PickedFile = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  file?: Blob;
  /** Crop quad picked in the capture UI: 4 [x, y] points (TL, TR, BR, BL) in image pixels. */
  corners?: number[][];
};
