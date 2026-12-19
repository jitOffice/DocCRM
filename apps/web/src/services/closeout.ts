import { apiGet, apiPost, apiPatch } from './http';
export interface Amendment {
  id: string;
  name: string;
  contractId: string;
  baseVersion: number;
  version: number;
  reason: string;
  applicantId: string;
  approvalStatus: string;
  approvalInstanceId: string | null;
  proposed: Record<string, unknown>;
  originalSnapshot: Record<string, unknown>;
  differences: Array<{ field: string; before: unknown; after: unknown }>;
  appliedAt: string | null;
  appliedBy: string | null;
  appliedVersion: number | null;
  createdAt: string;
}
export const amendmentApi = {
  list: (id: string, page = 1) =>
    apiGet<{ items: Amendment[]; total: number }>('/contracts/' + id + '/amendments', {
      params: { page, pageSize: 20 },
    }),
  save: (id: string, body: unknown, aid?: string) =>
    aid
      ? apiPatch<Amendment>('/contracts/' + id + '/amendments/' + aid, body)
      : apiPost<Amendment>('/contracts/' + id + '/amendments', body),
  apply: (row: Amendment) =>
    apiPost<Amendment>('/contracts/amendments/' + row.id + '/apply', {
      expectedVersion: row.version,
    }),
};
export interface BusinessRow {
  planId?: string;
  id: string;
  name: string;
  status?: string;
  stage?: string;
  version?: number;
  contractId?: string;
  customerId?: string;
  opportunityId?: string;
  quoteId?: string;
  sourceLeadId?: string;
  convertedCustomerId?: string;
  deliveryId?: string;
  ticketId?: string;
  outcomeContractId?: string;
  amount?: string;
  currency?: string;
  health?: string;
  kind?: string;
  createdAt: string;
  updatedAt?: string;
  occurredAt?: string;
  signDate?: string;
  receivedAt?: string;
  startDate?: string;
  dueDate?: string;
}
export interface Metric {
  count: number;
  states?: Array<{ state: string; count: string }>;
  amounts?: Array<{ currency: string; amount: string }>;
  balances?: Array<{ currency: string; outstanding: string; overdue: string }>;
  completionRate?: number | null;
  converted?: number;
  conversionRate?: number | null;
  milestones?: Array<{ status: string; count: string; progress: string }>;
  sla?: { responseBreaches: string; resolutionBreaches: string };
  health?: Array<{ health: string; count: string }>;
  outcomes?: Array<{ kind: string; status: string; count: string }>;
  funnel?: Array<{ stage: string; currency: string; count: string; amount: string }>;
}
export interface Overview {
  sections: Record<
    string,
    { authorized: boolean; totalVisible: number; current: Metric; previous: Metric }
  >;
  generatedAt: string;
}
export interface LifecycleEvent {
  id: string;
  summary: string;
  target: { businessType: string; recordId: string; receiptId?: string; planId?: string };
  targetName?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  userId: string;
  actorName?: string;
  result?: string;
  createdAt: string;
}
export interface Lifecycle {
  eventTotal?: number;
  eventPage?: number;
  eventPageSize?: number;
  eventSort?: 'latest' | 'earliest';
  sections: Record<string, { authorized: boolean; items: BusinessRow[]; total: number }>;
  events: LifecycleEvent[];
}
export const lifecyclePhases = [
  { key: 'development', title: '第一阶段 · 客户开发', kinds: ['lead', 'customer', 'contact'] },
  { key: 'sales', title: '第二阶段 · 销售推进', kinds: ['activity', 'opportunity', 'quote'] },
  {
    key: 'closing',
    title: '第三阶段 · 成交与回款',
    kinds: ['contract', 'payment', 'receipt'],
  },
  { key: 'delivery', title: '第四阶段 · 交付与服务', kinds: ['delivery', 'ticket'] },
  { key: 'growth', title: '第五阶段 · 持续经营', kinds: ['success'] },
] as const;
export const businessLabels: Record<string, string> = {
  customer: '客户',
  lead: '线索',
  contact: '联系人',
  activity: '跟进记录',
  opportunity: '商机',
  quote: '报价',
  contract: '签约合同',
  receipt: '回款',
  payment: '应收计划',
  delivery: '交付项目',
  ticket: '服务工单',
  success: '客户成功 / 续约增购',
};
export function businessLink(
  kind: string,
  row: { id: string; contractId?: string; planId?: string },
) {
  const paths: Record<string, string> = {
    customer: '/crm/customers',
    lead: '/crm/leads',
    contact: '/crm/contacts',
    activity: '/crm/activities',
    opportunity: '/crm/opportunities',
    quote: '/finance/quotes',
    contract: '/finance/contracts',
    receipt: '/finance/payments',
    payment: '/finance/payments',
    delivery: '/delivery',
    ticket: '/service/tickets',
    success: '/customer-success',
  };
  return {
    path: paths[kind] || '/workspace',
    query: { recordId: kind === 'receipt' ? row.planId || row.contractId || row.id : row.id },
  };
}
export const closeoutApi = {
  customerRecords: (id: string, kind: string, page: number) =>
    apiGet<{ items: BusinessRow[]; total: number }>(
      '/business-overview/customers/' + id + '/records/' + kind,
      { params: { page, pageSize: 100 } },
    ),
  overview: (params: Record<string, unknown>) => apiGet<Overview>('/business-overview', { params }),
  choices: () =>
    apiGet<{
      owners: Array<{ label: string; value: string }>;
      departments: Array<{ label: string; value: string }>;
    }>('/business-overview/choices'),
  records: (kind: string, params: Record<string, unknown>) =>
    apiGet<{ items: BusinessRow[]; total: number }>('/business-overview/records/' + kind, {
      params,
    }),
  lifecycle: (id: string, page = 1, q?: string, sort: 'latest' | 'earliest' = 'latest') =>
    apiGet<Lifecycle>('/business-overview/customers/' + id + '/lifecycle', {
      params: { page, pageSize: 20, q: q || undefined, sort },
    }),
};
