import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppDataSource } from '../data-source';
import { PermissionEntity } from '../entities/permission.entity';
import { RoleEntity } from '../entities/role.entity';
import { RolePermissionEntity } from '../entities/role-permission.entity';
import { RoleDataScopeEntity } from '../entities/role-data-scope.entity';
import { syncSystemAdminPermissions } from '../../rbac/system-admin-sync';

export async function seedCrm(db: DataSource = AppDataSource): Promise<void> {
  if (!db.isInitialized) await db.initialize();
  await db.transaction(async (m) => {
    const resources = ['customer', 'contact', 'lead', 'opportunity', 'task', 'activity'];
    const actions = ['read', 'create', 'update', 'delete', 'share', 'assign'];
    const labels: Record<string, string> = {
      customer: '客户',
      contact: '联系人',
      lead: '线索',
      opportunity: '商机',
      task: '任务',
      activity: '跟进',
      read: '查看',
      create: '创建',
      update: '编辑',
      delete: '删除',
      share: '共享',
      assign: '分配负责人',
    };
    const pr = m.getRepository(PermissionEntity),
      rp = m.getRepository(RolePermissionEntity),
      sr = m.getRepository(RoleDataScopeEntity);
    const existingPermissions = await pr.find();
    const permissions = new Map(existingPermissions.map((p) => [p.code, p.id]));
    const missingPermissions = [];
    for (const resource of resources)
      for (const action of actions) {
        const code = 'crm:' + resource + ':' + action;
        if (permissions.has(code)) continue;
        const id = randomUUID();
        permissions.set(code, id);
        missingPermissions.push({
          id,
          code,
          name:
            action === 'assign'
              ? '分配' + labels[resource] + '负责人'
              : labels[action] + labels[resource],
          module: 'crm',
          action,
          description:
            action === 'assign'
              ? '将业务负责人转交给具备对应业务处理权限的人员，须同时配置数据范围'
              : 'CRM 功能权限，须同时配置数据范围',
          status: 'ACTIVE' as const,
        });
      }
    if (missingPermissions.length) await pr.insert(missingPermissions);
    const roles = await m.getRepository(RoleEntity).find();
    const existingGrants = new Set((await rp.find()).map((p) => p.roleId + ':' + p.permissionId));
    const existingScopes = new Set(
      (await sr.find()).map((p) => p.roleId + ':' + p.resourceCode + ':' + p.action),
    );
    const grants: Array<{ roleId: string; permissionId: string }> = [];
    const scopes: Array<{
      id: string;
      roleId: string;
      resourceCode: string;
      action: string;
      scopeType: 'SELF' | 'DEPARTMENT';
      includeDescendants: boolean;
    }> = [];
    for (const role of roles) {
      if (!['SALES', 'SALES_MANAGER', 'PRESALES', 'CUSTOMER_SUCCESS'].includes(role.code)) continue;
      for (const resource of resources)
        for (const action of actions) {
          const allowed =
            role.code === 'SALES' ||
            role.code === 'SALES_MANAGER' ||
            (role.code === 'PRESALES' &&
              ['customer', 'contact', 'opportunity', 'task', 'activity'].includes(resource) &&
              action === 'read') ||
            (role.code === 'CUSTOMER_SUCCESS' &&
              ['customer', 'contact', 'task', 'activity'].includes(resource) &&
              ['read', 'create', 'update'].includes(action));
          if (!allowed) continue;
          const permissionId = permissions.get('crm:' + resource + ':' + action)!;
          if (!existingGrants.has(role.id + ':' + permissionId))
            grants.push({ roleId: role.id, permissionId });
          if (!existingScopes.has(role.id + ':' + resource + ':' + action))
            scopes.push({
              id: randomUUID(),
              roleId: role.id,
              resourceCode: resource,
              action,
              scopeType: role.code === 'SALES_MANAGER' ? 'DEPARTMENT' : 'SELF',
              includeDescendants: role.code === 'SALES_MANAGER',
            });
        }
    }
    if (grants.length) await rp.insert(grants);
    if (scopes.length) await sr.insert(scopes);
    await syncSystemAdminPermissions(m);
  });
}
if (require.main === module)
  seedCrm()
    .then(() => console.log('CRM permission seed complete; SYS_ADMIN full access synchronized'))
    .finally(() => (AppDataSource.isInitialized ? AppDataSource.destroy() : undefined))
    .catch(() => {
      console.error('CRM permission seed failed');
      process.exitCode = 1;
    });
