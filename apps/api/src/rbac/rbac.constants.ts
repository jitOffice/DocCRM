import { ADMIN_READ_RESOURCES } from './admin-read-policy';
import { SYSTEM_ADMIN_DATA_SCOPE_SEEDS } from './data-scope-policy';
import { CLOSEOUT_PERMISSIONS, CLOSEOUT_ROLES } from '../lifecycle/closeout.permissions';
import type { DataScopeType, DepartmentType } from '@doccrm/shared';
import { AI_PERMISSIONS, AI_PERSONAL_PERMISSIONS } from '../ai/ai.permissions';
import { GRAPH_PERMISSION_NAMES } from '../graph/graph-ontology';
import { LIFECYCLE_PERMISSIONS } from '../crm/lifecycle.permissions';
import { DELIVERY_PERMISSIONS } from '../operations/operations.permissions';
import { TICKET_PERMISSIONS, TICKET_ROLES, TICKET_ACTIONS } from '../operations/ticket.permissions';
import { SUCCESS_PERMISSIONS, SUCCESS_ROLES } from '../operations/success-plan.dto';
import {
  APPROVAL_PERMISSION_NAMES,
  APPROVAL_PERSONAL_PERMISSIONS,
} from '../approvals/approval.permissions';

export interface PermissionSeed {
  code: string;
  name: string;
  module: string;
  action: string;
  description: string;
}

export interface RoleSeed {
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
}

export interface RoleDataScopeSeed {
  resourceCode: string;
  action: string;
  scopeType: DataScopeType;
  includeDescendants: boolean;
}

// Existing guards used by the registration review and its department/role selectors.
export const REGISTRATION_ADMIN_PERMISSIONS = [
  'system:user:create',
  'system:user:read',
  'system:user:update',
  'system:user:disable',
  'system:department:read',
  'system:role:read',
  'system:role:assign',
];

export const SYSTEM_ADMIN_ROLE = 'SYS_ADMIN';
export const RESET_PASSWORD_PERMISSION = 'system:user:reset-password';

export const PERMISSION_SEEDS: PermissionSeed[] = [
  {
    code: RESET_PASSWORD_PERMISSION,
    name: '重置用户密码',
    module: 'system',
    action: 'reset-password',
    description: '仅系统管理员可重置用户密码并撤销全部会话',
  },
  // Existing CRM/finance codes previously defined only by dedicated seeds/migrations.
  ...Object.values(ADMIN_READ_RESOURCES)
    .filter((code) => code.startsWith('crm:'))
    .map((code) => ({
      code,
      name:
        '查看' +
        (
          {
            customer: '客户',
            contact: '联系人',
            lead: '线索',
            opportunity: '商机',
            task: '任务',
            activity: '跟进',
            quote: '报价',
            contract: '合同',
            payment: '回款与付款计划',
          } as Record<string, string>
        )[code.split(':')[1]],
      module: 'crm',
      action: 'read',
      description: '读取授权业务数据',
    })),
  ...Object.entries(CLOSEOUT_PERMISSIONS).map(([code, name]) => ({
    code,
    name,
    module: 'business',
    action: code.split(':').slice(2).join(':'),
    description: name,
  })),
  ...Object.entries(SUCCESS_PERMISSIONS).map(([code, name]) => ({
    code,
    name,
    module: 'operations',
    action: code.split(':')[2],
    description: name,
  })),
  ...Object.entries(TICKET_PERMISSIONS).map(([code, name]) => ({
    code,
    name,
    module: 'operations',
    action: code.split(':')[2],
    description: name,
  })),
  ...Object.entries(DELIVERY_PERMISSIONS).map(([code, name]) => ({
    code,
    name,
    module: 'operations',
    action: code.split(':')[2],
    description: name,
  })),
  ...Object.entries(LIFECYCLE_PERMISSIONS).map(([code, name]) => ({
    code,
    name,
    module: 'crm',
    action: code.split(':').slice(2).join(':'),
    description: name,
  })),
  ...Object.entries(GRAPH_PERMISSION_NAMES).map(([code, name]) => ({
    code,
    name,
    module: 'graph',
    action: code.split(':')[1],
    description: name,
  })),
  ...Object.entries(AI_PERMISSIONS).map(([code, name]) => ({
    code,
    name,
    module: 'ai',
    action: code.split(':').slice(1).join(':'),
    description: name,
  })),
  ...Object.entries(APPROVAL_PERMISSION_NAMES).map(([suffix, name]) => ({
    code: 'approval:' + suffix,
    name,
    module: 'approval',
    action: suffix,
    description: name,
  })),
  {
    code: 'system:user:read',
    name: '查看用户',
    module: 'system',
    action: 'read',
    description: '查看用户列表、详情及所属角色',
  },
  {
    code: 'system:user:create',
    name: '创建用户',
    module: 'system',
    action: 'create',
    description: '创建新的系统用户',
  },
  {
    code: 'system:user:update',
    name: '编辑用户',
    module: 'system',
    action: 'update',
    description: '修改用户基本信息和主部门',
  },
  {
    code: 'system:user:disable',
    name: '管理用户及审核注册',
    module: 'system',
    action: 'disable',
    description: '启用、停用系统用户，并审核自助注册申请',
  },
  {
    code: 'system:department:read',
    name: '查看组织',
    module: 'system',
    action: 'read',
    description: '查看组织架构、部门与团队成员',
  },
  {
    code: 'system:department:create',
    name: '创建组织',
    module: 'system',
    action: 'create',
    description: '创建公司、部门或团队',
  },
  {
    code: 'system:department:update',
    name: '编辑组织',
    module: 'system',
    action: 'update',
    description: '修改组织信息、调整层级与成员',
  },
  {
    code: 'system:department:disable',
    name: '启停组织',
    module: 'system',
    action: 'disable',
    description: '启用、停用或删除组织节点',
  },
  {
    code: 'system:role:read',
    name: '查看角色',
    module: 'system',
    action: 'read',
    description: '查看角色、权限与数据范围配置',
  },
  {
    code: 'system:role:create',
    name: '创建角色',
    module: 'system',
    action: 'create',
    description: '创建新的业务角色',
  },
  {
    code: 'system:role:update',
    name: '编辑角色',
    module: 'system',
    action: 'update',
    description: '修改角色、功能权限与数据范围',
  },
  {
    code: 'system:role:assign',
    name: '分配角色',
    module: 'system',
    action: 'assign',
    description: '为用户分配或回收角色',
  },
  {
    code: 'system:permission:read',
    name: '查看权限字典',
    module: 'system',
    action: 'read',
    description: '查看系统维护的功能权限字典',
  },
  {
    code: 'system:audit:read',
    name: '查看审计日志',
    module: 'system',
    action: 'read',
    description: '查询关键管理操作审计记录',
  },
];

