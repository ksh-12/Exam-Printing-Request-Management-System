import axios, { AxiosError } from 'axios';
import { Platform } from 'react-native';

import { getApiUrl, loadSavedApiUrl } from '@/config/env';
import { invalidateApiCache } from './requestCache';
import { tokenStorage } from './tokenStorage';

/** Error entry as produced by the Laravel ApiResponses trait and Handler. */
export type ApiErrorItem = {
  status: number;
  message: string;
  source: string;
};

export class ApiError extends Error {
  status: number;
  errors: ApiErrorItem[];

  constructor(status: number, errors: ApiErrorItem[]) {
    super(errors[0]?.message ?? 'Request failed.');
    this.status = status;
    this.errors = errors;
  }

  /**
   * Validation messages keyed by field name. Sources such as
   * "data.attributes.examTitle" are also exposed under "examTitle".
   */
  fieldErrors(): Record<string, string> {
    return this.errors.reduce<Record<string, string>>((acc, item) => {
      if (!item.source) return acc;
      const short = item.source.split('.').pop() as string;
      if (!acc[item.source]) acc[item.source] = item.message;
      if (!acc[short]) acc[short] = item.message;
      return acc;
    }, {});
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function onUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export const api = axios.create({
  baseURL: getApiUrl(),
  timeout: 60000,
  headers: { Accept: 'application/json' },
});

api.interceptors.request.use(async (config) => {
  await loadSavedApiUrl();
  config.baseURL = getApiUrl();
  const token = await tokenStorage.get();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

async function blobErrorBody(data: unknown) {
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      return JSON.parse(await data.text());
    } catch {
      return null;
    }
  }
  return data;
}

api.interceptors.response.use(
  (response) => {
    // Any successful write invalidates the GET cache so lists/details
    // immediately reflect the change on the next render.
    if (response.config.method && response.config.method !== 'get') {
      invalidateApiCache();
    }
    return response;
  },
  async (error: AxiosError<{ errors?: ApiErrorItem[]; message?: string }>) => {
    if (!error.response) {
      return Promise.reject(
        new ApiError(0, [
          {
            status: 0,
            message: `Cannot reach the server at ${getApiUrl()}. Check that the Laravel API is running and reachable from this device.`,
            source: '',
          },
        ]),
      );
    }

    const { status } = error.response;
    const data = (await blobErrorBody(error.response.data)) as { errors?: ApiErrorItem[]; message?: string } | null;

    if (status === 401 && unauthorizedHandler && !error.config?.url?.includes('/auth/login')) {
      unauthorizedHandler();
    }

    const fallback =
      status === 404
        ? 'The requested resource or API endpoint was not found.'
        : status === 403
          ? 'You are not authorized to perform this action.'
          : 'Request failed.';

    const errors: ApiErrorItem[] = Array.isArray(data?.errors)
      ? data.errors
      : [{ status, message: data?.message ?? fallback, source: '' }];

    return Promise.reject(new ApiError(status, errors));
  },
);

/** POST multipart form data (file uploads). `onProgress` gets 0..1 of bytes sent. */
export function postForm<T>(url: string, form: FormData, onProgress?: (ratio: number) => void) {
  return api.post<T>(url, form, {
    headers: Platform.OS === 'web' ? {} : { 'Content-Type': 'multipart/form-data' },
    transformRequest: (body) => body,
    onUploadProgress: onProgress
      ? (e) => onProgress(e.total && e.total > 0 ? Math.min(1, e.loaded / e.total) : 0)
      : undefined,
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}
