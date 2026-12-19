import { apiGet, apiPost, apiPatch } from './http';
export const SUCCESS_LABELS: Record<string, string> = {
  RENEWAL: '续约',
  UPSELL: '增购',
  RETENTION: '客户维护',
  PLANNED: '计划中',
  IN_PROGRESS: '跟进中',
  AT_RISK: '存在风险',
  WON: '已达成',
  LOST: '未达成',
  CANCELLED: '已取消',
  HEALTHY: '健康',
  WATCH: '需关注',
};
export interface SuccessPlan {
  ticketId: string | null;
  id: string;
  name: string;
  customerId: string;
  contractId: string | null;
  kind: string;
  status: string;
  health: string;
  assessment: string;
  targetDate: string;
  nextFollowUpAt: string;
  expectedAmount: string;
  currency: string;
  version: number;
  opportunityId: string | null;
  taskId: string | null;
  outcomeContractId: string | null;
}
const root = '/customer-success/plans';
export const successApi = {
  list: (params: Record<string, unknown>) =>
    apiGet<{ items: SuccessPlan[]; total: number }>(root, { params }),
  get: (id: string) => apiGet<SuccessPlan>(root + '/' + id),
  stats: () =>
    apiGet<{
      byStatus: { status: string; count: string }[];
      plannedAmounts: { currency: string; amount: string; count: string }[];
      scopeNote: string;
    }>(root + '/stats'),
  save: (body: unknown, id?: string) =>
    id ? apiPatch<SuccessPlan>(root + '/' + id, body) : apiPost<SuccessPlan>(root, body),
  act: (id: string, action: string, body: unknown) => apiPost(root + '/' + id + '/' + action, body),
  history: (id: string) =>
    apiGet<{
      items: {
        id: string;
        createdAt: string;
        metadata: { reason?: string; assessment?: string };
      }[];
    }>(root + '/' + id + '/history'),
};