export const PERMISSION_CODES = PERMISSION_SEEDS.map((permission) => permission.code);

export const ROLE_SEEDS: RoleSeed[] = [
  {
    code: SYSTEM_ADMIN_ROLE,
    name: '系统管理员',
    description: '系统内置超级管理员，自动拥有全部启用权限和全公司业务数据访问范围。',
    isSystem: true,
  },
  {
    code: 'SALES',
    name: '销售人员',
    description: '负责客户开发、商机推进与合同签订。',
    isSystem: false,
  },
  {
    code: 'SALES_MANAGER',
    name: '销售经理',
    description: '负责销售团队管理与部门级业务数据查看。',
    isSystem: false,
  },
  {
    code: 'PRESALES',
    name: '售前/方案人员',
    description: '负责方案设计与售前技术支持。',
    isSystem: false,
  },
  {
    code: 'LEGAL',
    name: '法务人员',
    description: '负责合同审核与法律风险控制。',
    isSystem: false,
  },
  {
    code: 'DELIVERY',
    name: '交付人员',
    description: '负责项目交付与实施协同。',
    isSystem: false,
  },
  {
    code: 'CUSTOMER_SUCCESS',
    name: '客户成功人员',
    description: '负责客户续约、满意度与长期经营。',
    isSystem: false,
  },
];

export const ROLE_PERMISSION_SEEDS: Record<string, string[]> = {
  [SYSTEM_ADMIN_ROLE]: [...PERMISSION_CODES],
  SALES: [
    ...APPROVAL_PERSONAL_PERMISSIONS,
    ...Object.keys(DELIVERY_PERMISSIONS),
    ...AI_PERSONAL_PERMISSIONS,
    'graph:read',
    ...Object.keys(LIFECYCLE_PERMISSIONS),
    'crm:payment:read',
  ],
  SALES_MANAGER: [
    ...APPROVAL_PERSONAL_PERMISSIONS,
    ...Object.keys(DELIVERY_PERMISSIONS),
    ...AI_PERSONAL_PERMISSIONS,
    'graph:read',
    ...Object.keys(LIFECYCLE_PERMISSIONS),
    'crm:payment:read',
  ],
  PRESALES: [...APPROVAL_PERSONAL_PERMISSIONS, ...AI_PERSONAL_PERMISSIONS, 'graph:read'],
  LEGAL: [...APPROVAL_PERSONAL_PERMISSIONS, ...AI_PERSONAL_PERMISSIONS, 'graph:read'],
  DELIVERY: [
    ...APPROVAL_PERSONAL_PERMISSIONS,
    ...AI_PERSONAL_PERMISSIONS,
    'graph:read',
    ...Object.keys(DELIVERY_PERMISSIONS),
  ],
  CUSTOMER_SUCCESS: [...APPROVAL_PERSONAL_PERMISSIONS, ...AI_PERSONAL_PERMISSIONS, 'graph:read'],
  FINANCE: [...AI_PERSONAL_PERMISSIONS, 'graph:read'],
};

