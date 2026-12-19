import { requestFailureMessage } from '@/utils/user-message';
import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { MessagePlugin } from 'tdesign-vue-next';
import type { ApiErrorResponse, ApiResponse, AuthTokenData } from '@doccrm/shared';
import { tokenHolder } from './token';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly status: number,
    readonly traceId?: string,
  ) {
    super(requestFailureMessage(message, status));
    this.name = 'ApiError';
  }
}

export const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

const refreshClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let refreshPromise: Promise<AuthTokenData> | null = null;

async function refreshAccessToken(): Promise<AuthTokenData> {
  if (!refreshPromise) {
    refreshPromise = refreshClient
      .post<ApiResponse<AuthTokenData>>('/auth/refresh')
      .then((response) => {
        if (response.data.code !== 0) {
          throw new ApiError(
            response.data.message,
            response.data.code,
            response.status,
            response.data.traceId,
          );
        }

        return response.data.data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

function toApiError(error: AxiosError<ApiErrorResponse>): ApiError {
  const body = error.response?.data;
  const status = error.response?.status ?? 0;
  if (import.meta.env.DEV)
    console.error('CRM API request failed', {
      method: error.config?.method,
      url: error.config?.url,
      status,
      message: body?.message,
      traceId: body?.traceId,
    });

  return new ApiError(
    body?.message || (status === 0 ? '网络连接失败，请检查后端服务是否启动' : '请求失败'),
    body?.code ?? 50000,
    status,
    body?.traceId,
  );
}

// Blob-backed error responses (downloads, collaboration files) still carry the standard JSON
// envelope; read it so the real Chinese business message survives instead of a generic "请求失败".
async function normalizeBlobError<T = unknown>(error: AxiosError<T>): Promise<AxiosError<T>> {
  const data = error.response?.data;
  if (!(data instanceof Blob)) return error;
  try {
    const text = await data.text();
    error.response!.data = (text ? (JSON.parse(text) as ApiErrorResponse) : undefined) as T;
  } catch {
    /* Non-JSON blob (raw file bytes on an unexpected path): keep the original error. */
  }
  return error;
}

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenHolder.get();

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

http.interceptors.response.use(
  (response) => {
    if (response.config.signal?.aborted) return Promise.reject(new axios.CanceledError());
    const body = response.data as ApiResponse<unknown> | undefined;

    if (body && typeof body.code === 'number' && body.code !== 0) {
      const error = new ApiError(body.message, body.code, response.status, body.traceId);

      if (!response.config.silent) {
        MessagePlugin.error(error.message);
      }

      return Promise.reject(error);
    }

    return response;
  },
  async (error: AxiosError<ApiErrorResponse>) => {
    if (axios.isCancel(error) || error.config?.signal?.aborted)
      return Promise.reject(new axios.CanceledError());
    if (error.response)
      error.response = (await normalizeBlobError<ApiErrorResponse>(error)).response!;
    const config = error.config as (InternalAxiosRequestConfig & AxiosRequestConfig) | undefined;
    if (config?.signal?.aborted) return Promise.reject(new axios.CanceledError());
    const status = error.response?.status;
    const code = error.response?.data?.code;

    const isAuthEndpoint =
      config?.url?.includes('/auth/login') || config?.url?.includes('/auth/refresh');
    const canRetry =
      status === 401 &&
      code === 40100 &&
      config &&
      !config._retry &&
      !config.skipAuthRefresh &&
      !isAuthEndpoint;

    if (canRetry) {
      config._retry = true;

      try {
        const refreshed = await refreshAccessToken();
        if (config.signal?.aborted) return Promise.reject(new axios.CanceledError());
        tokenHolder.set(refreshed.accessToken);
        config.headers.Authorization = `Bearer ${refreshed.accessToken}`;
        return http.request(config);
      } catch {
        if (config.signal?.aborted) return Promise.reject(new axios.CanceledError());
        tokenHolder.clear();

        if (window.location.pathname !== '/login') {
          window.location.assign('/login');
        }

        return Promise.reject(new ApiError('登录状态已失效，请重新登录', 40100, 401));
      }
    }

    const apiError = toApiError(error);

    if (!config?.silent) {
      MessagePlugin.error(apiError.message);
    }

    return Promise.reject(apiError);
  },
);

export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.get<ApiResponse<T>>(url, config);
  return response.data.data;
}

export async function apiPatch<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await http.patch<ApiResponse<T>>(url, body, config);
  return response.data.data;
}

export async function apiPut<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await http.put<ApiResponse<T>>(url, body, config);
  return response.data.data;
}

export async function apiDelete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await http.delete<ApiResponse<T>>(url, config);
  return response.data.data;
}

export async function apiPost<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await http.post<ApiResponse<T>>(url, body, config);
  return response.data.data;
}
