export const CLOSEOUT_PERMISSIONS = {
  'crm:contract:amend': '申请和编辑合同变更',
  'crm:contract:apply-amendment': '应用已批准合同变更',
  'bi:overview:read': '查看授权经营总览',
};
export const CLOSEOUT_ROLES: Record<string, string[]> = {
  SALES: ['crm:contract:amend', 'bi:overview:read'],
  SALES_MANAGER: Object.keys(CLOSEOUT_PERMISSIONS),
  LEGAL: ['crm:contract:amend', 'bi:overview:read'],
  FINANCE: ['bi:overview:read'],
  DELIVERY: ['bi:overview:read'],
  CUSTOMER_SUCCESS: ['bi:overview:read'],
};
