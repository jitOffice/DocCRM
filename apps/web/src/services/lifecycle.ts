import { apiGet, apiPost } from './http';
export type LifecycleKind = 'customer' | 'lead';
export interface PoolRecord {
  id: string;
  name: string;
  kind: LifecycleKind;
  status: string;
  industry: string | null;
  poolReleasedAt: string;
  updatedAt: string;
}
const plural = (kind: LifecycleKind) => (kind === 'customer' ? 'customers' : 'leads');
export const lifecycleApi = {
  pool: (kind: LifecycleKind, q: string, page: number) =>
    apiGet<{ items: PoolRecord[]; total: number }>('/crm/lifecycle/pool', {
      params: { kind, q: q || undefined, page, pageSize: 20 },
    }),
  duplicates: (kind: LifecycleKind, name: string) =>
    apiGet<{
      items: { id: string; name: string; status: string }[];
      total: number;
      scopeNote: string;
    }>('/crm/lifecycle/duplicates', { params: { kind, name } }),
  release: (kind: LifecycleKind, id: string, expectedUpdatedAt: string, reason: string) =>
    apiPost('/crm/lifecycle/' + plural(kind) + '/' + id + '/release', {
      expectedUpdatedAt,
      reason,
    }),
  claim: (row: PoolRecord, reason: string) =>
    apiPost('/crm/lifecycle/' + plural(row.kind) + '/' + row.id + '/claim', {
      expectedUpdatedAt: row.updatedAt,
      reason,
    }),
};
