import type { AxiosRequestConfig } from 'axios';
import type { LocalDocument } from './local-documents';
import { apiGet, apiPost, apiPatch } from './http';

export type DocumentBusinessType =
  'lead' | 'customer' | 'opportunity' | 'contract' | 'ticket' | 'delivery' | 'success';
export type DocumentCategory =
  | 'LEAD_INTERVIEW'
  | 'CUSTOMER_INTERVIEW'
  | 'DUE_DILIGENCE'
  | 'OPPORTUNITY_PROPOSAL'
  | 'TECHNICAL_SOLUTION'
  | 'MEETING_NOTES'
  | 'RISK_ASSESSMENT'
  | 'CONTRACT_DRAFT'
  | 'CONTRACT_AMENDMENT'
  | 'OTHER';

export interface BusinessDocumentBinding {
  id: string;
  businessType: DocumentBusinessType;
  businessId: string;
  docId: string;
  name: string;
  category: DocumentCategory;
  description: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  createdBy: string;
  archivedBy: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LocalDocumentImportSource {
  id: string;
  localDocumentVersionId: string;
  originalName: string;
  importMode: 'NEW' | 'REIMPORT_PREVIOUS';
  status: 'PENDING' | 'IMPORTING' | 'IMPORTED' | 'FAILED';
  importRequired: boolean;
}

export interface LocalDocumentBindingResult {
  binding: BusinessDocumentBinding;
  source: LocalDocumentImportSource;
  importRequired: boolean;
}

export interface JitwordStatus {
  status: string;
  ticketIssuanceEnabled: boolean;
  liveIntegrationVerified: boolean;
  missingEnvironmentVariables: string[];
  pending: string[];
  tenantKey?: string | null;
  providerKey?: string | null;
  editorUrl?: string;
  apiBaseUrl?: string;
  sdkUrl?: string;
}

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  LEAD_INTERVIEW: '线索访谈纪要',
  CUSTOMER_INTERVIEW: '客户访谈纪要',
  DUE_DILIGENCE: '客户尽调资料',
  OPPORTUNITY_PROPOSAL: '项目提案',
  TECHNICAL_SOLUTION: '技术方案',
  MEETING_NOTES: '会议纪要',
  RISK_ASSESSMENT: '风险评估',
  CONTRACT_DRAFT: '合同草稿',
  CONTRACT_AMENDMENT: '合同补充协议',
  OTHER: '其他文档',
};

export interface OnlineDocumentRow extends LocalDocument {
  isAttachment?: boolean;
  binding: BusinessDocumentBinding | null;
  source: LocalDocumentImportSource | null;
  permission: 'READ' | 'EDIT';
  onlineState: 'UPLOADED' | 'IMPORTING' | 'READY' | 'FAILED';
}

export const documentBindingsApi = {
  workspace: (
    businessType: DocumentBusinessType,
    businessId: string,
    config?: AxiosRequestConfig,
  ) =>
    apiGet<{ items: OnlineDocumentRow[]; total: number }>('/documents/bindings/workspace', {
      ...config,
      params: { businessType, businessId },
    }),
  startLocalDocumentImport: (bindingId: string, sourceId: string) =>
    apiPost<{ importAttemptId: string }>(
      '/documents/bindings/' + bindingId + '/source/' + sourceId + '/start',
    ),
  failLocalDocumentImport: (bindingId: string, sourceId: string, importAttemptId: string) =>
    apiPost(
      '/documents/bindings/' + bindingId + '/source/' + sourceId + '/fail',
      { importAttemptId },
      { silent: true },
    ),
  list: (businessType: DocumentBusinessType, businessId: string) =>
    apiGet<{ items: BusinessDocumentBinding[]; total: number }>('/documents/bindings', {
      params: { businessType, businessId },
    }),
  create: (body: {
    businessType: DocumentBusinessType;
    businessId: string;
    docId: string;
    name: string;
    category: DocumentCategory;
    description?: string;
  }) => apiPost<BusinessDocumentBinding>('/documents/bindings', body),
  createRemote: (body: {
    businessType: DocumentBusinessType;
    businessId: string;
    name: string;
    category: DocumentCategory;
    description?: string;
  }) => apiPost<BusinessDocumentBinding>('/documents/bindings/remote', body),
  createFromLocalDocument: (
    body: { localDocumentId: string; mode: 'NEW' | 'REIMPORT_PREVIOUS' },
    config?: AxiosRequestConfig,
  ) => apiPost<LocalDocumentBindingResult>('/documents/bindings/from-local-document', body, config),
  completeLocalDocumentImport: (bindingId: string, sourceId: string, importAttemptId: string) =>
    apiPost<{ sourceId: string; status: 'IMPORTED'; importedAt: string }>(
      '/documents/bindings/' + bindingId + '/source/' + sourceId + '/complete',
      { importAttemptId },
      { timeout: 60000 },
    ),
  update: (
    id: string,
    body: {
      expectedUpdatedAt: string;
      name?: string;
      category?: DocumentCategory;
      description?: string;
    },
  ) => apiPatch<BusinessDocumentBinding>('/documents/bindings/' + id, body),
  archive: (id: string) =>
    apiPost<BusinessDocumentBinding>('/documents/bindings/' + id + '/archive'),
  getPermission: (id: string) =>
    apiGet<{ canView: boolean; permission: 'READ' | 'EDIT' }>(
      '/documents/bindings/' + id + '/permission',
    ),
  createSession: (id: string, importAttemptId?: string) =>
    apiPost<{ sessionId: string; ticket: string; expiresIn: number; permission: 'READ' | 'EDIT' }>(
      '/documents/bindings/' + id + '/session',
      importAttemptId ? { importAttemptId } : {},
    ),
  revokeSession: (bindingId: string, sessionId: string) =>
    apiPost<{ sessionId: string; status: string }>(
      '/documents/bindings/' + bindingId + '/session/' + sessionId + '/revoke',
    ),
  status: (config?: AxiosRequestConfig) => apiGet<JitwordStatus>('/jitword/status', config),
};
