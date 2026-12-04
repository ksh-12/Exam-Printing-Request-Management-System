import type { Option } from '@/components/ui';

export const EXAM_TYPES: Option[] = [
  { label: 'Prelim', value: 'Prelim' },
  { label: 'Midterm', value: 'Midterm' },
  { label: 'Semi-final', value: 'Semi-final' },
  { label: 'Final', value: 'Final' },
];

export const PRINTING_MODES: Option[] = [
  { label: 'Black and White', value: 'Black and White' },
  { label: 'Colored', value: 'Colored' },
];

export const PRINTING_SIDES: Option[] = [
  { label: 'Single-Sided', value: 'single_sided' },
  { label: 'Double-Sided', value: 'double_sided' },
];

export const PAGE_ORIENTATIONS: Option[] = [
  { label: 'Portrait', value: 'Portrait' },
  { label: 'Landscape', value: 'Landscape' },
];

export const YEAR_LEVELS: Option[] = [
  { label: '1st Year', value: '1st Year' },
  { label: '2nd Year', value: '2nd Year' },
  { label: '3rd Year', value: '3rd Year' },
  { label: '4th Year', value: '4th Year' },
];

/* ------------- Faculty teaching assignment (real data) ------------------- */

/** Subjects taught by the faculty — base options for the Subject dropdowns. */
export const ASSIGNED_SUBJECTS: Option[] = [
  'ITE 212 - Object Oriented Programming (OOP)',
  'ITP 314 - System Integration & Architecture (SIA)',
  'ITE 311 - Web System and Technologies 2 (WST2)',
].map((s) => ({ label: s, value: s }));

/** Classes assigned to the faculty; sections are derived per year level. */
export const ASSIGNED_CLASSES: { program: string; yearLevel: string; section: string }[] = [
  { program: 'BSIT', yearLevel: '2nd Year', section: '2-F1' },
  { program: 'BSIT', yearLevel: '3rd Year', section: '3-F1' },
  { program: 'BSIT', yearLevel: '3rd Year', section: '3-F2' },
  { program: 'BSIT', yearLevel: '3rd Year', section: '3-F3' },
];

export const ASSIGNED_PROGRAMS: Option[] = [...new Set(ASSIGNED_CLASSES.map((c) => c.program))].map((p) => ({ label: p, value: p }));
export const ASSIGNED_YEAR_LEVELS: Option[] = [...new Set(ASSIGNED_CLASSES.map((c) => c.yearLevel))].map((y) => ({ label: y, value: y }));

/** Sections available per year level (from the assignment above). */
export const SECTIONS_BY_YEAR: Record<string, string[]> = ASSIGNED_CLASSES.reduce<Record<string, string[]>>((map, c) => {
  map[c.yearLevel] = [...(map[c.yearLevel] ?? []), c.section];
  return map;
}, {});

export const PRICING_UNITS: Option[] = [
  { label: 'Per page (impression)', value: 'per_page' },
  { label: 'Per sheet of paper', value: 'per_sheet' },
];

export const ISSUE_TYPES: Option[] = [
  { label: 'Paper jam', value: 'paper_jam' },
  { label: 'Out of ink/toner', value: 'out_of_ink' },
  { label: 'Out of paper', value: 'out_of_paper' },
  { label: 'Machine failure', value: 'machine_failure' },
  { label: 'File problem', value: 'file_problem' },
  { label: 'Other', value: 'other' },
];

export const ANSWER_CHOICES = ['A', 'B', 'C', 'D'];

export const REQUEST_STATUS_FILTERS: Option[] = [
  { label: 'All', value: '' },
  { label: 'Draft', value: 'draft' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Under Review', value: 'under_review' },
  { label: 'Revision Required', value: 'revision_required' },
  { label: 'Recommended', value: 'recommended_for_approval' },
  { label: 'Approved', value: 'approved' },
  { label: 'Queued / Printing', value: 'queued,printing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Released', value: 'released' },
  { label: 'Rejected', value: 'rejected' },
];

export const JOB_STATUS_FILTERS: Option[] = [
  { label: 'Active', value: 'queued,printing,on_hold' },
  { label: 'Queued', value: 'queued' },
  { label: 'Printing', value: 'printing' },
  { label: 'On Hold', value: 'on_hold' },
  { label: 'Completed', value: 'completed' },
  { label: 'Released', value: 'released' },
  { label: 'All', value: '' },
];

/** Ordered main workflow used by the request tracking timeline. */
export const REQUEST_WORKFLOW = [
  'draft',
  'submitted',
  'under_review',
  'recommended_for_approval',
  'approved',
  'queued',
  'printing',
  'completed',
  'released',
] as const;
