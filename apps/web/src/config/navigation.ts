import { markRaw, type Component } from 'vue';
import {
  AiIcon,
  BrowseIcon,
  Building1Icon,
  ChartBarIcon,
  CheckCircleIcon,
  CloudIcon,
  DiscountIcon,
  FileIcon,
  HistoryIcon,
  HomeIcon,
  LayersIcon,
  MapAimingIcon,
  RelationIcon,
  RobotIcon,
  RocketIcon,
  RootListIcon,
  SealIcon,
  SecuredIcon,
  ServerIcon,
  ServiceIcon,
  SitemapIcon,
  TaskCheckedIcon,
  ToolsIcon,
  UserBusinessIcon,
  UserCheckedIcon,
  UserIcon,
  UserListIcon,
  VerifiedIcon,
  WalletIcon,
} from 'tdesign-icons-vue-next';

export interface NavigationItem {
  path: string;
  label: string;
  icon: Component;
  permission?: string;
  anyPermissions?: string[];
}

export interface NavigationGroup {
  id: string;
  label: string;
  items: NavigationItem[];
}

export const WORKSPACE_ITEM: NavigationItem = {
  path: '/workspace',
  label: '工作台',
  icon: markRaw(HomeIcon),
};

const customerOperations: NavigationItem[] = [
  {
    path: '/crm/leads',
    label: '线索管理',
    icon: MapAimingIcon,
    permission: 'crm:lead:read',
  },
  {
    path: '/crm/lifecycle',
    label: '公海与去重',
    icon: CloudIcon,
    anyPermissions: ['crm:customer:pool:read', 'crm:lead:pool:read'],
  },
  {
    path: '/crm/customers',
    label: '客户管理',
    icon: Building1Icon,
    permission: 'crm:customer:read',
  },
  {
    path: '/crm/contacts',
    label: '联系人',
    icon: UserIcon,
    permission: 'crm:contact:read',
  },
  {
    path: '/crm/activities',
    label: '跟进记录',
    icon: HistoryIcon,
    permission: 'crm:activity:read',
  },
  {
    path: '/crm/opportunities',
    label: '商机管理',
    icon: UserBusinessIcon,
    permission: 'crm:opportunity:read',
  },
  {
    path: '/crm/tasks',
    label: '任务管理',
    icon: TaskCheckedIcon,
    permission: 'crm:task:read',
  },
];

const contractRevenue: NavigationItem[] = [
  {
    path: '/finance/quotes',
    label: '报价管理',
    icon: DiscountIcon,
    permission: 'crm:quote:read',
  },
  {
    path: '/finance/contracts',
    label: '合同管理',
    icon: SealIcon,
    permission: 'crm:contract:read',
  },
  {
    path: '/approvals/inbox',
    label: '我的待审批',
    icon: CheckCircleIcon,
    permission: 'approval:inbox:read',
  },
  {
    path: '/approvals/initiated',
    label: '我发起的',
    icon: RocketIcon,
    permission: 'approval:initiated:read',
  },
  {
    path: '/approvals/processed',
    label: '我已处理的',
    icon: VerifiedIcon,
    permission: 'approval:processed:read',
  },
  {
    path: '/finance/payments',
    label: '回款管理',
    icon: WalletIcon,
    permission: 'crm:payment:read',
  },
];

const documentsAndAi: NavigationItem[] = [
  {
    path: '/documents',
    label: '文档资料库',
    icon: FileIcon,
    permission: 'crm:customer:read',
  },
  {
    path: '/ai',
    label: 'AI 工作台',
    icon: RobotIcon,
    permission: 'ai:workspace:use',
  },
  {
    path: '/intelligence',
    label: '业务智能',
    icon: AiIcon,
    permission: 'ai:workspace:use',
  },
  {
    path: '/graph',
    label: '业务关系图谱',
    icon: RelationIcon,
    permission: 'graph:read',
  },
];

const businessAnalytics: NavigationItem[] = [
  {
    path: '/business-overview',
    label: '统一经营看板',
    icon: ChartBarIcon,
    permission: 'bi:overview:read',
  },
];

