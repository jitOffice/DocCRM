import request from 'supertest';
import { createTestApp, createTestUser } from '../test-app';
import { seedCrm } from '../../src/database/seeds/seed-crm';
import { RoleEntity } from '../../src/database/entities/role.entity';
import { UserRoleEntity } from '../../src/database/entities/user-role.entity';
import { RolePermissionEntity } from '../../src/database/entities/role-permission.entity';
import { PermissionEntity } from '../../src/database/entities/permission.entity';
import { RoleDataScopeEntity } from '../../src/database/entities/role-data-scope.entity';
import type { JitwordClient } from '../../src/jitword/jitword.client';

/** Reusable fixtures, guarded by createTestApp's doccrm_test / Redis 1 checks. */
export async function onlineDocumentsFixture(client: Partial<JitwordClient>) {
  const context = await createTestApp({ jitwordClient: client });
  await context.rbacSeed.seedDefaults();
  await seedCrm(context.dataSource);
  const db = context.dataSource;
  const password = 'Online-Document-Isolated-123!';
  const users = await Promise.all(
    ['a', 'b', 'c'].map((name) =>
      createTestUser(
        context,
        name + '@online-doccrm.test',
        password,
        '在线文档测试 ' + name.toUpperCase(),
      ),
    ),
  );
  const sales = await db.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
  const roles: RoleEntity[] = [];
  for (const edit of [false, true]) {
    const role = await db.getRepository(RoleEntity).save({
      code: edit ? 'ONLINE_EDITOR' : 'ONLINE_READER',
      name: edit ? '隔离编辑者' : '隔离查看者',
      status: 'ACTIVE',
      isSystem: false,
    });
    for (const action of edit ? ['read', 'update'] : ['read']) {
      const permission = await db
        .getRepository(PermissionEntity)
        .findOneByOrFail({ code: 'crm:customer:' + action });
      await db
        .getRepository(RolePermissionEntity)
        .insert({ roleId: role.id, permissionId: permission.id });
      await db.getRepository(RoleDataScopeEntity).save({
        roleId: role.id,
        resourceCode: 'customer',
        action,
        scopeType: 'ALL',
        includeDescendants: false,
      });
    }
    roles.push(role);
  }
  await db.getRepository(UserRoleEntity).insert(
    users.map((user, i) => ({
      userId: user.id,
      roleId: [sales.id, roles[0].id, roles[1].id][i],
    })),
  );
  const http = () => request(context.app.getHttpServer());
  const tokens: string[] = [];
  for (const user of users)
    tokens.push(
      (await http().post('/api/v1/auth/login').send({ email: user.email, password }).expect(200))
        .body.data.accessToken,
    );
  const customer = await http()
    .post('/api/v1/customers')
    .set('Authorization', 'Bearer ' + tokens[0])
    .send({
      name: 'JitWord 隔离验证客户',
      customerType: 'ENTERPRISE',
      status: 'PROSPECT',
      ownerId: users[0].id,
    })
    .expect(201);
  return { context, users, tokens, roles, password, customerId: customer.body.data.id as string };
}
