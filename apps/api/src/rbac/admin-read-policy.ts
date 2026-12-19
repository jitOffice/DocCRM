// Read permissions used by company-wide business reads and public-pool visibility.
// This map is not an administrator allow-list: SYS_ADMIN receives every active permission
// through PermissionService and every real row-level scope through DataScopeService.
export const ADMIN_READ_RESOURCES: Record<string, string> = {
  customer: 'crm:customer:read',
  contact: 'crm:contact:read',
  lead: 'crm:lead:read',
  opportunity: 'crm:opportunity:read',
  task: 'crm:task:read',
  activity: 'crm:activity:read',
  quote: 'crm:quote:read',
  contract: 'crm:contract:read',
  payment: 'crm:payment:read',
  delivery: 'ops:delivery:read',
  ticket: 'ops:ticket:read',
};
