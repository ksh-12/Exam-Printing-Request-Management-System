import { api, postForm } from './api';
import { appendFile } from './resource';
import { tokenStorage } from './tokenStorage';
import type { ApiEnvelope, AuthUser, Authorization, PickedFile } from './types';

type AuthPayload = { user: AuthUser; authorization: Authorization };

export type RegisterInput = {
  name: string;
  email: string;
  password: string;
  password_confirmation: string;
};

export type ProfileInput = {
  name: string;
  email: string;
  employee_id?: string;
  department?: string;
  phone?: string;
};

export const authService = {
  async login(email: string, password: string): Promise<AuthUser> {
    const { data } = await api.post<ApiEnvelope<AuthPayload>>('/auth/login', { email, password });
    await tokenStorage.set(data.data.authorization.access_token);
    return data.data.user;
  },

  async register(input: RegisterInput): Promise<AuthUser> {
    const { data } = await api.post<ApiEnvelope<AuthPayload>>('/auth/register', input);
    await tokenStorage.set(data.data.authorization.access_token);
    return data.data.user;
  },

  async me(): Promise<AuthUser> {
    const { data } = await api.get<ApiEnvelope<AuthUser>>('/auth/me');
    return data.data;
  },

  async logout(): Promise<void> {
    try {
      await api.post('/auth/logout');
    } finally {
      await tokenStorage.clear();
    }
  },

  async forgotPassword(email: string): Promise<string> {
    const { data } = await api.post<ApiEnvelope<null>>('/auth/forgot-password', { email });
    return data.message;
  },

  async resetPassword(input: { email: string; token: string; password: string; password_confirmation: string }) {
    const { data } = await api.post<ApiEnvelope<null>>('/auth/reset-password', input);
    return data.message;
  },

  async updateProfile(input: ProfileInput): Promise<AuthUser> {
    const { data } = await api.patch<ApiEnvelope<AuthUser>>('/auth/profile', input);
    return data.data;
  },

  async uploadAvatar(file: PickedFile): Promise<AuthUser> {
    const form = new FormData();
    await appendFile(form, 'avatar', file);
    const { data } = await postForm<ApiEnvelope<AuthUser>>('/auth/avatar', form);
    return data.data;
  },

  async removeAvatar(): Promise<AuthUser> {
    const { data } = await api.delete<ApiEnvelope<AuthUser>>('/auth/avatar');
    return data.data;
  },

  /** API path of a user's profile photo (fetch with protectedImageUri). */
  avatarPath(userId: number, version: string) {
    return `/auth/avatar/${userId}?v=${version}`;
  },

  async changePassword(input: { current_password: string; password: string; password_confirmation: string }) {
    const { data } = await api.put<ApiEnvelope<null>>('/auth/password', input);
    return data.message;
  },
};
