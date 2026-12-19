import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
// Immutable migration-14 policy. New permissions belong in new migrations.
const DELIVERY_PERMISSIONS = {
  'ops:delivery:read': '查看授权交付项目',
  'ops:delivery:create': '创建交付项目',
  'ops:delivery:update': '推进交付与任务',
  'ops:delivery:accept': '确认交付验收',
};
const DELIVERY_ROLES = ['SALES', 'SALES_MANAGER', 'DELIVERY'];
export class M6Delivery1794568000000 implements MigrationInterface {
  name = 'M6Delivery1794568000000';
  async up(r: QueryRunner) {
    const owned =
      'id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL';
    await r.query(
      `CREATE TABLE delivery_project(${owned},name varchar(191) NOT NULL,contract_id varchar(36) NOT NULL,status varchar(24) NOT NULL DEFAULT 'PLANNED',start_date date NOT NULL,due_date date NOT NULL,description text NULL,version int NOT NULL DEFAULT 1,accepted_at datetime(6) NULL,acceptance_reference varchar(191) NULL,KEY idx_delivery_owner(owner_id),KEY idx_delivery_due(status,due_date),CONSTRAINT fk_delivery_contract FOREIGN KEY(contract_id) REFERENCES contract(id),CONSTRAINT fk_delivery_owner FOREIGN KEY(owner_id) REFERENCES sys_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `CREATE TABLE delivery_milestone(${owned},project_id varchar(36) NOT NULL,name varchar(191) NOT NULL,due_date date NOT NULL,status varchar(24) NOT NULL DEFAULT 'TODO',progress int NOT NULL DEFAULT 0,issue text NULL,acceptance_reference varchar(191) NULL,version int NOT NULL DEFAULT 1,KEY idx_milestone_project(project_id),KEY idx_milestone_due(status,due_date),CONSTRAINT fk_milestone_project FOREIGN KEY(project_id) REFERENCES delivery_project(id),CONSTRAINT fk_milestone_owner FOREIGN KEY(owner_id) REFERENCES sys_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    for (const [code, name] of Object.entries(DELIVERY_PERMISSIONS)) {
      const action = code.split(':')[2];
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'operations', action, name, 'ACTIVE'],
      );
      for (const role of DELIVERY_ROLES) {
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
          [code, role],
        );
        await r.query(
          "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) SELECT ?,r.id,'delivery',?,'SELF',0 FROM sys_role r WHERE r.code=? AND NOT EXISTS(SELECT 1 FROM sys_role_data_scope ds WHERE ds.role_id=r.id AND ds.resource_code='delivery' AND ds.action=?)",
          [randomUUID(), action, role, action],
        );
      }
    }
  }
  async down(r: QueryRunner) {
    await r.query("DELETE FROM sys_role_data_scope WHERE resource_code='delivery'");
    for (const code of Object.keys(DELIVERY_PERMISSIONS))
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    await r.query('DROP TABLE delivery_milestone');
    await r.query('DROP TABLE delivery_project');
  }
}
