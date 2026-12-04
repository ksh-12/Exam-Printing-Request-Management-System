import { api } from './api';
import { flatten, flattenPage } from './resource';
import type {
  Liquidation,
  LiquidationAttributes,
  LiquidationSummary,
  Paginated,
  Resource,
} from './types';

type Page<A> = { data: Resource<A>[]; meta: Paginated<unknown>['meta'] };

export type LiquidationEntryAttributes = {
  id: string;
  liquidationId: string;
  liquidationNumber: string | null;
  requestNumber: string | null;
  subject: string | null;
  paidBy: string | null;
  type: 'collection' | 'expense';
  amount: string;
  paymentMethod: string | null;
  category: string | null;
  referenceNo: string | null;
  description: string | null;
  entryDate: string | null;
  createdAt: string;
};

export type LiquidationEntryRow = { id: string } & Omit<LiquidationEntryAttributes, 'id'>;

export type EntryInput = {
  type: 'collection' | 'expense';
  amount: number | string;
  paymentMethod?: string | null;
  category?: string | null;
  referenceNo?: string | null;
  description?: string | null;
  entryDate?: string | null;
};

function flattenEntry(resource: Resource<LiquidationEntryAttributes>): LiquidationEntryRow {
  return { ...resource.attributes, id: resource.id };
}

export const liquidationService = {
  async list(params: { page?: number; perPage?: number; status?: string; period?: string; search?: string } = {}): Promise<Paginated<Liquidation>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.perPage) query.perPage = params.perPage;
    if (params.status) query.status = params.status;
    if (params.period) query.period = params.period;
    if (params.search) query.search = params.search;
    const { data } = await api.get<Page<LiquidationAttributes>>('/liquidations', { params: query });
    return flattenPage(data);
  },

  async entries(params: { page?: number; perPage?: number; type: 'collection' | 'expense'; search?: string }): Promise<Paginated<LiquidationEntryRow>> {
    const query: Record<string, string | number> = { type: params.type };
    if (params.page) query.page = params.page;
    if (params.perPage) query.perPage = params.perPage;
    if (params.search) query.search = params.search;
    const { data } = await api.get<Page<LiquidationEntryAttributes>>('/liquidations/entries', { params: query });
    return { data: data.data.map(flattenEntry), meta: data.meta };
  },

  async summary(): Promise<LiquidationSummary> {
    const { data } = await api.get<{ data: LiquidationSummary }>('/liquidations/summary');
    return data.data;
  },

  async show(id: string): Promise<Liquidation> {
    const { data } = await api.get<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}`);
    return flatten(data.data);
  },

  async create(input: { requestId: string; remarks?: string | null }): Promise<Liquidation> {
    const { data } = await api.post<{ data: Resource<LiquidationAttributes> }>('/liquidations', input);
    return flatten(data.data);
  },

  async update(id: string, input: { remarks?: string | null }): Promise<Liquidation> {
    const { data } = await api.patch<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}`, input);
    return flatten(data.data);
  },

  async remove(id: string) {
    await api.delete(`/liquidations/${id}`);
  },

  async addEntry(id: string, input: EntryInput): Promise<Liquidation> {
    const { data } = await api.post<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}/entries`, input);
    return flatten(data.data);
  },

  async removeEntry(id: string, entryId: string): Promise<Liquidation> {
    const { data } = await api.delete<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}/entries/${entryId}`);
    return flatten(data.data);
  },

  async submit(id: string): Promise<Liquidation> {
    const { data } = await api.post<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}/submit`);
    return flatten(data.data);
  },

  async approve(id: string): Promise<Liquidation> {
    const { data } = await api.post<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}/approve`);
    return flatten(data.data);
  },

  async sendBack(id: string, reason: string): Promise<Liquidation> {
    const { data } = await api.post<{ data: Resource<LiquidationAttributes> }>(`/liquidations/${id}/return`, { reason });
    return flatten(data.data);
  },
};
