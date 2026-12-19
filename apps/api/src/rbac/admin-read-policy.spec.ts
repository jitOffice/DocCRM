import { ADMIN_READ_RESOURCES } from './admin-read-policy';
import {
  DATA_SCOPE_RESOURCE_ACTIONS,
  SYSTEM_ADMIN_DATA_SCOPE_SEEDS,
} from './data-scope-policy';
import {
  PERMISSION_CODES,
  ROLE_DATA_SCOPE_SEEDS,
  ROLE_PERMISSION_SEEDS,
  SYSTEM_ADMIN_ROLE,
} from './rbac.constants';

describe('system administrator access policy', () => {
  it('registers existing business read codes without inventing service aliases', () => {
    for (const code of Object.values(ADMIN_READ_RESOURCES))
      expect(PERMISSION_CODES).toContain(code);
    expect(ADMIN_READ_RESOURCES.ticket).toBe('ops:ticket:read');
    expect(ADMIN_READ_RESOURCES).not.toHaveProperty('service');
  });

  it('grants every statically registered functional permission to the built-in administrator seed', () => {
    expect(ROLE_PERMISSION_SEEDS[SYSTEM_ADMIN_ROLE]).toEqual(PERMISSION_CODES);
    expect(ROLE_PERMISSION_SEEDS[SYSTEM_ADMIN_ROLE]).toEqual(
      expect.arrayContaining([
        'system:user:reset-password',
        'system:permission:read',
        'crm:contract:amend',
        'crm:contract:apply-amendment',
        'ops:delivery:accept',
        'ops:ticket:close',
        'approval:template:publish',
        'ai:provider:manage',
        'graph:manage',
      ]),
    );
  });

  it('seeds only real row-level business resources with ALL scopes', () => {
    const expected = Object.entries(DATA_SCOPE_RESOURCE_ACTIONS).flatMap(
      ([resourceCode, actions]) => actions.map((action) => `${resourceCode}:${action}`),
    );
    expect(SYSTEM_ADMIN_DATA_SCOPE_SEEDS.map((s) => `${s.resourceCode}:${s.action}`)).toEqual(
      expected,
    );
    expect(ROLE_DATA_SCOPE_SEEDS[SYSTEM_ADMIN_ROLE]).toHaveLength(expected.length);
    for (const scope of ROLE_DATA_SCOPE_SEEDS[SYSTEM_ADMIN_ROLE])
      expect(scope).toMatchObject({ scopeType: 'ALL', includeDescendants: false });
    expect(expected).not.toContain('approval:read');
    expect(expected).not.toContain('system:user:read');
  });
});