for (const [role, permissions] of Object.entries(CLOSEOUT_ROLES))
  ROLE_PERMISSION_SEEDS[role].push(...permissions);
for (const role of ['SALES', 'DELIVERY'])
  ROLE_PERMISSION_SEEDS[role] = ROLE_PERMISSION_SEEDS[role].filter(
    (p) => p !== 'ops:delivery:reassign',
  );

export const ROLE_DATA_SCOPE_SEEDS: Record<string, RoleDataScopeSeed[]> = {
  [SYSTEM_ADMIN_ROLE]: SYSTEM_ADMIN_DATA_SCOPE_SEEDS.map((scope) => ({ ...scope })),
  SALES: [
    { resourceCode: 'customer', action: 'read', scopeType: 'SELF', includeDescendants: false },
    ...['read', 'create', 'update', 'accept'].map((action) => ({
      resourceCode: 'delivery',
      action,
      scopeType: 'SELF' as const,
      includeDescendants: false,
    })),
    { resourceCode: 'opportunity', action: 'read', scopeType: 'SELF', includeDescendants: false },
    { resourceCode: 'contract', action: 'read', scopeType: 'SELF', includeDescendants: false },
    { resourceCode: 'payment', action: 'read', scopeType: 'ALL', includeDescendants: false },
  ],
  SALES_MANAGER: [
    ...['read', 'create', 'update', 'accept'].map((action) => ({
      resourceCode: 'delivery',
      action,
      scopeType: 'SELF' as const,
      includeDescendants: false,
    })),
    {
      resourceCode: 'customer',
      action: 'read',
      scopeType: 'DEPARTMENT',
      includeDescendants: true,
    },
    {
      resourceCode: 'opportunity',
      action: 'read',
      scopeType: 'DEPARTMENT',
      includeDescendants: true,
    },
    {
      resourceCode: 'contract',
      action: 'read',
      scopeType: 'DEPARTMENT',
      includeDescendants: true,
    },
    { resourceCode: 'payment', action: 'read', scopeType: 'ALL', includeDescendants: false },
  ],
  PRESALES: [
    { resourceCode: 'customer', action: 'read', scopeType: 'SELF', includeDescendants: false },
    { resourceCode: 'opportunity', action: 'read', scopeType: 'SELF', includeDescendants: false },
  ],
  LEGAL: [
    { resourceCode: 'contract', action: 'read', scopeType: 'SELF', includeDescendants: false },
  ],
  DELIVERY: [
    ...['read', 'create', 'update', 'accept'].map((action) => ({
      resourceCode: 'delivery',
      action,
      scopeType: 'SELF' as const,
      includeDescendants: false,
    })),
    { resourceCode: 'contract', action: 'read', scopeType: 'SELF', includeDescendants: false },
  ],
  CUSTOMER_SUCCESS: [
    { resourceCode: 'customer', action: 'read', scopeType: 'SELF', includeDescendants: false },
  ],
};

export const DEPARTMENT_TYPE_LABELS: Record<DepartmentType, string> = {
  COMPANY: '公司',
  DEPARTMENT: '部门',
  TEAM: '团队',
};

export const DATA_SCOPE_RANK: Record<DataScopeType, number> = {
  SELF: 10,
  TEAM: 20,
  SHARED: 30,
  DEPARTMENT: 40,
  ALL: 50,
};
for (const role of TICKET_ROLES) {
  ROLE_PERMISSION_SEEDS[role] = [
    ...(ROLE_PERMISSION_SEEDS[role] || []),
    ...Object.keys(TICKET_PERMISSIONS),
  ];
  ROLE_DATA_SCOPE_SEEDS[role] = [
    ...(ROLE_DATA_SCOPE_SEEDS[role] || []),
    ...TICKET_ACTIONS.map((action) => ({
      resourceCode: 'ticket',
      action,
      scopeType: role === 'SALES_MANAGER' ? ('DEPARTMENT' as const) : ('SELF' as const),
      includeDescendants: role === 'SALES_MANAGER',
    })),
  ];
}
for (const role of SUCCESS_ROLES) {
  ROLE_PERMISSION_SEEDS[role] = [
    ...(ROLE_PERMISSION_SEEDS[role] || []),
    ...Object.keys(SUCCESS_PERMISSIONS),
  ];
  ROLE_DATA_SCOPE_SEEDS[role] = [
    ...(ROLE_DATA_SCOPE_SEEDS[role] || []),
    ...Object.keys(SUCCESS_PERMISSIONS).map((code) => ({
      resourceCode: 'success',
      action: code.split(':')[2],
      scopeType: role === 'SALES_MANAGER' ? ('DEPARTMENT' as const) : ('SELF' as const),
      includeDescendants: role === 'SALES_MANAGER',
    })),
  ];
}
