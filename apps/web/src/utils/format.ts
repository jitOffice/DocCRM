import type { DataScopeType, DepartmentType, EntityStatus, UserStatus } from '@doccrm/shared';

export const userStatusLabels: Record<UserStatus, string> = {
  PENDING: '待审核',
  REJECTED: '已拒绝',
  ACTIVE: '启用',
  DISABLED: '停用',
  LOCKED: '锁定',
};

export const entityStatusLabels: Record<EntityStatus, string> = {
  ACTIVE: '启用',
  DISABLED: '停用',
};

export const departmentTypeLabels: Record<DepartmentType, string> = {
  COMPANY: '公司',
  DEPARTMENT: '部门',
  TEAM: '团队',
};

export const dataScopeLabels: Record<DataScopeType, string> = {
  SELF: '本人',
  TEAM: '所属团队',
  DEPARTMENT: '所属部门',
  SHARED: '显式共享',
  ALL: '全部',
};

export const auditResultLabels = {
  SUCCESS: '成功',
  FAILURE: '失败',
} as const;

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (input: number): string => String(input).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

const ACTION_LABELS: Record<string, string> = {
  'system.user.created': '创建用户',
  'system.user.updated': '修改用户',
  'system.user.disabled': '停用用户',
  'system.user.enabled': '启用用户',
  'system.user.registration.approved': '审核通过注册申请',
  'system.user.registration.rejected': '拒绝注册申请',
  'auth.register.succeeded': '提交注册申请',
  'auth.register.resubmitted': '重新提交注册申请',
  'auth.register.failed': '注册申请失败',
  'auth.login.pending': '待审核账号尝试登录',
  'system.user.roles.assigned': '分配用户角色',
  'system.department.created': '创建组织',
  'system.department.updated': '修改组织',
  'system.department.disabled': '停用组织',
  'system.department.enabled': '启用组织',
  'system.department.deleted': '删除组织',
  'system.department.members.added': '添加团队成员',
  'system.department.members.removed': '移除团队成员',
  'system.role.created': '创建角色',
  'system.role.updated': '修改角色',
  'system.role.permissions.updated': '修改功能权限',
  'system.role.data_scopes.updated': '修改数据范围',
  'authz.denied': '权限校验未通过',
  'auth.login.succeeded': '登录成功',
  'auth.login.failed': '登录失败',
  'auth.logout': '退出登录',
  'auth.refresh.succeeded': '登录状态续期',
  'auth.refresh.reuse_detected': '登录安全告警',
  'auth.login.blocked': '登录尝试受限',
  'crm.customer.created': '创建客户',
  'crm.customer.updated': '修改客户',
  'crm.customer.deleted': '删除客户',
  'crm.contact.created': '创建联系人',
  'crm.contact.updated': '修改联系人',
  'crm.contact.deleted': '删除联系人',
  'crm.lead.created': '创建线索',
  'crm.lead.updated': '修改线索',
  'crm.lead.converted': '转化线索',
  'crm.opportunity.created': '创建商机',
  'crm.opportunity.updated': '修改商机',
  'crm.opportunity.stage.changed': '推进商机',
  'crm.task.created': '创建任务',
  'crm.task.updated': '修改任务',
  'crm.activity.created': '记录客户跟进',
  'finance.quote.created': '创建报价',
  'finance.quote.updated': '修改报价',
  'finance.contract.created': '创建合同',
  'finance.contract.signed': '登记合同签署',
  'finance.payment.created': '创建应收计划',
  'finance.receipt.recorded': '登记回款',
  'finance.receipt.reversed': '冲销回款',
  'delivery.project.created': '创建交付项目',
  'delivery.project.reassigned': '改派交付负责人',
  'delivery.project.state.changed': '更新交付状态',
  'ticket.created': '创建服务工单',
  'ticket.updated': '修改服务工单',
};

const ACTION_LABEL_TO_CODE = new Map(
  Object.entries(ACTION_LABELS).map(([code, label]) => [label, code]),
);

const RESOURCE_LABELS: Record<string, string> = {
  user: '用户',
  department: '组织',
  role: '角色',
  customer: '客户',
  contact: '联系人',
  lead: '线索',
  opportunity: '商机',
  task: '任务',
  activity: '跟进记录',
  quote: '报价',
  contract: '合同',
  payment: '应收计划',
  receipt: '回款',
  delivery: '交付项目',
  ticket: '服务工单',
  success: '客户成功计划',
  document: '业务文档',
};

const ACTION_VERBS: Record<string, string> = {
  created: '创建',
  create: '创建',
  updated: '修改',
  update: '修改',
  deleted: '删除',
  delete: '删除',
  disabled: '停用',
  enabled: '启用',
  assigned: '分配',
  added: '添加',
  removed: '移除',
  approved: '审批通过',
  rejected: '退回',
  submitted: '提交',
  signed: '签署',
  archived: '归档',
  restored: '恢复',
  reassigned: '改派',
  converted: '转化',
  completed: '完成',
  cancelled: '取消',
  recorded: '登记',
  reversed: '冲销',
  failed: '处理失败',
  succeeded: '处理成功',
};

export function formatAction(action: string): string {
  if (!action) return '其他操作';
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const parts = action.toLowerCase().split(/[.:/_-]+/).filter(Boolean);
  const verb = [...parts].reverse().find((part) => ACTION_VERBS[part]);
  const resource = parts.find((part) => RESOURCE_LABELS[part]);
  if (verb && resource) return ACTION_VERBS[verb] + RESOURCE_LABELS[resource];
  return '其他操作';
}

/** Let administrators enter a Chinese action name while the API continues receiving its internal code. */
export function normalizeActionFilter(value: string): string {
  const normalized = value.trim();
  return ACTION_LABEL_TO_CODE.get(normalized) || normalized;
}
