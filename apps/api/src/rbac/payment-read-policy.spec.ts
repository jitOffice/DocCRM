import { PERMISSION_CODES, ROLE_DATA_SCOPE_SEEDS, ROLE_PERMISSION_SEEDS } from './rbac.constants';

describe('sales payment read policy', () => {
  for (const role of ['SALES', 'SALES_MANAGER']) {
    it(role + ' receives read-only payment permission without write grants', () => {
      expect(PERMISSION_CODES).toContain('crm:payment:read');
      expect(ROLE_PERMISSION_SEEDS[role]).toContain('crm:payment:read');
      for (const write of [
        'crm:payment:create',
        'crm:payment:update',
        'crm:payment:record',
        'crm:payment:reverse',
      ])
        expect(ROLE_PERMISSION_SEEDS[role]).not.toContain(write);
    });

    it(role + ' uses an ALL payment read scope while contract read stays row-scoped', () => {
      expect(ROLE_DATA_SCOPE_SEEDS[role]).toContainEqual({
        resourceCode: 'payment',
        action: 'read',
        scopeType: 'ALL',
        includeDescendants: false,
      });
      expect(
        ROLE_DATA_SCOPE_SEEDS[role].find(
          (scope) => scope.resourceCode === 'contract' && scope.action === 'read',
        ),
      ).toMatchObject({
        scopeType: role === 'SALES' ? 'SELF' : 'DEPARTMENT',
      });
    });
  }
});
