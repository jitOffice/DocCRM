import { apiGet, apiPost, apiPatch, apiDelete, http } from './http';
export const TICKET_LABELS: Record<string, string> = {
  NEW: '待分派',
  ASSIGNED: '待受理',
  IN_PROGRESS: '处理中',
  WAITING: '等待客户',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
};
export const TICKET_STATES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED'];
export interface Ticket {
  deliveryId: string | null;
  id: string;
  ticketCode: string;
  name: string;
  description: string;
  customerId: string;
  customerName?: string;
  contactId: string | null;
  contactName?: string | null;
  contractId: string | null;
  contractName?: string | null;
  deliveryName?: string | null;
  ownerId: string;
  ownerName: string;
  createdBy: string;
  status: string;
  priority: string;
  responseDueAt: string;
  dueAt: string;
  acceptedAt: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  resolution: string | null;
  version: number;
  feedbackRating: number | null;
  feedbackComment: string | null;
  feedbackReference: string | null;
  feedbackAt: string | null;
}
export interface TicketAttachment {
  id: string;
  originalName: string;
  byteSize: number;
  createdAt: string;
}
export interface TicketRecord {
  actorName: string;
  id: string;
  kind: string;
  content: string;
  version: number;
  actorId: string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}
export interface TicketStats {
  metrics: {
    total: string;
    open: string;
    responseOverdue: string;
    resolutionOverdue: string;
    feedbackCount: string;
    averageRating: string | null;
    averageResponseSeconds: string | null;
    averageResolutionSeconds: string | null;
  };
  byStatus: { status: string; count: string }[];
  scopeNote: string;
}
const path = '/service/tickets';
export const ticketsApi = {
  list: (params: Record<string, unknown>) =>
    apiGet<{ items: Ticket[]; total: number }>(path, { params }),
  stats: (params: Record<string, unknown>) => apiGet<TicketStats>(path + '/stats', { params }),
  get: (id: string) => apiGet<Ticket>(path + '/' + id),
  save: (body: unknown, id?: string) =>
    id ? apiPatch<Ticket>(path + '/' + id, body) : apiPost<Ticket>(path, body),
  records: (id: string, page = 1) =>
    apiGet<{ items: TicketRecord[]; total: number }>(path + '/' + id + '/records', {
      params: { page, pageSize: 20 },
    }),
  assignees: (id: string, params: Record<string, unknown> = {}) =>
    apiGet<{ items: { id: string; name: string }[]; total: number }>(
      path + '/' + id + '/assignees',
      { params },
    ),
  action: (id: string, action: string, body: unknown) =>
    apiPost(path + '/' + id + '/' + action, body),
  attachments: (id: string) =>
    apiGet<{ items: TicketAttachment[] }>(path + '/' + id + '/attachments'),
  upload: (id: string, form: FormData) =>
    apiPost(path + '/' + id + '/attachments', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  removeAttachment: (id: string, fileId: string, body: unknown) =>
    apiDelete(path + '/' + id + '/attachments/' + fileId, { data: body }),
  async download(id: string, row: TicketAttachment) {
    const result = await http.get<Blob>(path + '/' + id + '/attachments/' + row.id + '/download', {
      responseType: 'blob',
    });
    const link = URL.createObjectURL(result.data);
    const anchor = document.createElement('a');
    anchor.href = link;
    anchor.download = row.originalName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(link), 1000);
  },
};
