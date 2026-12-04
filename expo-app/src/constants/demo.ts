import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';

import type { Option } from '@/components/ui';
import type { ClassResults, Examination, PickedFile, PrintingRequest, Student } from '@/services/types';

const req = (n: number, subject: string, examTitle: string, program: string, section: string, copies: number, cost: number, status: string, examDate = '2026-10-28'): PrintingRequest =>
  ({
    id: `demo-r${n}`,
    requestNumber: `PR-2026-0${n}`,
    status: status as PrintingRequest['status'],
    examType: 'Midterm',
    examTitle,
    subject,
    program,
    yearLevel: '3rd Year',
    section,
    examDate,
    pages: 4,
    copies,
    paperSize: 'Short 8.5×11',
    paperType: 'Bond 70gsm',
    printingMode: 'Black and White',
    printingSides: 'double_sided',
    layout: 'Portrait 1-up',
    estimatedCost: cost,
    createdAt: '2026-10-26T08:00:00Z',
  }) as unknown as PrintingRequest;

export const DEMO_REQUESTS: PrintingRequest[] = [
  req(151, 'IT 301', 'Midterm – Set A', 'BSIT', '3-A', 45, 189, 'returned_for_revision'),
  req(153, 'IT 105', 'Midterm', 'BSIT', '1-A', 128, 380, 'submitted'),
  req(150, 'IT 210', 'Midterm', 'BSIT', '2-A', 150, 420, 'printing'),
  req(149, 'IT 301', 'Midterm A', 'BSIT', '3-B', 60, 210, 'completed'),
  req(148, 'CS 202', 'Midterm', 'BSCS', '2-A', 38, 120, 'completed'),
  req(157, 'IT 402', 'Midterm', 'BSIT', '4-A', 60, 240, 'approved'),
  req(144, 'CS 101', 'Midterm', 'BSCS', '1-A', 240, 600, 'rejected'),
];

export const DEMO_STATS = { underReview: 2, needsRevision: 1, printing: 1, examsToCheck: 2 };

const exam = (i: number, subject: string, title: string, section: string, studentCount: number, paperCount: number, needsReviewCount: number, finalizedCount: number, keySet: boolean, status = 'draft'): Examination =>
  ({
    id: `demo-e${i}`,
    title,
    subject,
    examType: 'Midterm',
    program: 'BSIT',
    yearLevel: '3rd Year',
    section,
    examDate: '2026-10-28',
    questionCount: 50,
    defaultPoints: 1,
    choices: ['A', 'B', 'C', 'D'],
    status,
    studentCount,
    paperCount,
    needsReviewCount,
    finalizedCount,
    answerKeyConfigured: keySet,
    totalPoints: 50,
    meanScore: finalizedCount ? 15.2 : null,
    passRate: finalizedCount ? 88 : null,
  }) as Examination;

export const DEMO_EXAMS: Examination[] = [
  exam(1, 'IT 301', 'Midterm', '3-A', 42, 38, 4, 0, true, 'processing'),
  exam(2, 'IT 301', 'Midterm', '3-B', 40, 40, 0, 0, true),
  exam(3, 'CS 202', 'Midterm', '2-A', 38, 0, 0, 0, false),
  exam(4, 'IT 105', 'Midterm', '1-A', 45, 45, 0, 45, true, 'finalized'),
  exam(5, 'IT 105', 'Midterm', '1-B', 40, 40, 0, 40, true, 'finalized'),
  exam(6, 'IT 105', 'Midterm', '1-C', 40, 0, 0, 0, true),
];

export const DEMO_UPCOMING = [
  { key: 'u1', date: 'Oct 28, 2026', title: 'IT 301 Midterm', examType: 'Midterm', classes: 'BSIT 3-A, 3-B', className: 'BSIT 3-A, 3-B' },
  { key: 'u2', date: 'Oct 30, 2026', title: 'CS 202 Midterm', examType: 'Midterm', classes: 'BSCS 2-A', className: 'BSCS 2-A' },
  { key: 'u3', date: 'Nov 4, 2026', title: 'IT 105 Midterm', examType: 'Midterm', classes: 'BSIT 1-A, 1-B, 1-C', className: 'BSIT 1-A, 1-B, 1-C' },
];

export const DEMO_SUBJECT_OPTIONS: Option[] = [
  'IT 301 – Data Structures',
  'IT 305 – Web Systems',
  'CS 202 – Discrete Mathematics',
  'IT 105 – Intro to Computing',
].map((s) => ({ label: s, value: s }));

export const DEMO_PROGRAM_OPTIONS: Option[] = ['BSIT', 'BSCS', 'BSIS'].map((v) => ({ label: v, value: v }));
export const DEMO_SECTION_OPTIONS: Option[] = ['3-A · 42 students', '3-B · 40 students', '2-A · 38 students', '1-A · 45 students'].map((s) => ({ label: s, value: s.split(' ')[0] }));
export const DEMO_PAPER_SIZE_OPTIONS: Option[] = ['Short 8.5×11', 'A4 8.27×11.7', 'Long 8.5×13', 'Legal 8.5×14'].map((v) => ({ label: v, value: v }));
export const DEMO_PAPER_TYPE_OPTIONS: Option[] = ['Bond 70gsm', 'Bond 80gsm', 'Newsprint', 'Book Paper'].map((v) => ({ label: v, value: v }));

