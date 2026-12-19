import type { AxiosRequestConfig } from 'axios';
import { apiDelete, apiGet, apiPatch, apiPost, http } from './http';
import type { DocumentBusinessType as BindingBusinessType, DocumentCategory } from './documents';
export type LocalDocumentBusinessType = BindingBusinessType | 'delivery';
type DocumentBusinessType = LocalDocumentBusinessType;

export interface LocalDocument {
  id: string;
  name: string;
  category: DocumentCategory;
  businessType: DocumentBusinessType;
  businessId: string;
  originalName: string;
  format: string;
  byteSize: number;
  version: number;
  previousVersionId: string | null;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  chunkCount: number;
  parseAttempts: number;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface DocumentEvidence {
  chunkId: string;
  documentId: string;
  name: string;
  category: DocumentCategory;
  businessType: DocumentBusinessType;
  businessId: string;
  version: number;
  ordinal: number;
  locator: string;
  text: string;
  score: number;
}
export interface DocumentFilters {
  businessType?: DocumentBusinessType;
  businessId?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  q?: string;
}
export interface DocumentPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LocalDocumentPreviewAuthorization {
  token: string;
  expiresAt: string;
  sdkUrl: string;
  document: {
    id: string;
    name: string;
    originalName: string;
    version: number;
    byteSize: number;
    extension: string;
    delivery: 'sdk' | 'image';
    mimeType: string;
  };
}

export const localDocumentsApi = {
  previewAuthorization: (row: LocalDocument, signal?: AbortSignal) =>
    apiPost<LocalDocumentPreviewAuthorization>(
      `/documents/local/${row.id}/preview-authorization`,
      { businessType: row.businessType, businessId: row.businessId, version: row.version },
      { silent: true, signal },
    ),
  previewFile: async (id: string, token: string, signal?: AbortSignal) => {
    const response = await http.get<Blob>(`/documents/local/${id}/preview`, {
      responseType: 'blob',
      signal,
      silent: true,
      headers: { 'X-Document-Preview-Token': token },
    });
    return response.data;
  },
  get: (id: string) => apiGet<LocalDocument>('/documents/local/' + id),
  list: (params: DocumentFilters, config?: AxiosRequestConfig) =>
    apiGet<DocumentPage<LocalDocument>>('/documents/local', { ...config, params }),
  search: (params: DocumentFilters) =>
    apiGet<DocumentPage<DocumentEvidence> & { elapsedMs: number }>('/documents/local/search', {
      params,
    }),
  upload: (form: FormData) =>
    apiPost<LocalDocument>('/documents/local', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  retry: (id: string) => apiPost<LocalDocument>(`/documents/local/${id}/reindex`),
  update: (row: LocalDocument, name: string, category: string) =>
    apiPatch<LocalDocument>(`/documents/local/${row.id}`, {
      expectedUpdatedAt: row.updatedAt,
      name,
      category,
    }),
  remove: (id: string) => apiDelete(`/documents/local/${id}`),
  chunks: (id: string, page = 1) =>
    apiGet<
      DocumentPage<{ id: string; ordinal: number; locator: string; text: string }> & {
        document: LocalDocument;
      }
    >(`/documents/local/${id}/chunks`, { params: { page, pageSize: 20 } }),
  collaborationFile: async (id: string) => {
    const response = await http.get<Blob>(`/documents/local/${id}/collaboration-file`, {
      responseType: 'blob',
    });
    return response.data;
  },
  file: async (id: string) => {
    const response = await http.get<Blob>(`/documents/local/${id}/download`, {
      responseType: 'blob',
    });
    return response.data;
  },
  async download(row: LocalDocument) {
    const blob = await localDocumentsApi.file(row.id);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = row.originalName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
