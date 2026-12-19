import type {
  FinanceRecord,
  FinanceResource,
  ContentRevision,
  QuoteLine,
  PaginatedData,
} from '@doccrm/shared';
import { apiGet, apiPost, apiPatch, apiDelete } from './http';
export const financePaths: Record<FinanceResource, string> = {
  quote: 'quotes',
  contract: 'contracts',
  payment: 'payments/plans',
};
export const financeApi = {
  history: (kind: FinanceResource, id: string) =>
    apiGet<PaginatedData<{ id: string; summary: string; createdAt: string; traceId: string }>>(
      '/' + financePaths[kind] + '/' + id + '/history',
    ),
  list: (kind: FinanceResource, params: Record<string, unknown> = {}) =>
    apiGet<PaginatedData<FinanceRecord>>('/' + financePaths[kind], { params }),
  get: (kind: FinanceResource, id: string) =>
    apiGet<FinanceRecord>('/' + financePaths[kind] + '/' + id),
  save: (kind: FinanceResource, body: unknown, id?: string) =>
    id
      ? apiPatch<FinanceRecord>('/' + financePaths[kind] + '/' + id, body)
      : apiPost<FinanceRecord>('/' + financePaths[kind], body),
  calculate: (items: QuoteLine[]) =>
    apiPost<{ netAmount: string; taxAmount: string; totalAmount: string }>('/quotes/calculate', {
      items,
    }),
  status: (kind: FinanceResource, id: string, body: unknown) =>
    apiPost<FinanceRecord>('/' + financePaths[kind] + '/' + id + '/status', body),
  archive: (kind: FinanceResource, id: string) => apiDelete('/' + financePaths[kind] + '/' + id),
  versions: (kind: FinanceResource, id: string) =>
    apiGet<PaginatedData<ContentRevision>>('/' + financePaths[kind] + '/' + id + '/versions'),
  receipts: (planId: string) =>
    apiGet<PaginatedData<FinanceRecord>>('/payments/receipts', {
      params: { planId, pageSize: 100 },
    }),
  record: (body: unknown) => apiPost<FinanceRecord>('/payments/receipts', body),
  reverse: (id: string, reason: string) =>
    apiPost('/payments/receipts/' + id + '/reverse', { reason }),
  cancel: (id: string, reason: string) => apiPost('/payments/plans/' + id + '/cancel', { reason }),
};
