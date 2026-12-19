import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import {
  buildNavigationGroups,
  navigationGroupForPath,
  NAVIGATION_GROUPS,
  WORKSPACE_ITEM,
} from '@/config/navigation';
import { routes } from '@/router/routes';

const allowAll = () => true;

function groupByLabel(label: string) {
  return buildNavigationGroups(allowAll).find((group) => group.label === label);
}

describe('navigation configuration', () => {
  it('keeps the workspace as the single top-level entry', () => {
    expect(WORKSPACE_ITEM.path).toBe('/workspace');
    expect(WORKSPACE_ITEM.label).toBe('工作台');
    expect(
      NAVIGATION_GROUPS.flatMap((group) => group.items).some(
        (item) => item.path === WORKSPACE_ITEM.path,
      ),
    ).toBe(false);
  });

  it('orders groups following the CRM business flow', () => {
    expect(buildNavigationGroups(allowAll).map((group) => group.label)).toEqual([
      '客户经营',
      '合同与回款',
      '文档与智能',
      '经营分析',
      '客户运营',
      '系统管理',
    ]);
  });

  it('orders customer operations from leads through tasks', () => {
    expect(groupByLabel('客户经营')?.items.map((item) => item.label)).toEqual([
      '线索管理',
      '公海与去重',
      '客户管理',
      '联系人',
      '跟进记录',
      '商机管理',
      '任务管理',
    ]);
  });

  it('orders contracts, approvals and payments together', () => {
    const items = groupByLabel('合同与回款')?.items.map((item) => item.path) ?? [];

    expect(items).toContain('/finance/contracts');
    expect(items).toContain('/finance/payments');
    expect(items.indexOf('/finance/contracts')).toBeLessThan(items.indexOf('/approvals/inbox'));
    expect(items.indexOf('/approvals/processed')).toBeLessThan(items.indexOf('/finance/payments'));
  });

  it('orders documents and AI features', () => {
    expect(groupByLabel('文档与智能')?.items.map((item) => item.label)).toEqual([
      '文档资料库',
      'AI 工作台',
      '业务智能',
      '业务关系图谱',
    ]);
  });

  it('moves the unified overview into business analytics', () => {
    expect(groupByLabel('经营分析')?.items.map((item) => item.path)).toEqual([
      '/business-overview',
    ]);
    expect(groupByLabel('文档与智能')?.items.map((item) => item.path)).not.toContain(
      '/business-overview',
    );
  });

  it('keeps every existing system management feature', () => {
    expect(groupByLabel('系统管理')?.items.map((item) => item.label)).toEqual([
      '团队管理',
      '用户管理',
      '角色管理',
      '审批模板',
      '模型服务商',
      '图谱同步',
      '操作审计',
    ]);
  });

  it('preserves every original navigation entry without duplicates', () => {
    const paths = [
      WORKSPACE_ITEM.path,
      ...buildNavigationGroups(allowAll).flatMap((group) => group.items.map((item) => item.path)),
    ];

    expect(paths).toEqual([
      '/workspace',
      '/crm/leads',
      '/crm/lifecycle',
      '/crm/customers',
      '/crm/contacts',
      '/crm/activities',
      '/crm/opportunities',
      '/crm/tasks',
      '/finance/quotes',
      '/finance/contracts',
      '/approvals/inbox',
      '/approvals/initiated',
      '/approvals/processed',
      '/finance/payments',
      '/documents',
      '/ai',
      '/intelligence',
      '/graph',
      '/business-overview',
      '/customer-success',
      '/service/tickets',
      '/delivery',
      '/admin/departments',
      '/admin/users',
      '/admin/roles',
      '/approvals/templates',
      '/admin/ai-providers',
      '/admin/graph',
      '/admin/audit-logs',
    ]);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('hides menu entries and empty groups the role cannot access', () => {
    const groups = buildNavigationGroups(
      (permission) => permission === 'crm:lead:read' || permission === 'crm:lead:pool:read',
    );

    expect(groups.map((group) => group.label)).toEqual(['客户经营']);
    expect(groups[0].items.map((item) => item.path)).toEqual(['/crm/leads', '/crm/lifecycle']);
  });

  it('renders no business groups when every permission is missing', () => {
    expect(buildNavigationGroups(() => false)).toEqual([]);
  });

  it('shows a group when any one of its alternative permissions is granted', () => {
    const groups = buildNavigationGroups((permission) => permission === 'crm:customer:pool:read');

    expect(groups[0].items.map((item) => item.path)).toContain('/crm/lifecycle');
  });

  it('resolves breadcrumbs from the same grouped navigation data', () => {
    expect(navigationGroupForPath('/workspace')).toBe('工作台');
    expect(navigationGroupForPath('/crm/leads')).toBe('客户经营');
    expect(navigationGroupForPath('/finance/contracts')).toBe('合同与回款');
    expect(navigationGroupForPath('/approvals/detail/42')).toBe('合同与回款');
    expect(navigationGroupForPath('/documents')).toBe('文档与智能');
    expect(navigationGroupForPath('/business-overview')).toBe('经营分析');
    expect(navigationGroupForPath('/delivery')).toBe('客户运营');
    expect(navigationGroupForPath('/admin/roles/7')).toBe('系统管理');
    expect(navigationGroupForPath('/unknown')).toBe('工作空间');
  });
});

describe('navigation routes', () => {
  it('keeps every menu path reachable through the existing router records', () => {
    const router = createRouter({ history: createMemoryHistory(), routes });
    const routePaths = new Set(router.getRoutes().map((record) => record.path));
    const navigationPaths = [
      WORKSPACE_ITEM.path,
      ...NAVIGATION_GROUPS.flatMap((group) => group.items.map((item) => item.path)),
    ];

    for (const path of navigationPaths) {
      expect(routePaths.has(path), `missing route for ${path}`).toBe(true);
    }
  });
});
