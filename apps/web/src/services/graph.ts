import { apiGet, apiPost } from './http';
export interface GraphNode {
  key: string;
  id: string;
  kind: string;
  label: string;
  typeLabel: string;
  status: string | null;
  detailKind?: string;
  detailId?: string;
}
export interface GraphEdge {
  source: string;
  target: string;
  type: string;
}
export interface GraphResult {
  root: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  path: string[];
  truncated: boolean;
  elapsedMs: number;
  projectionMayLag: boolean;
}
export const GRAPH_TYPE_LABELS: Record<string, string> = {
  success:'客户成功计划',
  ticket:'服务工单',
  delivery:'交付项目',milestone:'交付任务',
  customer: '客户',
  contact: '联系人',
  lead: '线索',
  opportunity: '商机',
  task: '任务',
  activity: '活动',
  quote: '报价',
  contract: '合同',
  payment: '应收计划',
  receipt: '回款',
  document: '本地文档',
  binding: '协同文档',
  user: '用户',
  department: '部门',
};
export const GRAPH_EDGE_LABELS: Record<string, string> = {
  OUTCOME_CONTRACT:'达成合同',FOR_TASK:'跟进任务',
  FOR_DELIVERY:'交付项目',
  OWNED_BY: '负责人',
  IN_DEPARTMENT: '归属部门',
  CONTACT_OF: '任职于',
  FOR_CUSTOMER: '关联客户',
  FOR_OPPORTUNITY: '关联商机',
  FROM_LEAD: '来源线索',
  PRIMARY_CONTACT: '主要联系人',
  CONVERTED_CUSTOMER: '转化客户',
  CONVERTED_CONTACT: '转化联系人',
  CONVERTED_OPPORTUNITY: '转化商机',
  FROM_QUOTE: '来源报价',
  FOR_CONTRACT: '关联合同',
  FOR_PLAN: '核销计划',
  DOCUMENT_OF: '业务资料',
  PARENT_DEPARTMENT: '上级部门',
};
export interface GraphStatus {
  counts: { status: string; count: string }[];
  failures: {
    id: string;
    sourceKind: string;
    sourceId: string;
    attempts: number;
    errorCode: string;
  }[];
  rebuilds: {
    id: string;
    status: string;
    processed: number;
    errorCode: string | null;
    updatedAt: string;
  }[];
  graphStats: { nodes: number; edges: number } | null;
  graphAvailable: boolean;
}
export const graphApi = {
  retryRebuild: (id: string) => apiPost(`/graph/rebuild/${id}/retry`),
  search: (kind: string, q = '', page = 1) =>
    apiGet<{ items: GraphNode[]; total: number }>('/graph/search', { params: { kind, q, page } }),
  query: (kind: string, id: string, depth = 1, target?: string) =>
    apiGet<GraphResult>('/graph/query', { params: { kind, id, depth, limit: 120, target } }),
  status: () => apiGet<GraphStatus>('/graph/status'),
  consistency: () =>
    apiGet<{
      items: {
        kind: string;
        label: string;
        facts: number;
        projected: number;
        countsMatch: boolean;
      }[];
      note: string;
    }>('/graph/consistency'),
  rebuild: () => apiPost('/graph/rebuild'),
  retry: (id: string) => apiPost(`/graph/events/${id}/retry`),
};
