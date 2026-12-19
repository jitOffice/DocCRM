import { apiGet, apiPatch, apiPost } from './http';
import type { PaginatedData } from '@doccrm/shared';
export type ApprovalStatus =
  'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'CANCELLED';
export interface ApprovalNode {
  name: string;
  approverType: 'USER' | 'ROLE';
  approverIds: string[];
  rule: 'ANY' | 'ALL';
}
export interface ApprovalTemplate {
  id: string;
  familyId: string;
  name: string;
  description: string;
  businessType: 'quote' | 'contract' | 'contract_amendment';
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'DISABLED';
  nodes: ApprovalNode[];
  updatedAt: string;
}
export interface ApprovalTask {
  id: string;
  nodePosition: number;
  approverId: string;
  approverName: string;
  status: string;
  opinion: string | null;
  processedAt: string | null;
  approverActive?: boolean;
}
export interface ApprovalRecord {
  id: string;
  title: string;
  businessType: 'quote' | 'contract' | 'contract_amendment';
  businessId: string;
  templateId: string;
  templateVersion: number;
  applicantId: string;
  applicantName: string;
  applicantDepartment: string;
  status: ApprovalStatus;
  currentNode: number;
  currentNodeName?: string;
  currentApprovers?: string[];
  createdAt: string;
  updatedAt: string;
  previousInstanceId: string | null;
  myTasks?: ApprovalTask[];
}
export interface ApprovalDetail extends ApprovalRecord {
  snapshot: Record<string, unknown>;
  workflow: Array<ApprovalNode & { position: number; users: Array<{ id: string; name: string }> }>;
  tasks: ApprovalTask[];
  actions: Array<{
    id: string;
    actorName: string;
    action: string;
    beforeStatus: string;
    afterStatus: string;
    nodePosition: number;
    opinion: string;
    createdAt: string;
  }>;
}
export const approvalLabels: Record<string, string> = {
  DRAFT: '草稿',
  PENDING: '审批中',
  APPROVED: '已通过',
  REJECTED: '已驳回',
  WITHDRAWN: '已撤回',
  CANCELLED: '已取消',
  SKIPPED: '已跳过',
  PUBLISHED: '已发布',
  DISABLED: '已停用',
  SUBMIT: '提交',
  APPROVE: '同意',
  REJECT: '驳回',
  WITHDRAW: '撤回',
  quote: '报价',
  contract: '合同',
  contract_amendment: '合同变更',
};
export const approvalsApi = {
  list: (kind: string, params: Record<string, unknown>) =>
    apiGet<PaginatedData<ApprovalRecord>>('/approvals/' + kind, { params }),
  detail: (id: string) => apiGet<ApprovalDetail>('/approvals/' + id),
  templates: (params: Record<string, unknown> = {}, available = false) =>
    apiGet<PaginatedData<ApprovalTemplate>>(
      '/approvals/' + (available ? 'available-templates' : 'templates'),
      { params },
    ),
  choices: () =>
    apiGet<{
      users: Array<{ id: string; displayName: string }>;
      roles: Array<{ id: string; name: string }>;
    }>('/approvals/template-choices'),
  saveTemplate: (
    payload: Omit<ApprovalTemplate, 'id' | 'familyId' | 'version' | 'status' | 'updatedAt'> & {
      expectedUpdatedAt?: string;
    },
    id?: string,
  ) =>
    id
      ? apiPatch<ApprovalTemplate>('/approvals/templates/' + id, payload)
      : apiPost<ApprovalTemplate>('/approvals/templates', payload),
  templateAction: (id: string, action: string) =>
    apiPost('/approvals/templates/' + id + '/' + action),
  submit: (payload: {
    businessType: string;
    businessId: string;
    templateId: string;
    expectedVersion: number;
    previousInstanceId?: string;
  }) => apiPost<ApprovalRecord>('/approvals/submit', payload),
  act: (id: string, action: string, opinion: string, taskId?: string) =>
    apiPost('/approvals/' + id + '/' + action, { opinion, ...(taskId ? { taskId } : {}) }),
};
