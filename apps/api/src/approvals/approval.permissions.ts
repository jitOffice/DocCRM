export const APPROVAL_PERMISSION_NAMES: Record<string, string> = {
  'inbox:read': '查看我的待审批',
  'initiated:read': '查看我发起的审批',
  'processed:read': '查看我处理的审批',
  'detail:read': '查看参与的审批详情',
  submit: '提交业务审批',
  approve: '同意分配的审批',
  reject: '驳回分配的审批',
  withdraw: '撤回本人审批',
  'template:read': '查看审批模板',
  'template:create': '创建审批模板',
  'template:update': '编辑审批模板',
  'template:publish': '发布审批模板',
  'template:disable': '停用审批模板',
};
export const APPROVAL_PERMISSIONS = Object.keys(APPROVAL_PERMISSION_NAMES).map(
  (k) => 'approval:' + k,
);
export const APPROVAL_PERSONAL_PERMISSIONS = APPROVAL_PERMISSIONS.filter(
  (k) => !k.includes(':template:'),
);
export const APPROVAL_TEMPLATE_PERMISSIONS = APPROVAL_PERMISSIONS.filter((k) =>
  k.includes(':template:'),
);
