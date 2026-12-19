import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppDataSource } from '../data-source';
import { PermissionEntity } from '../entities/permission.entity';
import { RoleEntity } from '../entities/role.entity';
import { RolePermissionEntity } from '../entities/role-permission.entity';
import { RoleDataScopeEntity } from '../entities/role-data-scope.entity';
import { APPROVAL_PERSONAL_PERMISSIONS } from '../../approvals/approval.permissions';
import { AI_PERSONAL_PERMISSIONS } from '../../ai/ai.permissions';
import { syncSystemAdminPermissions } from '../../rbac/system-admin-sync';
export async function seedFinance(db: DataSource = AppDataSource): Promise<void> {
  if (!db.isInitialized) await db.initialize();
  await db.transaction(async (m) => {
    const roles = m.getRepository(RoleEntity);
    let finance = await roles.findOneBy({ code: 'FINANCE' });
    if (!finance)
      finance = await roles.save(
        roles.create({
          code: 'FINANCE',
          name: '财务人员',
          description:
            '付款计划、回款登记与核销；须管理员显式指派，默认本人范围及显式共享的业务资料。',
          status: 'ACTIVE',
          isSystem: false,
        }),
      );
    const allRoles = await roles.find(),
      roleMap = new Map(allRoles.map((r) => [r.code, r]));
    const pr = m.getRepository(PermissionEntity),
      grantRepo = m.getRepository(RolePermissionEntity),
      scopeRepo = m.getRepository(RoleDataScopeEntity);
    const permissions = new Map((await pr.find()).map((p) => [p.code, p.id]));
    const grants = new Set((await grantRepo.find()).map((p) => p.roleId + ':' + p.permissionId));
    const scopes = new Set(
      (await scopeRepo.find()).map((p) => p.roleId + ':' + p.resourceCode + ':' + p.action),
    );
    const labels: Record<string, string> = {
      quote: '报价',
      contract: '合同',
      payment: '回款与付款计划',
      read: '查看',
      create: '创建',
      update: '编辑',
      delete: '归档',
      share: '共享',
      record: '登记并核销',
      reverse: '冲销',
    };
    const definitions = [
      ...['quote', 'contract'].flatMap((resource) =>
        ['read', 'create', 'update', 'delete', 'share'].map((action) => ({ resource, action })),
      ),
      ...['read', 'create', 'update', 'record', 'reverse'].map((action) => ({
        resource: 'payment',
        action,
      })),
    ];
    const missing = [];
    for (const { resource, action } of definitions) {
      const code = 'crm:' + resource + ':' + action;
      if (!permissions.has(code)) {
        const id = randomUUID();
        permissions.set(code, id);
        missing.push({
          id,
          code,
          name: labels[action] + labels[resource],
          module: 'crm',
          action,
          description: '后端同时检查功能权限与数据范围',
          status: 'ACTIVE' as const,
        });
      }
    }
    if (missing.length) await pr.insert(missing);
    const newGrants: Array<{ roleId: string; permissionId: string }> = [];
    const newScopes: Array<{
      id: string;
      roleId: string;
      resourceCode: string;
      action: string;
      scopeType: 'SELF' | 'DEPARTMENT' | 'SHARED';
      includeDescendants: boolean;
    }> = [];
    const grant = (
      roleCode: string,
      resourceCode: string,
      action: string,
      scopeType: 'SELF' | 'DEPARTMENT' | 'SHARED',
    ) => {
      const role = roleMap.get(roleCode),
        permissionId = permissions.get('crm:' + resourceCode + ':' + action);
      if (!role || !permissionId) return;
      if (!grants.has(role.id + ':' + permissionId)) {
        newGrants.push({ roleId: role.id, permissionId });
        grants.add(role.id + ':' + permissionId);
      }
      const key = role.id + ':' + resourceCode + ':' + action;
      if (!scopes.has(key)) {
        newScopes.push({
          id: randomUUID(),
          roleId: role.id,
          resourceCode,
          action,
          scopeType,
          includeDescendants: scopeType === 'DEPARTMENT',
        });
        scopes.add(key);
      }
    };
    for (const code of ['SALES', 'SALES_MANAGER'])
      for (const resource of ['quote', 'contract'])
        for (const action of ['read', 'create', 'update', 'delete', 'share'])
          grant(code, resource, action, code === 'SALES_MANAGER' ? 'DEPARTMENT' : 'SELF');
    for (const action of ['read', 'create', 'update', 'record', 'reverse'])
      grant('FINANCE', 'payment', action, 'SELF');
    grant('FINANCE', 'contract', 'read', 'SHARED');
    grant('FINANCE', 'customer', 'read', 'SHARED');
    grant('LEGAL', 'contract', 'read', 'SELF');
    grant('LEGAL', 'customer', 'read', 'SHARED');
    grant('DELIVERY', 'contract', 'read', 'SELF');
    grant('DELIVERY', 'customer', 'read', 'SHARED');
    if (newGrants.length) await grantRepo.insert(newGrants);
    for (const code of [
      ...APPROVAL_PERSONAL_PERMISSIONS,
      ...AI_PERSONAL_PERMISSIONS,
      'graph:read',
      'bi:overview:read',
    ]) {
      const permissionId = permissions.get(code);
      if (permissionId && !grants.has(finance.id + ':' + permissionId))
        await grantRepo.insert({ roleId: finance.id, permissionId });
    }
    if (newScopes.length) await scopeRepo.insert(newScopes);
    await syncSystemAdminPermissions(m);
  });
}
if (require.main === module)
  seedFinance()
    .then(() =>
      console.log(
        'FINANCE role and permission catalog initialized; SYS_ADMIN full access synchronized',
      ),
    )
    .finally(() => (AppDataSource.isInitialized ? AppDataSource.destroy() : undefined))
    .catch(() => {
      console.error('Finance initialization failed; credentials omitted');
      process.exitCode = 1;
    });
