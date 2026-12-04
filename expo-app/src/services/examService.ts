import { api, postForm } from './api';
import { appendFile, flatten, flattenPage, unwrap } from './resource';
import type {
  AnswerKeyItem,
  ClassResults,
  Examination,
  ExaminationAttributes,
  ExamSection,
  Paginated,
  PickedFile,
  RecognizedAnswer,
  Resource,
  Student,
  StudentAttributes,
  StudentPaper,
  StudentPaperAttributes,
} from './types';

type Page<A> = { data: Resource<A>[]; meta: Paginated<unknown>['meta'] };

export type ParsedAnswerKey = {
  fileName: string;
  sections: { title: string; type: ExamSection['type']; items: number; points: number; from: number; to: number }[];
  /** True/False answers come back as "T" / "F". */
  items: { questionNumber: number; type: ExamSection['type']; answer: string }[];
  passingPercentage: number | null;
};

export type ExaminationInput = {
  title: string;
  subject: string;
  examType: string;
  program: string;
  yearLevel: string;
  section: string;
  examDate: string;
  questionCount: number;
  choices: string[];
  sections?: ExamSection[];
  defaultPoints: number;
  examPrintingRequestId?: string;
  passingScore?: number;
  answerFormat?: 'letters' | 'true_false';
};

export const examService = {
  async list(params: { page?: number; search?: string } = {}): Promise<Paginated<Examination>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.search?.trim()) query.search = params.search.trim();
    const { data } = await api.get<Page<ExaminationAttributes>>('/examinations', { params: query });
    return flattenPage(data);
  },

  async show(id: string): Promise<Examination> {
    const { data } = await api.get<{ data: Resource<ExaminationAttributes> }>(`/examinations/${id}`);
    return flatten(data.data);
  },

  async create(input: ExaminationInput): Promise<Examination> {
    const { data } = await api.post<{ data: Resource<ExaminationAttributes> }>('/examinations', {
      data: { type: 'examination', attributes: input },
    });
    return flatten(data.data);
  },

  async update(id: string, input: Partial<ExaminationInput>): Promise<Examination> {
    const { data } = await api.patch<{ data: Resource<ExaminationAttributes> }>(`/examinations/${id}`, {
      data: { type: 'examination', attributes: input },
    });
    return flatten(data.data);
  },

  async remove(id: string) {
    await api.delete(`/examinations/${id}`);
  },

  async getAnswerKey(id: string): Promise<AnswerKeyItem[]> {
    const { data } = await api.get<{ data: { items: AnswerKeyItem[] } }>(`/examinations/${id}/answer-key`);
    return unwrap(data).items ?? [];
  },

  async saveAnswerKey(id: string, items: AnswerKeyItem[]) {
    const { data } = await api.put(`/examinations/${id}/answer-key`, { items });
    return data;
  },

  answerSheetPath(id: string) {
    return `/examinations/${id}/answer-sheet`;
  },

  async listStudents(id: string, { perPage, ...params }: { page?: number; search?: string; perPage?: number } = {}): Promise<Paginated<Student>> {
    const { data } = await api.get<Page<StudentAttributes>>(`/examinations/${id}/students`, { params: { ...params, per_page: perPage } });
    return flattenPage(data);
  },

  async addStudent(id: string, input: { studentNumber: string; name: string }): Promise<Student> {
    const { data } = await api.post<{ data: Resource<StudentAttributes> }>(`/examinations/${id}/students`, {
      data: { type: 'student', attributes: input },
    });
    return flatten(data.data);
  },

  /** Read an answer key file (or a printing request's attached key) into sections + answers. */
  async parseAnswerKey(source: { file: PickedFile } | { examPrintingRequestId: string }): Promise<ParsedAnswerKey> {
    const form = new FormData();
    if ('file' in source) await appendFile(form, 'file', source.file);
    else form.append('examPrintingRequestId', source.examPrintingRequestId);
    const { data } = await postForm<{ data: ParsedAnswerKey }>('/examinations/parse-answer-key', form);
    return data.data;
  },

  async importStudents(id: string, csv: PickedFile) {
    const form = new FormData();
    await appendFile(form, 'file', csv);
    const { data } = await postForm(`/examinations/${id}/students/import`, form);
    return data;
  },

  async removeStudent(examId: string, studentId: string) {
    await api.delete(`/examinations/${examId}/students/${studentId}`);
  },

  async listPapers(id: string, params: { page?: number; status?: string; perPage?: number } = {}): Promise<Paginated<StudentPaper>> {
    const { data } = await api.get<Page<StudentPaperAttributes>>(`/examinations/${id}/papers`, { params });
    return flattenPage(data);
  },

  /** Upload a scanned answer sheet; the API queues OMR processing. Student is optional — the detector auto-matches by ID. Pass several page files for a multi-page paper. `onProgress` gets 0..1 of bytes uploaded. */
  async uploadPaper(examId: string, studentId: string | null, file: PickedFile | PickedFile[], onProgress?: (ratio: number) => void): Promise<StudentPaper> {
    const form = new FormData();
    if (studentId) form.append('student_id', studentId);
    const files = Array.isArray(file) ? file : [file];
    if (files.length === 1) {
      await appendFile(form, 'file', files[0]);
    } else {
      for (const page of files) await appendFile(form, 'files[]', page);
    }
    if (files.some((f) => f.corners)) {
      form.append('corners', JSON.stringify(files.map((f) => f.corners ?? null)));
    }
    const { data } = await postForm<{ data: Resource<StudentPaperAttributes> }>(`/examinations/${examId}/papers`, form, onProgress);
    return flatten(data.data);
  },

  async results(id: string): Promise<ClassResults> {
    const { data } = await api.get<{ data: ClassResults }>(`/examinations/${id}/results`);
    return unwrap(data);
  },

  resultsExportPath(id: string) {
    return `/examinations/${id}/results/export`;
  },
};

export const paperService = {
  async show(id: string): Promise<StudentPaper> {
    const { data } = await api.get<{ data: Resource<StudentPaperAttributes> }>(`/student-exam-papers/${id}`, {
      params: { include: 'answers,result,history' },
    });
    return flatten(data.data);
  },

  imagePath(id: string, page?: number) {
    return `/student-exam-papers/${id}/image${page ? `?page=${page}` : ''}`;
  },

  async reprocess(id: string) {
    const { data } = await api.post(`/student-exam-papers/${id}/process`);
    return data;
  },

  /** Assign (or reassign) a paper to a roster student. */
  async assign(id: string, studentId: string): Promise<StudentPaper> {
    const { data } = await api.patch<{ data: Resource<StudentPaperAttributes> }>(`/student-exam-papers/${id}`, { student_id: studentId });
    return flatten(data.data);
  },

  async correctAnswers(
    id: string,
    answers: { questionNumber: number; selectedAnswer: string | null }[],
    reason: string,
  ): Promise<RecognizedAnswer[]> {
    const { data } = await api.patch<{ data: RecognizedAnswer[] }>(`/student-exam-papers/${id}/answers`, {
      answers,
      reason,
    });
    return unwrap(data);
  },

  async saveDraft(id: string) {
    const { data } = await api.post(`/student-exam-papers/${id}/save-draft`);
    return data;
  },

  async finalize(id: string, reason?: string) {
    const { data } = await api.post(`/student-exam-papers/${id}/finalize`, { reason });
    return data;
  },

  async remove(id: string) {
    await api.delete(`/student-exam-papers/${id}`);
  },
};
