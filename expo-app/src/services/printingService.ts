import { api } from './api';
import { flatten, flattenPage } from './resource';
import type {
  JobStatus,
  Paginated,
  PrintingIssue,
  PrintingIssueAttributes,
  PrintingJob,
  PrintingJobAttributes,
  PrintRate,
  PrintRateAttributes,
  Resource,
} from './types';

type Page<A> = { data: Resource<A>[]; meta: Paginated<unknown>['meta'] };

export type PrintRateInput = Omit<PrintRateAttributes, 'createdAt'>;

export const printRateService = {
  async list(params: { page?: number; active?: boolean; perPage?: number } = {}): Promise<Paginated<PrintRate>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.perPage) query.perPage = params.perPage;
    if (params.active !== undefined) query.active = params.active ? 1 : 0;
    const { data } = await api.get<Page<PrintRateAttributes>>('/print-rates', { params: query });
    return flattenPage(data);
  },

  async create(input: PrintRateInput): Promise<PrintRate> {
    const { data } = await api.post<{ data: Resource<PrintRateAttributes> }>('/print-rates', {
      data: { type: 'print-rate', attributes: input },
    });
    return flatten(data.data);
  },

  async update(id: string, input: Partial<PrintRateInput>): Promise<PrintRate> {
    const { data } = await api.patch<{ data: Resource<PrintRateAttributes> }>(`/print-rates/${id}`, {
      data: { type: 'print-rate', attributes: input },
    });
    return flatten(data.data);
  },

  async remove(id: string) {
    await api.delete(`/print-rates/${id}`);
  },
};

export const printingJobService = {
  async list(params: { page?: number; status?: string; search?: string } = {}): Promise<Paginated<PrintingJob>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.status) query.status = params.status;
    if (params.search?.trim()) query.search = params.search.trim();
    const { data } = await api.get<Page<PrintingJobAttributes>>('/printing-jobs', { params: query });
    return flattenPage(data);
  },

  async show(id: string): Promise<PrintingJob> {
    const { data } = await api.get<{ data: Resource<PrintingJobAttributes> }>(`/printing-jobs/${id}`, {
      params: { include: 'issues' },
    });
    return flatten(data.data);
  },

  async updateStatus(id: string, status: Exclude<JobStatus, 'queued' | 'released'>, notes?: string) {
    const { data } = await api.post(`/printing-jobs/${id}/status`, { status, notes });
    return data;
  },

  async release(id: string, releasedTo: string, notes?: string) {
    const { data } = await api.post(`/printing-jobs/${id}/release`, { releasedTo, notes });
    return data;
  },

  async reportIssue(id: string, issueType: string, description: string) {
    const { data } = await api.post(`/printing-jobs/${id}/issues`, { issueType, description });
    return data;
  },

  async notifyFaculty(id: string, message: string) {
    const { data } = await api.post(`/printing-jobs/${id}/notify`, { message });
    return data;
  },
};

export const printingIssueService = {
  async list(params: { page?: number; status?: string } = {}): Promise<Paginated<PrintingIssue>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.status) query.status = params.status;
    const { data } = await api.get<Page<PrintingIssueAttributes>>('/printing-issues', { params: query });
    return flattenPage(data);
  },

  async resolve(id: string, resolution: string) {
    const { data } = await api.post(`/printing-issues/${id}/resolve`, { resolution });
    return data;
  },
};