export const DEMO_REQUEST_FORM = {
  examType: 'Midterm',
  examTitle: 'Midterm Examination – Set A',
  subject: 'IT 301 – Data Structures',
  program: 'BSIT',
  yearLevel: '3rd Year',
  section: '3-A',
  examDate: '2026-10-28',
  pages: '4',
  copies: '45',
  paperSize: 'Short 8.5×11',
  paperType: 'Bond 70gsm',
  printingSides: 'double_sided',
  layout: 'Portrait 1-up',
};

export const DEMO_HISTORY: PrintingRequest[] = DEMO_REQUESTS;
export const DEMO_HISTORY_EXAMS: Examination[] = DEMO_EXAMS;
export const DEMO_HISTORY_STATS = { requests: 14, cost: 2416, examsChecked: 6, papersChecked: 245 };

export const DEMO_RESULTS_EXAM = {
  subject: 'IT 301', title: 'Midterm', program: 'BSIT', section: '3-A', examDate: '2026-10-28', status: 'draft',
  questionCount: 50, defaultPoints: 1, totalPoints: 50, studentCount: 42, paperCount: 38,
  needsReviewCount: 4, finalizedCount: 0, answerKeyConfigured: true, passingScore: 30, choices: ['A', 'B', 'C', 'D'],
};

export const DEMO_CLASS_STUDENTS: Student[] = [
  { id: 's1', studentNumber: '2023-01102', name: 'Aquino, Bea S.' },
  { id: 's2', studentNumber: '2023-01458', name: 'Dela Peña, Juan M.' },
  { id: 's3', studentNumber: '2023-01377', name: 'Fernandez, Lia T.' },
  { id: 's4', studentNumber: '2023-01390', name: 'Gomez, Paolo D.' },
] as Student[];

export const DEMO_CLASS_RESULTS: ClassResults = {
  examination: { id: 'e1', title: 'Midterm', subject: 'IT 301', section: '3-A', totalPoints: 50 },
  summary: {
    totalStudents: 42, totalChecked: 38, needsReview: 4, finalized: 0, average: 36.4, highest: 49, lowest: 18,
    distribution: [
      { range: '<20', count: 1 }, { range: '20s', count: 2 }, { range: '25+', count: 5 }, { range: '30s', count: 9 },
      { range: '35+', count: 11 }, { range: '40s', count: 8 }, { range: '45+', count: 5 }, { range: '50', count: 1 },
    ],
  },
  results: [
    { paperId: 'p1', studentNumber: '2023-01102', studentName: 'Aquino, Bea S.', correctCount: 49, incorrectCount: 1, unansweredCount: 0, score: 49, totalPoints: 50, percentage: 98, reviewStatus: 'finalized', checkedAt: '2026-10-28T10:00:00Z' },
    { paperId: 'p2', studentNumber: '2023-01458', studentName: 'Dela Peña, Juan M.', correctCount: 42, incorrectCount: 8, unansweredCount: 0, score: 42, totalPoints: 50, percentage: 84, reviewStatus: 'finalized', checkedAt: '2026-10-28T10:00:00Z', overrides: 1 },
    { paperId: 'p3', studentNumber: '2023-01377', studentName: 'Fernandez, Lia T.', correctCount: 27, incorrectCount: 23, unansweredCount: 0, score: 27, totalPoints: 50, percentage: 54, reviewStatus: 'needs_review', checkedAt: '2026-10-28T10:00:00Z' },
  ],
};

export const DEMO_ITEM_ANALYSIS = [
  { item: 7, correct: 95, difficulty: 'Easy', note: '—' },
  { item: 23, correct: 21, difficulty: 'Difficult', note: 'Review topic' },
  { item: 31, correct: 12, difficulty: 'Difficult', note: 'Check key' },
  { item: 44, correct: 48, difficulty: 'Average', note: '—' },
];

export const DEMO_ASSIGNMENTS = [
  { subject: 'IT 301 · Data Structures', classes: 'BSIT 3-A, 3-B', students: 82, term: '1st Sem 2026–27' },
  { subject: 'CS 202 · Discrete Mathematics', classes: 'BSCS 2-A', students: 38, term: '1st Sem 2026–27' },
  { subject: 'IT 105 · Intro to Computing', classes: 'BSIT 1-A, 1-B, 1-C', students: 125, term: '1st Sem 2026–27' },
];

const MINIMAL_PDF = (title: string, pages: number) =>
  `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}]/Count ${pages}>>endobj\n${Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj`).join('\n')}\ntrailer<</Root 1 0 R>>\n%%EOF ${title}`;

/** Generates a real small PDF as a picked file so uploads/estimates work in preview. */
export async function samplePdfFile(name: string, pages: number, fakeSize = 0): Promise<PickedFile | null> {
  const content = MINIMAL_PDF(name, pages);
  try {
    if (Platform.OS === 'web') {
      const file = new window.File([content], name, { type: 'application/pdf' });
      return { name, uri: URL.createObjectURL(file), mimeType: 'application/pdf', size: file.size, file };
    }
    const f = new File(Paths.cache, name);
    f.write(content);
    return { name, uri: f.uri, mimeType: 'application/pdf', size: f.size ?? 0 };
  } catch {
    return null;
  }
}
