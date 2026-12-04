import { api } from './api';
import { flatten, flattenPage } from './resource';
import type { ManagedUser, Paginated, Resource, Role, UserAttributes } from './types';

export type UserInput = {
  name: string;
  email: string;
  role: Role;
  password?: string;
  employeeId?: string;
  department?: string;
  phone?: string;
  isActive?: boolean;
};

function payload(input: Partial<UserInput>) {
  const attributes = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== ''));
  return { data: { type: 'user', attributes } };
}

export const userService = {
  async list(params: { page?: number; perPage?: number; role?: Role; name?: string; isActive?: boolean } = {}): Promise<Paginated<ManagedUser>> {
    const query: Record<string, string | number> = {};
    if (params.page) query.page = params.page;
    if (params.perPage) query.per_page = params.perPage;
    if (params.role) query.role = params.role;
    if (params.name?.trim()) query.name = params.name.trim();
    if (params.isActive !== undefined) query.isActive = params.isActive ? 1 : 0;

    const { data } = await api.get<{ data: Resource<UserAttributes>[]; meta: Paginated<unknown>['meta'] }>('/users', {
      params: query,
    });
    return flattenPage(data);
  },

  async show(id: string): Promise<ManagedUser> {
    const { data } = await api.get<{ data: Resource<UserAttributes> }>(`/users/${id}`);
    return flatten(data.data);
  },

  async create(input: UserInput): Promise<ManagedUser> {
    const { data } = await api.post<{ data: Resource<UserAttributes> }>('/users', payload(input));
    return flatten(data.data);
  },

  async update(id: string, input: Partial<UserInput>): Promise<ManagedUser> {
    const { data } = await api.patch<{ data: Resource<UserAttributes> }>(`/users/${id}`, payload(input));
    return flatten(data.data);
  },

  async setActive(id: string, isActive: boolean): Promise<ManagedUser> {
    return userService.update(id, { isActive });
  },

  async remove(id: string) {
    await api.delete(`/users/${id}`);
  },
};