const customerSuccessOperations: NavigationItem[] = [
  {
    path: '/customer-success',
    label: '客户成功与续约',
    icon: UserCheckedIcon,
    permission: 'ops:success:read',
  },
  {
    path: '/service/tickets',
    label: '服务工单',
    icon: ServiceIcon,
    permission: 'ops:ticket:read',
  },
  {
    path: '/delivery',
    label: '交付项目',
    icon: ToolsIcon,
    permission: 'ops:delivery:read',
  },
];

const systemAdministration: NavigationItem[] = [
  {
    path: '/admin/departments',
    label: '团队管理',
    icon: SitemapIcon,
    permission: 'system:department:read',
  },
  {
    path: '/admin/users',
    label: '用户管理',
    icon: UserListIcon,
    permission: 'system:user:read',
  },
  {
    path: '/admin/roles',
    label: '角色管理',
    icon: SecuredIcon,
    permission: 'system:role:read',
  },
  {
    path: '/approvals/templates',
    label: '审批模板',
    icon: LayersIcon,
    permission: 'approval:template:read',
  },
  {
    path: '/admin/ai-providers',
    label: '模型服务商',
    icon: ServerIcon,
    permission: 'ai:provider:read',
  },
  {
    path: '/admin/graph',
    label: '图谱同步',
    icon: RootListIcon,
    permission: 'graph:manage',
  },
  {
    path: '/admin/audit-logs',
    label: '操作审计',
    icon: BrowseIcon,
    permission: 'system:audit:read',
  },
];

export const NAVIGATION_GROUPS: NavigationGroup[] = [
  { id: 'customer-operations', label: '客户经营', items: customerOperations },
  { id: 'contract-revenue', label: '合同与回款', items: contractRevenue },
  { id: 'documents-ai', label: '文档与智能', items: documentsAndAi },
  { id: 'business-analytics', label: '经营分析', items: businessAnalytics },
  { id: 'customer-success-operations', label: '客户运营', items: customerSuccessOperations },
  { id: 'system-administration', label: '系统管理', items: systemAdministration },
];

function isItemVisible(item: NavigationItem, canAccess: (permission: string) => boolean): boolean {
  if (item.permission) {
    return canAccess(item.permission);
  }

  if (item.anyPermissions) {
    return item.anyPermissions.some(canAccess);
  }

  return true;
}

export function buildNavigationGroups(
  canAccess: (permission: string) => boolean,
): NavigationGroup[] {
  return NAVIGATION_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items
      .filter((item) => isItemVisible(item, canAccess))
      .map((item) => ({ ...item, icon: markRaw(item.icon) })),
  })).filter((group) => group.items.length > 0);
}

export function navigationGroupForPath(path: string): string {
  if (path === WORKSPACE_ITEM.path || path.startsWith(WORKSPACE_ITEM.path + '/')) {
    return WORKSPACE_ITEM.label;
  }

  const exact = NAVIGATION_GROUPS.find((group) => group.items.some((item) => item.path === path));
  if (exact) {
    return exact.label;
  }

  if (path.startsWith('/admin/roles/')) {
    return '系统管理';
  }
  if (path.startsWith('/approvals/')) {
    return '合同与回款';
  }
  if (path.startsWith('/finance/')) {
    return '合同与回款';
  }
  if (path.startsWith('/crm/')) {
    return '客户经营';
  }
  if (path.startsWith('/admin/') || path === '/admin') {
    return '系统管理';
  }
  if (
    path.startsWith('/documents') ||
    path.startsWith('/ai') ||
    path.startsWith('/settings/ai') ||
    path.startsWith('/intelligence') ||
    path.startsWith('/graph')
  ) {
    return '文档与智能';
  }
  if (path === '/business-overview') {
    return '经营分析';
  }
  if (path === '/customer-success' || path.startsWith('/service/') || path === '/delivery') {
    return '客户运营';
  }

  return '工作空间';
}
