import { api, postForm } from './api';
import { appendAttributes, appendFile, flatten, flattenPage, unwrap } from './resource';
import type {
  CostBreakdown,
  Paginated,
  PickedFile,
  PrintingRequest,
  PrintingRequestAttributes,
  Resource,
} from './types';

export type RequestListParams = {
  page?: number;
  perPage?: number;
  status?: string;
  subject?: string;
  examType?: string;
  sort?: string;
  archived?: boolean;
};

export type PrintingRequestInput = {
  examType: string;
  examTitle: string;
  subject: string;
  program: string;
  yearLevel: string;
  section: string;
  examDate: string;
  pages: number;
  copies: number;
  paperSize: string;
  paperType: string;
  printingMode: string;
  printingSides: string;
  layout: string;
  additionalInstructions?: string;
};

export type CostEstimateInput = Pick<
  PrintingRequestInput,
  'paperSize' | 'paperType' | 'printingMode' | 'printingSides' | 'pages' | 'copies'
>;

export type ReviewInput = {
  questionnaireComplete: boolean;
  answerKeyComplete: boolean;
  specificationsVerified: boolean;
  recommendation: 'recommend_approval' | 'recommend_rejection' | 'revision_required';
  remarks?: string;
};

const BASE = '/exam-printing-requests';

function buildForm(input: Partial<PrintingRequestInput>, files: { questionnaire?: PickedFile | null; answerKey?: PickedFile | null }) {
  const form = new FormData();
  appendAttributes(form, input as Record<string, unknown>, 'exam-printing-request');
  return (async () => {
    if (files.questionnaire) await appendFile(form, 'questionnaire', files.questionnaire);
    if (files.answerKey) await appendFile(form, 'answer_key', files.answerKey);
    return form;
  })();
}

export const printingRequestService = {
  async list(params: RequestListParams = {}): Promise<Paginated<PrintingRequest>> {
    const query: Record<string, string | number> = { sort: params.sort ?? '-createdAt', include: 'faculty' };
    if (params.page) query.page = params.page;
    if (params.perPage) query.per_page = params.perPage;
    if (params.status) query.status = params.status;
    if (params.archived) query.archived = 1;
    if (params.examType) query.examType = params.examType;
    if (params.subject?.trim()) query.subject = `*${params.subject.trim()}*`;

    const { data } = await api.get<{ data: Resource<PrintingRequestAttributes>[]; meta: Paginated<unknown>['meta'] }>(
      BASE,
      { params: query },
    );
    return flattenPage(data);
  },

  async show(id: string): Promise<PrintingRequest> {
    const { data } = await api.get<{ data: Resource<PrintingRequestAttributes> }>(`${BASE}/${id}`, {
      params: { include: 'faculty,files,history,reviews,approvals,job' },
    });
    return flatten(data.data);
  },

  async count(status?: string): Promise<number> {
    const result = await printingRequestService.list({ status });
    return result.meta.total;
  },

  async create(input: PrintingRequestInput, files: { questionnaire?: PickedFile | null; answerKey?: PickedFile | null }) {
    const form = await buildForm(input, files);
    const { data } = await postForm<{ data: Resource<PrintingRequestAttributes> }>(BASE, form);
    return flatten(data.data);
  },

  /** Multipart PATCH via method spoofing (PHP does not parse multipart PUT/PATCH bodies). */
  async update(
    id: string,
    input: Partial<PrintingRequestInput>,
    files: { questionnaire?: PickedFile | null; answerKey?: PickedFile | null },
    removals?: { removeQuestionnaire?: boolean; removeAnswerKey?: boolean },
  ) {
    const form = await buildForm(input, files);
    if (removals?.removeQuestionnaire) form.append('remove_questionnaire', '1');
    if (removals?.removeAnswerKey) form.append('remove_answer_key', '1');
    form.append('_method', 'PATCH');
    const { data } = await postForm<{ data: Resource<PrintingRequestAttributes> }>(`${BASE}/${id}`, form);
    return flatten(data.data);
  },

  async remove(id: string) {
    await api.delete(`${BASE}/${id}`);
  },

  async estimateCost(input: CostEstimateInput): Promise<CostBreakdown> {
    const { data } = await api.post<{ data: CostBreakdown }>('/print-cost-estimate', input);
    return unwrap(data);
  },

  async submit(id: string, remarks?: string) {
    const { data } = await api.post(`${BASE}/${id}/submit`, { remarks });
    return data;
  },

  /** Withdraw a still-pending submission back to draft for editing. */
  async archive(id: string) {
    await api.post(`${BASE}/${id}/archive`);
  },

  async unarchive(id: string) {
    await api.post(`${BASE}/${id}/unarchive`);
  },

  async withdraw(id: string, remarks?: string) {
    const { data } = await api.post(`${BASE}/${id}/withdraw`, { remarks });
    return data;
  },

  async startReview(id: string) {
    const { data } = await api.post(`${BASE}/${id}/start-review`);
    return data;
  },

  async review(id: string, input: ReviewInput) {
    const { data } = await api.post(`${BASE}/${id}/reviews`, input);
    return data;
  },

  /** Final decision. Allowed for Admin and authorized Staff. */
  async decide(id: string, decision: 'approved' | 'rejected', remarks?: string) {
    const { data } = await api.post(`${BASE}/${id}/decision`, { decision, remarks });
    return data;
  },

  fileDownloadPath(requestId: string, fileId: string) {
    return `${BASE}/${requestId}/files/${fileId}/download`;
  },
};
