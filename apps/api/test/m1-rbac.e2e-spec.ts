import request from 'supertest';
import { DataShareEntity } from '../src/database/entities/data-share.entity';
import { SYSTEM_ADMIN_DATA_SCOPE_SEEDS } from '../src/rbac/data-scope-policy';
import { createTestApp, type TestContext } from './test-app';

const ADMIN_EMAIL = 'm1-admin@doccrm.com';
const ADMIN_PASSWORD = 'M1-Admin-Pass-123!';
const PLAIN_EMAIL = 'm1-plain@doccrm.com';
const PLAIN_PASSWORD = 'M1-Plain-Pass-123!';

interface DepartmentResponse {
  id: string;
}

interface RoleResponse {
  id: string;
  code: string;
}

describe('M1-A organization and permission management', () => {
  let context: TestContext;
  let adminId: string;
  let adminToken: string;

  beforeAll(async () => {
    context = await createTestApp();
    const admin = await context.users.create({
      email: ADMIN_EMAIL,
      username: 'm1_admin',
      passwordHash: await context.passwords.hash(ADMIN_PASSWORD),
      displayName: 'M1 系统管理员',
    });
    adminId = admin.id;
    await context.rbacSeed.seedDefaults(ADMIN_EMAIL);
    await context.users.create({
      email: PLAIN_EMAIL,
      username: 'm1_plain',
      passwordHash: await context.passwords.hash(PLAIN_PASSWORD),
      displayName: '普通用户',
    });
    adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  afterAll(async () => {
    await context.app.close();
  });

  async function login(email: string, password: string): Promise<string> {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return response.body.data.accessToken as string;
  }

  function http() {
    return request(context.app.getHttpServer());
  }

  function auth(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  async function roleId(code: string): Promise<string> {
    const rows = await context.dataSource.query<Array<{ id: string }>>(
      'SELECT id FROM sys_role WHERE code = ?',
      [code],
    );

    return rows[0].id;
  }

  async function createDepartment(
    name: string,
    code: string,
    type: 'COMPANY' | 'DEPARTMENT' | 'TEAM',
    parentId: string | null,
  ): Promise<string> {
    const response = await http()
      .post('/api/v1/admin/departments')
      .set(auth(adminToken))
      .send({ name, code, type, parentId })
      .expect(201);

    return (response.body.data as DepartmentResponse).id;
  }

  async function createUser(input: {
    username: string;
    email: string;
    displayName?: string;
    password?: string;
    primaryDepartmentId?: string | null;
    roleIds?: string[];
  }): Promise<{ id: string; email: string; password: string }> {
    const password = input.password ?? 'M1-User-Pass-123!';
    const response = await http()
      .post('/api/v1/admin/users')
      .set(auth(adminToken))
      .send({
        username: input.username,
        email: input.email,
        displayName: input.displayName ?? input.username,
        password,
        primaryDepartmentId: input.primaryDepartmentId ?? null,
      })
      .expect(201);
    const id = response.body.data.id as string;

    if ((input.roleIds ?? []).length > 0) {
      await http()
        .post(`/api/v1/admin/users/${id}/roles`)
        .set(auth(adminToken))
        .send({ roleIds: input.roleIds })
        .expect(200);
    }

    return { id, email: input.email, password };
  }

  it('seed initializes seven roles, the permission dictionary and links the existing admin', async () => {
    const [roles] = await context.dataSource.query<Array<{ total: string }>>(
      'SELECT COUNT(*) AS total FROM sys_role',
    );
    const [permissions] = await context.dataSource.query<Array<{ total: string }>>(
      'SELECT COUNT(*) AS total FROM sys_permission',
    );
    const [adminRoles] = await context.dataSource.query<Array<{ total: string }>>(
      `SELECT COUNT(*) AS total FROM sys_user_role user_role
       INNER JOIN sys_role role ON role.id = user_role.role_id
       WHERE user_role.user_id = ? AND role.code = 'SYS_ADMIN'`,
      [adminId],
    );

    expect(Number(roles.total)).toBe(7);
    // Company READ registers nine existing CRM/finance codes in the default catalog.
    expect(Number(permissions.total)).toBe(68);
    const closeout = await context.dataSource.query<Array<{ code: string }>>(
      "SELECT code FROM sys_permission WHERE code IN ('crm:contract:amend','crm:contract:apply-amendment','bi:overview:read','ops:delivery:reassign')",
    );
    expect(closeout).toHaveLength(4);
    const addedPermissions = await context.dataSource.query<Array<{ code: string }>>(
      "SELECT code FROM sys_permission WHERE module IN ('ai','graph') ORDER BY code",
    );
    expect(addedPermissions.map((row) => row.code)).toEqual([
      'ai:logs:read',
      'ai:provider:manage',
      'ai:provider:read',
      'ai:provider:test',
      'ai:workspace:use',
      'graph:manage',
      'graph:read',
    ]);
    expect(Number(adminRoles.total)).toBe(1);
  });

  it('returns 401 for unauthenticated administration APIs', async () => {
    const response = await http().get('/api/v1/admin/users').expect(401);
    expect(response.body.code).toBe(40100);
  });

  it('returns 403 for an authenticated user without the required function permission', async () => {
    const token = await login(PLAIN_EMAIL, PLAIN_PASSWORD);
    const response = await http().get('/api/v1/admin/users').set(auth(token)).expect(403);

    expect(response.body.code).toBe(40300);
    expect(response.body.message).toBe('没有访问该资源的权限');

    const failedAudit = await context.dataSource.query<Array<{ action: string; result: string }>>(
      `SELECT action, result FROM sys_operation_log
       WHERE action = 'authz.denied' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(failedAudit[0]).toEqual(
      expect.objectContaining({ action: 'authz.denied', result: 'FAILURE' }),
    );
  });

  it('separates user creation from role assignment to prevent privilege escalation', async () => {
    const creatorRole = await http()
      .post('/api/v1/admin/roles')
      .set(auth(adminToken))
      .send({ code: 'M1_USER_CREATOR', name: '用户创建者' })
      .expect(201);
    const creatorRoleId = creatorRole.body.data.id as string;
    await http()
      .put(`/api/v1/admin/roles/${creatorRoleId}/permissions`)
      .set(auth(adminToken))
      .send({ permissionCodes: ['system:user:create', 'system:user:read'] })
      .expect(200);
    const creator = await createUser({
      username: 'm1_creator',
      email: 'm1-creator@doccrm.com',
      roleIds: [creatorRoleId],
    });
    const creatorToken = await login(creator.email, creator.password);

    await http()
      .post('/api/v1/admin/users')
      .set(auth(creatorToken))
      .send({
        username: 'm1_smuggled_roles',
        email: 'm1-smuggled@doccrm.com',
        displayName: '越权尝试',
        password: 'M1-Smuggle-Pass-123!',
        roleIds: [await roleId('SYS_ADMIN')],
      })
      .expect(400);

    const created = await http()
      .post('/api/v1/admin/users')
      .set(auth(creatorToken))
      .send({
        username: 'm1_no_role_user',
        email: 'm1-no-role@doccrm.com',
        displayName: '无角色用户',
        password: 'M1-No-Role-Pass-123!',
      })
      .expect(201);
    const createdId = created.body.data.id as string;

    await http()
      .post(`/api/v1/admin/users/${createdId}/roles`)
      .set(auth(creatorToken))
      .send({ roleIds: [await roleId('SYS_ADMIN')] })
      .expect(403);
  });

  it('returns the complete current-user profile with roles, permissions and data scopes', async () => {
    const response = await http().get('/api/v1/auth/me').set(auth(adminToken)).expect(200);

    expect(response.body.data.email).toBe(ADMIN_EMAIL);
    expect(response.body.data.roles.map((role: RoleResponse) => role.code)).toContain('SYS_ADMIN');
    expect(response.body.data.permissions).toContain('system:user:read');
    expect(response.body.data.permissions).toContain('system:audit:read');
    expect(response.body.data.permissions).toContain('crm:customer:create');
    expect(response.body.data.permissions).toContain('ops:delivery:reassign');
    expect(response.body.data.dataScopes).toHaveLength(SYSTEM_ADMIN_DATA_SCOPE_SEEDS.length);
    expect(
      response.body.data.dataScopes.every(
        (scope: { scopeType: string; includeDescendants: boolean }) =>
          scope.scopeType === 'ALL' && !scope.includeDescendants,
      ),
    ).toBe(true);
    expect(JSON.stringify(response.body.data)).not.toContain('password');
  });

  it('creates, updates, assigns multiple roles and rejects duplicate usernames and emails', async () => {
    const companyId = await createDepartment('M1 用户测试公司', 'M1_USER_COMPANY', 'COMPANY', null);
    const departmentId = await createDepartment(
      'M1 用户测试部门',
      'M1_USER_DEPARTMENT',
      'DEPARTMENT',
      companyId,
    );
    const salesRoleId = await roleId('SALES');
    const legalRoleId = await roleId('LEGAL');
    const user = await createUser({
      username: 'm1_sales_user',
      email: 'm1-sales@doccrm.com',
      displayName: '销售甲',
      primaryDepartmentId: departmentId,
      roleIds: [salesRoleId],
    });

    const detail = await http()
      .get(`/api/v1/admin/users/${user.id}`)
      .set(auth(adminToken))
      .expect(200);
    expect(detail.body.data.primaryDepartment.id).toBe(departmentId);
    expect(detail.body.data.roles.map((role: RoleResponse) => role.code)).toEqual(['SALES']);

    const updated = await http()
      .patch(`/api/v1/admin/users/${user.id}`)
      .set(auth(adminToken))
      .send({ displayName: '销售甲（更新）', phone: '13800138000' })
      .expect(200);
    expect(updated.body.data.displayName).toBe('销售甲（更新）');
    expect(updated.body.data.phone).toBe('13800138000');

    const assigned = await http()
      .post(`/api/v1/admin/users/${user.id}/roles`)
      .set(auth(adminToken))
      .send({ roleIds: [salesRoleId, legalRoleId] })
      .expect(200);
    expect(assigned.body.data.roles.map((role: RoleResponse) => role.code).sort()).toEqual([
      'LEGAL',
      'SALES',
    ]);

    await http()
      .post('/api/v1/admin/users')
      .set(auth(adminToken))
      .send({
        username: 'm1_sales_user',
        email: 'm1-duplicate-username@doccrm.com',
        displayName: '重复用户名',
        password: 'M1-Duplicate-Pass-123!',
      })
      .expect(409);

    await http()
      .post('/api/v1/admin/users')
      .set(auth(adminToken))
      .send({
        username: 'm1_duplicate_email',
        email: 'm1-sales@doccrm.com',
        displayName: '重复邮箱',
        password: 'M1-Duplicate-Pass-123!',
      })
      .expect(409);
  });

  it('disables a user, invalidates the old access and refresh sessions, and enables the account again', async () => {
    const user = await createUser({
      username: 'm1_disable_user',
      email: 'm1-disable@doccrm.com',
    });
    const agent = request.agent(context.app.getHttpServer());
    const loginResponse = await agent
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password })
      .expect(200);
    const token = loginResponse.body.data.accessToken as string;

    await http().post(`/api/v1/admin/users/${user.id}/disable`).set(auth(adminToken)).expect(200);

    await http().get('/api/v1/auth/me').set(auth(token)).expect(401);
    await agent.post('/api/v1/auth/refresh').expect(401);

    await http().post(`/api/v1/admin/users/${user.id}/enable`).set(auth(adminToken)).expect(200);

    await http().get('/api/v1/auth/me').set(auth(token)).expect(401);
    const relogin = await http()
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: user.password })
      .expect(200);
    expect(relogin.body.data.accessToken).toEqual(expect.any(String));
  });

  it('prevents self-disable and protects the last active system administrator', async () => {
    await http().post(`/api/v1/admin/users/${adminId}/disable`).set(auth(adminToken)).expect(400);

    await http()
      .post(`/api/v1/admin/users/${adminId}/roles`)
      .set(auth(adminToken))
      .send({ roleIds: [] })
      .expect(409);
  });

  it('builds a department tree, rejects cycles and type violations, and blocks deletion with children or members', async () => {
    const companyId = await createDepartment('M1 组织公司', 'M1_ORG_COMPANY', 'COMPANY', null);
    const departmentAId = await createDepartment(
      'M1 部门 A',
      'M1_ORG_DEPT_A',
      'DEPARTMENT',
      companyId,
    );
    const departmentBId = await createDepartment(
      'M1 部门 B',
      'M1_ORG_DEPT_B',
      'DEPARTMENT',
      departmentAId,
    );
    const teamId = await createDepartment('M1 团队', 'M1_ORG_TEAM', 'TEAM', departmentBId);

    await http()
      .post('/api/v1/admin/departments')
      .set(auth(adminToken))
      .send({ name: '非法团队', code: 'M1_ORG_BAD_TEAM', type: 'TEAM', parentId: companyId })
      .expect(400);

    await http()
      .patch(`/api/v1/admin/departments/${departmentAId}`)
      .set(auth(adminToken))
      .send({ parentId: departmentBId })
      .expect(400);

    await http()
      .delete(`/api/v1/admin/departments/${departmentBId}`)
      .set(auth(adminToken))
      .expect(409);

    const user = await createUser({
      username: 'm1_team_member',
      email: 'm1-team-member@doccrm.com',
      primaryDepartmentId: departmentBId,
    });
    await http()
      .post(`/api/v1/admin/departments/${teamId}/members`)
      .set(auth(adminToken))
      .send({ userIds: [user.id] })
      .expect(200);

    const members = await http()
      .get(`/api/v1/admin/departments/${teamId}/members`)
      .set(auth(adminToken))
      .expect(200);
    expect(members.body.data.map((item: { id: string }) => item.id)).toContain(user.id);

    await http().delete(`/api/v1/admin/departments/${teamId}`).set(auth(adminToken)).expect(409);

    await http()
      .delete(`/api/v1/admin/departments/${teamId}/members/${user.id}`)
      .set(auth(adminToken))
      .expect(200);

    await http()
      .post(`/api/v1/admin/departments/${teamId}/disable`)
      .set(auth(adminToken))
      .expect(200);
    await http()
      .post(`/api/v1/admin/departments/${teamId}/enable`)
      .set(auth(adminToken))
      .expect(200);
  });

  it('creates roles, replaces permissions and data scopes, and protects system roles', async () => {
    const createResponse = await http()
      .post('/api/v1/admin/roles')
      .set(auth(adminToken))
      .send({
        code: 'M1_TEST_ROLE',
        name: 'M1 测试角色',
        description: '用于 M1 集成测试',
      })
      .expect(201);
    const role = createResponse.body.data as RoleResponse;

    await http()
      .post('/api/v1/admin/roles')
      .set(auth(adminToken))
      .send({ code: 'M1_TEST_ROLE', name: '重复角色' })
      .expect(409);

    const initialPermissions = await http()
      .get(`/api/v1/admin/roles/${role.id}/permissions`)
      .set(auth(adminToken))
      .expect(200);
    expect(initialPermissions.body.data.permissionCodes).toEqual([]);

    const setPermissions = await http()
      .put(`/api/v1/admin/roles/${role.id}/permissions`)
      .set(auth(adminToken))
      .send({ permissionCodes: ['system:user:read', 'system:department:read'] })
      .expect(200);
    expect(setPermissions.body.data.permissionCodes.sort()).toEqual([
      'system:department:read',
      'system:user:read',
    ]);

    const scopes = await http()
      .put(`/api/v1/admin/roles/${role.id}/data-scopes`)
      .set(auth(adminToken))
      .send({
        scopes: [
          { resourceCode: 'customer', action: 'read', scopeType: 'SELF' },
          {
            resourceCode: 'opportunity',
            action: 'read',
            scopeType: 'DEPARTMENT',
            includeDescendants: true,
          },
        ],
      })
      .expect(200);
    expect(scopes.body.data).toHaveLength(2);

    const systemAdminRoleId = await roleId('SYS_ADMIN');
    await http()
      .patch(`/api/v1/admin/roles/${systemAdminRoleId}`)
      .set(auth(adminToken))
      .send({ status: 'DISABLED' })
      .expect(400);

    const updated = await http()
      .patch(`/api/v1/admin/roles/${role.id}`)
      .set(auth(adminToken))
      .send({ name: 'M1 测试角色（更新）' })
      .expect(200);
    expect(updated.body.data.name).toBe('M1 测试角色（更新）');
  });

  it('applies role permission changes immediately without waiting for token expiry', async () => {
    const roleResponse = await http()
      .post('/api/v1/admin/roles')
      .set(auth(adminToken))
      .send({ code: 'M1_IMMEDIATE_ROLE', name: '即时权限角色' })
      .expect(201);
    const role = roleResponse.body.data as RoleResponse;
    await http()
      .put(`/api/v1/admin/roles/${role.id}/permissions`)
      .set(auth(adminToken))
      .send({ permissionCodes: ['system:user:read'] })
      .expect(200);
    const user = await createUser({
      username: 'm1_immediate_user',
      email: 'm1-immediate@doccrm.com',
      roleIds: [role.id],
    });
    const token = await login(user.email, user.password);

    await http().get('/api/v1/admin/users').set(auth(token)).expect(200);

    await http()
      .put(`/api/v1/admin/roles/${role.id}/permissions`)
      .set(auth(adminToken))
      .send({ permissionCodes: [] })
      .expect(200);

    await http().get('/api/v1/admin/users').set(auth(token)).expect(403);
  });

  it('combines functional permissions from multiple roles but intersects data scopes restrictively', async () => {
    const companyId = await createDepartment('M1 数据公司', 'M1_SCOPE_COMPANY', 'COMPANY', null);
    const departmentId = await createDepartment(
      'M1 数据部门',
      'M1_SCOPE_DEPARTMENT',
      'DEPARTMENT',
      companyId,
    );
    const childDepartmentId = await createDepartment(
      'M1 数据子部门',
      'M1_SCOPE_CHILD',
      'DEPARTMENT',
      departmentId,
    );
    const otherDepartmentId = await createDepartment(
      'M1 其他部门',
      'M1_SCOPE_OTHER',
      'DEPARTMENT',
      companyId,
    );
    const manager = await createUser({
      username: 'm1_scope_manager',
      email: 'm1-scope-manager@doccrm.com',
      primaryDepartmentId: departmentId,
      roleIds: [await roleId('SALES_MANAGER')],
    });
    const sales = await createUser({
      username: 'm1_scope_sales',
      email: 'm1-scope-sales@doccrm.com',
      primaryDepartmentId: departmentId,
      roleIds: [await roleId('SALES')],
    });
    const multiRole = await createUser({
      username: 'm1_scope_multi',
      email: 'm1-scope-multi@doccrm.com',
      primaryDepartmentId: departmentId,
      roleIds: [await roleId('SALES'), await roleId('SALES_MANAGER')],
    });
    const outsider = await createUser({
      username: 'm1_scope_outsider',
      email: 'm1-scope-outsider@doccrm.com',
      primaryDepartmentId: otherDepartmentId,
      roleIds: [await roleId('SALES_MANAGER')],
    });

    expect(
      await context.dataScopes.canAccess(manager.id, 'customer', 'read', {
        ownerUserId: sales.id,
        departmentId: childDepartmentId,
      }),
    ).toBe(true);

    await http()
      .post(`/api/v1/admin/departments/${childDepartmentId}/disable`)
      .set(auth(adminToken))
      .expect(200);

    expect(
      await context.dataScopes.canAccess(manager.id, 'customer', 'read', {
        ownerUserId: sales.id,
        departmentId: childDepartmentId,
      }),
    ).toBe(false);

    await http()
      .post(`/api/v1/admin/departments/${childDepartmentId}/enable`)
      .set(auth(adminToken))
      .expect(200);

    expect(
      await context.dataScopes.canAccess(sales.id, 'customer', 'read', {
        ownerUserId: sales.id,
        departmentId,
      }),
    ).toBe(true);

    expect(
      await context.dataScopes.canAccess(sales.id, 'customer', 'read', {
        ownerUserId: manager.id,
        departmentId,
      }),
    ).toBe(false);

    expect(
      await context.dataScopes.canAccess(multiRole.id, 'customer', 'read', {
        ownerUserId: sales.id,
        departmentId,
      }),
    ).toBe(false);

    expect(
      await context.dataScopes.canAccess(multiRole.id, 'customer', 'read', {
        ownerUserId: multiRole.id,
        departmentId,
      }),
    ).toBe(true);

    expect(
      await context.dataScopes.canAccess(outsider.id, 'customer', 'read', {
        ownerUserId: sales.id,
        departmentId,
      }),
    ).toBe(false);

    expect(
      await context.dataScopes.canAccess(adminId, 'customer', 'read', {
        ownerUserId: adminId,
        departmentId,
        resourceId: 'customer-1',
      }),
    ).toBe(true);

    const defaultDenyRole = await http()
      .post('/api/v1/admin/roles')
      .set(auth(adminToken))
      .send({ code: 'M1_DEFAULT_DENY', name: '默认拒绝角色' })
      .expect(201);
    const defaultDenyUser = await createUser({
      username: 'm1_default_deny',
      email: 'm1-default-deny@doccrm.com',
      roleIds: [defaultDenyRole.body.data.id as string],
    });
    expect(
      await context.dataScopes.getEffectiveScope(defaultDenyUser.id, 'customer', 'read'),
    ).toBeNull();
    expect(
      await context.dataScopes.canAccess(defaultDenyUser.id, 'customer', 'read', {
        ownerUserId: defaultDenyUser.id,
      }),
    ).toBe(false);

    const sharedRole = await http()
      .post('/api/v1/admin/roles')
      .set(auth(adminToken))
      .send({ code: 'M1_SHARED_ROLE', name: '共享角色' })
      .expect(201);
    await http()
      .put(`/api/v1/admin/roles/${sharedRole.body.data.id}/data-scopes`)
      .set(auth(adminToken))
      .send({
        scopes: [{ resourceCode: 'customer', action: 'read', scopeType: 'SHARED' }],
      })
      .expect(200);
    const sharedUser = await createUser({
      username: 'm1_shared_user',
      email: 'm1-shared@doccrm.com',
      roleIds: [sharedRole.body.data.id as string],
    });

    expect(
      await context.dataScopes.canAccess(sharedUser.id, 'customer', 'read', {
        ownerUserId: manager.id,
        resourceId: 'customer-shared-1',
      }),
    ).toBe(false);

    await context.dataSource.getRepository(DataShareEntity).insert({
      resourceCode: 'customer',
      resourceId: 'customer-shared-1',
      action: 'read',
      granteeType: 'USER',
      granteeId: sharedUser.id,
      grantedBy: adminId,
      expiresAt: null,
    });

    expect(
      await context.dataScopes.canAccess(sharedUser.id, 'customer', 'read', {
        ownerUserId: manager.id,
        resourceId: 'customer-shared-1',
      }),
    ).toBe(true);

    await context.dataSource.getRepository(DataShareEntity).insert({
      resourceCode: 'customer',
      resourceId: 'customer-expired-1',
      action: 'read',
      granteeType: 'USER',
      granteeId: sharedUser.id,
      grantedBy: adminId,
      expiresAt: new Date(Date.now() - 60_000),
    });

    expect(
      await context.dataScopes.canAccess(sharedUser.id, 'customer', 'read', {
        ownerUserId: manager.id,
        resourceId: 'customer-expired-1',
      }),
    ).toBe(false);
  });

  it('recomputes department scope immediately after a user changes primary department', async () => {
    const companyId = await createDepartment('M1 移动公司', 'M1_MOVE_COMPANY', 'COMPANY', null);
    const departmentOneId = await createDepartment(
      'M1 移动部门一',
      'M1_MOVE_DEPT_ONE',
      'DEPARTMENT',
      companyId,
    );
    const departmentTwoId = await createDepartment(
      'M1 移动部门二',
      'M1_MOVE_DEPT_TWO',
      'DEPARTMENT',
      companyId,
    );
    const user = await createUser({
      username: 'm1_move_user',
      email: 'm1-move@doccrm.com',
      primaryDepartmentId: departmentOneId,
      roleIds: [await roleId('SALES_MANAGER')],
    });

    expect(
      await context.dataScopes.canAccess(user.id, 'customer', 'read', {
        ownerUserId: user.id,
        departmentId: departmentOneId,
      }),
    ).toBe(true);

    await http()
      .patch(`/api/v1/admin/users/${user.id}`)
      .set(auth(adminToken))
      .send({ primaryDepartmentId: departmentTwoId })
      .expect(200);

    expect(
      await context.dataScopes.canAccess(user.id, 'customer', 'read', {
        ownerUserId: user.id,
        departmentId: departmentOneId,
      }),
    ).toBe(false);

    expect(
      await context.dataScopes.canAccess(user.id, 'customer', 'read', {
        ownerUserId: user.id,
        departmentId: departmentTwoId,
      }),
    ).toBe(true);
  });

  it('writes auditable, redacted records and restricts audit queries to authorized users', async () => {
    const plainToken = await login(PLAIN_EMAIL, PLAIN_PASSWORD);
    await http().get('/api/v1/admin/audit-logs').set(auth(plainToken)).expect(403);

    const response = await http()
      .get('/api/v1/admin/audit-logs?action=system.user.created&page=1&pageSize=50')
      .set(auth(adminToken))
      .expect(200);

    expect(response.body.data.items.length).toBeGreaterThan(0);
    expect(
      response.body.data.items.some(
        (item: { action: string }) => item.action === 'system.user.created',
      ),
    ).toBe(true);
    expect(JSON.stringify(response.body.data)).not.toContain('M1-User-Pass-123!');
    expect(JSON.stringify(response.body.data)).not.toContain('passwordHash');

    const roleAudit = await http()
      .get('/api/v1/admin/audit-logs?action=system.role.&page=1&pageSize=50')
      .set(auth(adminToken))
      .expect(200);
    expect(roleAudit.body.data.items.length).toBeGreaterThan(0);

    const failureAudit = await http()
      .get('/api/v1/admin/audit-logs?result=FAILURE&page=1&pageSize=50')
      .set(auth(adminToken))
      .expect(200);
    expect(
      failureAudit.body.data.items.some(
        (item: { action: string; result: string }) =>
          item.action === 'authz.denied' && item.result === 'FAILURE',
      ),
    ).toBe(true);
  });
});
