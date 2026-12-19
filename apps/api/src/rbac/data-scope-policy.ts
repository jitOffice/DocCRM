import type { DataScopeType } from '@doccrm/shared';

export interface SystemAdminDataScopeSeed {
  resourceCode: string;
  action: string;
  scopeType: DataScopeType;
  includeDescendants: boolean;
}

// Business resources and row-level actions that are evaluated through DataScopeService.
// System governance operations (users, roles, audits, AI providers) do not have row scopes.
export const DATA_SCOPE_RESOURCE_ACTIONS: Record<string, readonly string[]> = {
  customer: ['read', 'create', 'update', 'delete', 'share', 'assign'],
  contact: ['read', 'create', 'update', 'delete', 'share', 'assign'],
  lead: ['read', 'create', 'update', 'delete', 'share', 'assign'],
  opportunity: ['read', 'create', 'update', 'delete', 'share', 'assign'],
  task: ['read', 'create', 'update', 'delete', 'share', 'assign'],
  activity: ['read', 'create', 'update', 'delete', 'share', 'assign'],
  quote: ['read', 'create', 'update', 'delete', 'share'],
  contract: ['read', 'create', 'update', 'delete', 'share'],
  payment: ['read', 'create', 'update', 'record', 'reverse'],
  delivery: ['read', 'create', 'update', 'accept'],
  ticket: ['read', 'create', 'update', 'assign', 'accept', 'close', 'feedback'],
  success: ['read', 'create', 'update', 'execute'],
};

export const SYSTEM_ADMIN_DATA_SCOPE_SEEDS: SystemAdminDataScopeSeed[] = Object.entries(
  DATA_SCOPE_RESOURCE_ACTIONS,
).flatMap(([resourceCode, actions]) =>
  actions.map((action) => ({
    resourceCode,
    action,
    scopeType: 'ALL' as const,
    includeDescendants: false,
  })),
);

export const isDataScopeResourceAction = (resourceCode: string, action: string): boolean =>
  DATA_SCOPE_RESOURCE_ACTIONS[resourceCode]?.includes(action) ?? false;
