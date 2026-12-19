import type { AxiosRequestConfig } from 'axios';
import type {
  CrmRecord,
  CrmResource,
  CrmDashboard,
  PaginatedData,
  OpportunityBoard,
  LeadSourceStats,
} from '@doccrm/shared';
import { apiGet, apiPost, apiPatch, apiDelete } from './http';
export const resourcePaths: Record<CrmResource, string> = {
  customer: 'customers',
  contact: 'contacts',
  lead: 'leads',
  opportunity: 'opportunities',
  task: 'tasks',
  activity: 'activities',
};
export interface CrmOwnerOption {
  id: string;
  name: string;
  departmentId?: string | null;
  departmentName?: string | null;
}
export interface OwnerTransferAuthorization {
  resourceCode: string;
  resourceId: string;
  name: string;
}
export interface OwnerTransferPreview {
  ownerId: string;
  ownerName: string;
  canTransfer: boolean;
  authorizations: OwnerTransferAuthorization[];
}
export const crmApi = {
  board: (params: Record<string, unknown> = {}, config?: AxiosRequestConfig) =>
    apiGet<OpportunityBoard>('/opportunities/board', { ...config, params }),
  sources: (params: Record<string, unknown> = {}, config?: AxiosRequestConfig) =>
    apiGet<LeadSourceStats>('/leads/sources', { ...config, params }),
  owners: (
    resource: string,
    action = 'create',
    q = '',
    page = 1,
    pageSize = 100,
    recordId?: string,
  ) =>
    apiGet<PaginatedData<CrmOwnerOption>>('/crm/owners', {
      params: {
        resource,
        action,
        q: q || undefined,
        page,
        pageSize,
        recordId: recordId || undefined,
      },
    }),
  previewOwner: (resource: string, id: string, ownerId: string) =>
    apiGet<OwnerTransferPreview>('/crm/owners/preview', {
      params: { resource, id, ownerId },
    }),
  list: (kind: CrmResource, params: Record<string, unknown> = {}, config?: AxiosRequestConfig) =>
    apiGet<PaginatedData<CrmRecord>>('/' + resourcePaths[kind], { ...config, params }),
  get: (kind: CrmResource, id: string, config?: AxiosRequestConfig) =>
    apiGet<CrmRecord>('/' + resourcePaths[kind] + '/' + id, config),
  save: (kind: CrmResource, body: unknown, id?: string) =>
    id
      ? apiPatch<CrmRecord>('/' + resourcePaths[kind] + '/' + id, body)
      : apiPost<CrmRecord>('/' + resourcePaths[kind], body),
  remove: (kind: CrmResource, id: string) => apiDelete('/' + resourcePaths[kind] + '/' + id),
  stage: (id: string, body: unknown) => apiPost<CrmRecord>('/opportunities/' + id + '/stage', body),
  convert: (id: string, body: unknown) =>
    apiPost<{ customer: CrmRecord; contact: CrmRecord; opportunity: CrmRecord | null }>(
      '/leads/' + id + '/convert',
      body,
    ),
  history: (kind: CrmResource, id: string) =>
    apiGet<
      PaginatedData<{
        id: string;
        summary: string;
        createdAt: string;
        traceId: string;
        metadata: unknown;
      }>
    >('/' + resourcePaths[kind] + '/' + id + '/history'),
  dashboard: (perspective?: 'SELF' | 'TEAM' | 'ALL') =>
    apiGet<CrmDashboard>('/reports/dashboard', { params: { perspective } }),
};
