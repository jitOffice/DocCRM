import { apiGet, apiPost } from './http';
export interface DeliveryProject {
  id: string;
  name: string;
  contractId: string;
  ownerId: string;
  status: string;
  startDate: string;
  dueDate: string;
  description: string | null;
  version: number;
  acceptedAt: string | null;
  acceptanceReference: string | null;
}
export interface DeliveryMilestone {
  id: string;
  name: string;
  projectId: string;
  ownerId: string;
  status: string;
  dueDate: string;
  progress: number;
  version: number;
  issue: string | null;
  acceptanceReference: string | null;
}
export const DELIVERY_LABELS: Record<string, string> = {
  PLANNED: '计划中',
  ACTIVE: '交付中',
  BLOCKED: '存在阻塞',
  ACCEPTED: '已验收',
  CANCELLED: '已取消',
  TODO: '待处理',
  IN_PROGRESS: '进行中',
  SUBMITTED: '待验收',
};
export const DELIVERY_ACTIONS: Record<string, string> = {
  ACTIVE: '开始交付',
  BLOCKED: '登记阻塞',
  ACCEPTED: '确认验收',
  CANCELLED: '取消',
  IN_PROGRESS: '开始处理',
  SUBMITTED: '提交验收',
};
export const deliveryApi = {
  list: (params: Record<string, unknown>) =>
    apiGet<{ items: DeliveryProject[]; total: number }>('/delivery/projects', { params }),
  get: (id: string) => apiGet<DeliveryProject>('/delivery/projects/' + id),
  create: (body: unknown) => apiPost<DeliveryProject>('/delivery/projects', body),
  state: (project: DeliveryProject, status: string, reason: string, acceptanceReference?: string) =>
    apiPost<DeliveryProject>('/delivery/projects/' + project.id + '/state', {
      expectedVersion: project.version,
      status,
      reason,
      acceptanceReference: acceptanceReference || undefined,
    }),
  milestones: (id: string) =>
    apiGet<{ items: DeliveryMilestone[]; progress: number }>(
      '/delivery/projects/' + id + '/milestones',
    ),
  addMilestone: (project: DeliveryProject, name: string, dueDate: string) =>
    apiPost<DeliveryMilestone>('/delivery/projects/' + project.id + '/milestones', {
      expectedProjectVersion: project.version,
      name,
      dueDate,
    }),
  milestoneState: (
    row: DeliveryMilestone,
    status: string,
    progress: number,
    reason: string,
    acceptanceReference?: string,
  ) =>
    apiPost<DeliveryMilestone>(
      '/delivery/projects/' + row.projectId + '/milestones/' + row.id + '/state',
      {
        expectedVersion: row.version,
        status,
        progress,
        reason,
        acceptanceReference: acceptanceReference || undefined,
      },
    ),
  history: (id: string) =>
    apiGet<{
      items: {
        id: string;
        summary: string;
        createdAt: string;
        metadata: Record<string, unknown>;
      }[];
    }>('/delivery/projects/' + id + '/history'),
};
