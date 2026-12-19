import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DeliveryAssigneesDto } from './delivery.dto';

// SQL expressions below are internal constants; all request values are bound parameters.
type Target = { id: string; owner: string; department: string; team: string };
@Injectable()
export class AssigneeQueryService {
  constructor(private readonly db: DataSource) {}
  private permission(user: string, code: string) {
    return `EXISTS(SELECT 1 FROM permission_grants pg WHERE pg.user_id=${user} AND pg.code='${code}')`;
  }
  private access(user: string, resource: string, action: string, t: Target) {
    const admin = `EXISTS(SELECT 1 FROM admin_users au WHERE au.user_id=${user})`;
    const policies = `FROM scope_grants s WHERE s.user_id=${user} AND s.role_code<>'SYS_ADMIN' AND s.resource_code='${resource}' AND s.action='${action}'`;
    const member = (dept: string) =>
      `EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=${user} AND m.department_id=${dept})`;
    const valid = `(s.scope_type='ALL'
      OR (s.scope_type='SELF' AND ${t.owner}=${user})
      OR (s.scope_type='DEPARTMENT' AND (
        (s.include_descendants=0 AND ${member(t.department)}) OR
        (s.include_descendants=1 AND EXISTS(SELECT 1 FROM memberships m JOIN descendants d ON d.root=m.department_id
          WHERE m.user_id=${user} AND d.id=${t.department}))))
      OR (s.scope_type='TEAM' AND EXISTS(SELECT 1 FROM memberships m JOIN active_departments d ON d.id=m.department_id AND d.type='TEAM'
        WHERE m.user_id=${user} AND (d.id=${t.team} OR d.id=${t.department}
          OR EXISTS(SELECT 1 FROM memberships om WHERE om.user_id=${t.owner} AND om.department_id=d.id))))
      OR (s.scope_type='SHARED' AND EXISTS(SELECT 1 FROM sys_data_share sh
        WHERE sh.resource_code='${resource}' AND sh.action='${action}' AND sh.resource_id=${t.id}
        AND (sh.expires_at IS NULL OR sh.expires_at>UTC_TIMESTAMP(6))
        AND ((sh.grantee_type='USER' AND sh.grantee_id=${user})
          OR (sh.grantee_type='DEPARTMENT' AND ${member('sh.grantee_id')})))))`;
    const adminAll =
      action === 'read'
        ? `EXISTS(SELECT 1 FROM scope_grants s WHERE s.user_id=${user} AND s.role_code='SYS_ADMIN'
      AND s.resource_code='${resource}' AND s.action='read' AND s.scope_type='ALL'
      AND EXISTS(SELECT 1 FROM permission_grants pg WHERE pg.user_id=s.user_id AND pg.role_id=s.role_id
        AND pg.code='${['ticket', 'delivery', 'success'].includes(resource) ? 'ops:' : 'crm:'}${resource}:read'))`
        : 'FALSE';
    return `(${this.permission(user, (['ticket', 'delivery', 'success'].includes(resource) ? 'ops:' : 'crm:') + resource + ':' + action)}
      AND (${adminAll} OR (${action === 'read' ? 'TRUE' : 'NOT ' + admin}
        AND EXISTS(SELECT 1 ${policies}) AND NOT EXISTS(SELECT 1 ${policies} AND NOT COALESCE(${valid},FALSE))) ))`;
  }
  private parent(user: string, table: string, resource: string, id: string): string {
    const a = 'parent_' + resource;
    const target = {
      id: a + '.id',
      owner: a + '.owner_id',
      department: a + '.department_id',
      team: a + '.team_id',
    };
    return `EXISTS(SELECT 1 FROM ${table} ${a} WHERE ${a}.id=${id} AND ${a}.deleted_at IS NULL
      AND ${this.access(user, resource, 'read', target)} ${['contract', 'contact'].includes(resource) ? 'AND ' + this.parent(user, 'customer', 'customer', a + '.customer_id') : ''}
      ${resource === 'delivery' ? 'AND ' + this.parent(user, 'contract', 'contract', a + '.contract_id') : ''})`;
  }
  private async isSystemAdmin(userId: string): Promise<boolean> {
    const rows = (await this.db.query(
      "SELECT 1 FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id WHERE ur.user_id=? AND r.code='SYS_ADMIN' AND r.status='ACTIVE' LIMIT 1",
      [userId],
    )) as unknown[];
    return rows.length > 0;
  }
  async list(
    kind: 'ticket' | 'delivery',
    row: {
      id: string;
      contractId?: string | null;
      customerId?: string;
      contactId?: string | null;
      deliveryId?: string | null;
    },
    actor: string,
    dto: DeliveryAssigneesDto,
  ) {
    if (await this.isSystemAdmin(actor)) return this.adminCandidates(kind, dto);
    return this.scopedCandidates(kind, row, actor, dto);
  }
  private async adminCandidates(
    kind: 'ticket' | 'delivery',
    dto: DeliveryAssigneesDto,
  ) {
    const required =
      kind === 'ticket'
        ? ['ops:ticket:read', 'ops:ticket:update', 'ops:ticket:accept']
        : ['ops:delivery:read', 'ops:delivery:update'];
    const filters: string[] = [];
    const filterParams: unknown[] = [];
    if (dto.q?.trim()) {
      const search = '%' + dto.q.trim() + '%';
      filters.push(
        '(u.display_name LIKE ? OR d.name LIKE ?' + (kind === 'delivery' ? ' OR v.name LIKE ?' : '') + ')',
      );
      filterParams.push(search, search);
      if (kind === 'delivery') filterParams.push(search);
    }
    if (dto.departmentId) {
      filters.push(kind === 'ticket' ? 'u.primary_department_id=?' : 'd.id=?');
      filterParams.push(dto.departmentId);
    }
    if (dto.teamId) {
      filters.push(
        kind === 'delivery'
          ? 'v.id=?'
          : "EXISTS(SELECT 1 FROM sys_department_member tm JOIN sys_department td ON td.id=tm.department_id AND td.type='TEAM' AND td.status='ACTIVE' AND td.deleted_at IS NULL WHERE tm.user_id=u.id AND tm.department_id=?)",
      );
      filterParams.push(dto.teamId);
    }
    const cte = `WITH active_departments AS (SELECT * FROM sys_department WHERE status='ACTIVE' AND deleted_at IS NULL),
      permission_grants AS (SELECT DISTINCT ur.user_id,r.id role_id,p.code FROM sys_user_role ur
        JOIN sys_role r ON r.id=ur.role_id AND r.status='ACTIVE'
        JOIN sys_role_permission rp ON rp.role_id=r.id JOIN sys_permission p ON p.id=rp.permission_id AND p.status='ACTIVE'),
      candidates AS (SELECT DISTINCT u.id id,u.id ownerId,u.display_name name,
        ${kind === 'ticket' ? 'd.id' : 'd.id'} departmentId,d.name departmentName,
        ${kind === 'delivery' ? 'v.id' : 'NULL'} teamId,${kind === 'delivery' ? 'v.name' : 'NULL'} teamName
        FROM sys_user u ${
          kind === 'ticket'
            ? 'LEFT JOIN active_departments d ON d.id=u.primary_department_id'
            : `JOIN active_departments d ON d.type<>'TEAM' AND (d.id=u.primary_department_id OR EXISTS(SELECT 1 FROM sys_department_member dm WHERE dm.user_id=u.id AND dm.department_id=d.id))
        JOIN (SELECT NULL id,NULL name,NULL parent_id UNION ALL SELECT id,name,parent_id FROM active_departments WHERE type='TEAM') v
        ON (v.id IS NULL OR (v.parent_id=d.id AND EXISTS(SELECT 1 FROM sys_department_member tm WHERE tm.user_id=u.id AND tm.department_id=v.id)))`
        }
        WHERE u.status='ACTIVE' AND u.deleted_at IS NULL ${kind === 'ticket' ? 'AND (u.primary_department_id IS NULL OR d.id IS NOT NULL)' : ''}
        AND (SELECT COUNT(DISTINCT pg.code) FROM permission_grants pg WHERE pg.user_id=u.id AND pg.code IN (${required.map(() => '?').join(',')}))=?
        ${filters.length ? 'AND ' + filters.join(' AND ') : ''})`;
    const countParams = [...required, required.length, ...filterParams];
    const itemParams = [...countParams, dto.pageSize, (dto.page - 1) * dto.pageSize];
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const [count] = await m.query(cte + ' SELECT COUNT(*) total FROM candidates', countParams);
      const items = await m.query(
        cte + ' SELECT * FROM candidates ORDER BY name,id,departmentId,teamId LIMIT ? OFFSET ?',
        itemParams,
      );
      return {
        items: items.map((r: any) => ({
          ...r,
          key: [r.ownerId, r.departmentId, r.teamId || ''].join(':'),
        })),
        total: Number(count.total),
        page: dto.page,
        pageSize: dto.pageSize,
      };
    });
  }
  private async scopedCandidates(
    kind: 'ticket' | 'delivery',
    row: {
      id: string;
      contractId?: string | null;
      customerId?: string;
      contactId?: string | null;
      deliveryId?: string | null;
    },
    actor: string,
    dto: DeliveryAssigneesDto,
  ) {
    const params: Record<string, unknown> = {
      candidate_actor: actor,
      candidate_id: row.id,
      candidate_contract: row.contractId,
      candidate_customer: row.customerId,
      candidate_contact: row.contactId,
      candidate_delivery: row.deliveryId,
      candidate_search: '%' + (dto.q?.trim() || '') + '%',
      candidate_department: dto.departmentId,
      candidate_team: dto.teamId,
      candidate_limit: dto.pageSize,
      candidate_offset: (dto.page - 1) * dto.pageSize,
    };
    const target = {
      id: ':candidate_id',
      owner: 'u.id',
      department: kind === 'ticket' ? 'u.primary_department_id' : 'd.id',
      team: kind === 'ticket' ? 'NULL' : 'v.id',
    };
    const rules = (kind === 'ticket' ? ['read', 'accept', 'update'] : ['read', 'update']).map((a) =>
      this.access('u.id', kind, a, target),
    );
    if (kind === 'ticket') {
      rules.push(this.parent('u.id', 'customer', 'customer', ':candidate_customer'));
      if (row.contactId)
        rules.push(this.parent('u.id', 'contact', 'contact', ':candidate_contact'));
      if (row.contractId)
        rules.push(this.parent('u.id', 'contract', 'contract', ':candidate_contract'));
      if (row.deliveryId)
        rules.push(this.parent('u.id', 'delivery_project', 'delivery', ':candidate_delivery'));
    } else {
      rules.push(
        this.parent('u.id', 'contract', 'contract', ':candidate_contract'),
        this.access(':candidate_actor', 'delivery', 'update', target),
      );
    }
    if (dto.q?.trim())
      rules.push(
        '(u.display_name LIKE :candidate_search OR d.name LIKE :candidate_search' +
          (kind === 'delivery' ? ' OR v.name LIKE :candidate_search' : '') +
          ')',
      );
    if (dto.departmentId) rules.push(target.department + '=:candidate_department');
    if (dto.teamId)
      rules.push(
        kind === 'delivery'
          ? 'v.id=:candidate_team'
          : `EXISTS(SELECT 1 FROM memberships tm JOIN active_departments td ON td.id=tm.department_id AND td.type='TEAM' WHERE tm.user_id=u.id AND tm.department_id=:candidate_team)`,
      );
    const cte = `WITH RECURSIVE
      permission_grants AS (SELECT DISTINCT ur.user_id,r.id role_id,p.code FROM sys_user_role ur
        JOIN sys_role r ON r.id=ur.role_id AND r.status='ACTIVE'
        JOIN sys_role_permission rp ON rp.role_id=r.id JOIN sys_permission p ON p.id=rp.permission_id AND p.status='ACTIVE'),
      scope_grants AS (SELECT DISTINCT ur.user_id,r.code role_code,r.id role_id,s.resource_code,s.action,s.scope_type,s.include_descendants
        FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id AND r.status='ACTIVE' JOIN sys_role_data_scope s ON s.role_id=r.id),
      admin_users AS (SELECT DISTINCT ur.user_id FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id AND r.code='SYS_ADMIN' AND r.status='ACTIVE'),
      active_departments AS (SELECT * FROM sys_department WHERE status='ACTIVE' AND deleted_at IS NULL),
      memberships AS (SELECT u.id user_id,d.id department_id FROM sys_user u JOIN active_departments d ON d.id=u.primary_department_id
        UNION SELECT dm.user_id,dm.department_id FROM sys_department_member dm JOIN active_departments d ON d.id=dm.department_id
        UNION SELECT d.leader_id,d.id FROM active_departments d WHERE d.leader_id IS NOT NULL),
      descendants(root,id) AS (SELECT id,id FROM active_departments UNION DISTINCT
        SELECT p.root,d.id FROM descendants p JOIN active_departments d ON d.parent_id=p.id),
      candidates AS (SELECT DISTINCT u.id id,u.id ownerId,u.display_name name,${target.department} departmentId,d.name departmentName,
        ${target.team} teamId,${kind === 'delivery' ? 'v.name' : 'NULL'} teamName
        FROM sys_user u ${
          kind === 'ticket'
            ? 'LEFT JOIN active_departments d ON d.id=u.primary_department_id'
            : `JOIN active_departments d ON d.type<>'TEAM' AND (d.id=u.primary_department_id OR EXISTS(SELECT 1 FROM sys_department_member dm WHERE dm.user_id=u.id AND dm.department_id=d.id))
        JOIN (SELECT NULL id,NULL name,NULL parent_id UNION ALL SELECT id,name,parent_id FROM active_departments WHERE type='TEAM') v
        ON (v.id IS NULL OR (v.parent_id=d.id AND EXISTS(SELECT 1 FROM sys_department_member tm WHERE tm.user_id=u.id AND tm.department_id=v.id)))`
        }
        WHERE u.status='ACTIVE' AND u.deleted_at IS NULL ${kind === 'ticket' ? 'AND (u.primary_department_id IS NULL OR d.id IS NOT NULL)' : ''}
        AND ${rules.join(' AND ')})`;
    const execute = (sql: string, m: import('typeorm').EntityManager) => {
      const [query, args] = this.db.driver.escapeQueryWithParameters(sql, params, {});
      return m.query(query, args);
    };
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const [count] = await execute(cte + ' SELECT COUNT(*) total FROM candidates', m);
      const items = await execute(
        cte +
          ' SELECT * FROM candidates ORDER BY name,id,departmentId,teamId LIMIT :candidate_limit OFFSET :candidate_offset',
        m,
      );
      return {
        items: items.map((r: any) => ({
          ...r,
          key: [r.ownerId, r.departmentId, r.teamId || ''].join(':'),
        })),
        total: Number(count.total),
        page: dto.page,
        pageSize: dto.pageSize,
      };
    });
  }
}
