import { api } from './api';
import { unwrap } from './resource';
import type {
  AppNotification,
  AuditLog,
  AuditTrail,
  AuditTrailRow,
  DashboardData,
  DemandForecast,
  Paginated,
  PrintingReport,
  SystemSetting,
} from './types';

export const notificationService = {
  async list(params: { page?: number; unread?: boolean } = {}): Promise<Paginated<AppNotification>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.unread) query.unread = 1;
    const { data } = await api.get<Paginated<AppNotification>>('/notifications', { params: query });
    return data;
  },

  async unreadCount(): Promise<number> {
    const { data } = await api.get<{ data: { count: number } }>('/notifications/unread-count');
    return unwrap(data).count;
  },

  async markRead(id: string) {
    await api.patch(`/notifications/${id}/read`);
  },

  async markAllRead() {
    await api.post('/notifications/read-all');
  },
};

export const dashboardService = {
  async get(): Promise<DashboardData> {
    const { data } = await api.get<{ data: DashboardData }>('/dashboard');
    return unwrap(data);
  },
};

export type DateRange = { from?: string; to?: string };

export const reportService = {
  async printing(range: DateRange = {}): Promise<PrintingReport> {
    const { data } = await api.get<{ data: PrintingReport }>('/reports/printing', { params: range });
    return unwrap(data);
  },

  printingExportPath(range: DateRange = {}) {
    const params = new URLSearchParams(Object.entries(range).filter(([, v]) => !!v) as [string, string][]);
    const qs = params.toString();
    return `/reports/printing/export${qs ? `?${qs}` : ''}`;
  },

  async demandForecast(months = 3): Promise<DemandForecast> {
    const { data } = await api.get<{ data: DemandForecast }>('/reports/demand-forecast', { params: { months } });
    return unwrap(data);
  },
};

export const auditLogService = {
  async list(params: { page?: number; perPage?: number; action?: string; search?: string; from?: string; to?: string } = {}): Promise<Paginated<AuditLog>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.perPage) query.per_page = params.perPage;
    if (params.action) query.action = params.action;
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    if (params.search?.trim()) query.search = params.search.trim();
    const { data } = await api.get<Paginated<AuditLog>>('/audit-logs', { params: query });
    return data;
  },

  async trail(code: string): Promise<AuditTrail> {
    const { data } = await api.get<{ data: AuditTrail }>('/audit-logs/trail', { params: { code } });
    return data.data;
  },

  async trailList(params: { page?: number; perPage?: number } = {}): Promise<Paginated<AuditTrailRow>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.perPage) query.per_page = params.perPage;
    const { data } = await api.get<Paginated<AuditTrailRow>>('/audit-logs/trail', { params: query });
    return data;
  },
};

export const settingsService = {
  async list(): Promise<SystemSetting[]> {
    const { data } = await api.get<{ data: SystemSetting[] }>('/settings');
    return unwrap(data);
  },

  async save(values: Record<string, string>) {
    const { data } = await api.put('/settings', { settings: values });
    return data;
  },
};
