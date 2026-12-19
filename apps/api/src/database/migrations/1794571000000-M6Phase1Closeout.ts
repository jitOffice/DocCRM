import { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
// Frozen migration-17 definitions; do not import mutable role catalogs.
const CLOSEOUT_PERMISSIONS = {
  'crm:contract:amend': '申请和编辑合同变更',
  'crm:contract:apply-amendment': '应用已批准合同变更',
  'bi:overview:read': '查看授权经营总览',
};
const CLOSEOUT_ROLES: Record<string, string[]> = {
  SALES: ['crm:contract:amend', 'bi:overview:read'],
  SALES_MANAGER: Object.keys(CLOSEOUT_PERMISSIONS),
  LEGAL: ['crm:contract:amend', 'bi:overview:read'],
  FINANCE: ['bi:overview:read'],
  DELIVERY: ['bi:overview:read'],
  CUSTOMER_SUCCESS: ['bi:overview:read'],
};
export class M6Phase1Closeout1794571000000 implements MigrationInterface {
  name = 'M6Phase1Closeout1794571000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE contract_amendment(id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,name varchar(191) NOT NULL,contract_id varchar(36) NOT NULL,customer_id varchar(36) NOT NULL,base_version int NOT NULL,original_snapshot json NOT NULL,proposed json NOT NULL,differences json NOT NULL,reason text NOT NULL,applicant_id varchar(36) NOT NULL,version int NOT NULL DEFAULT 1,approval_status varchar(20) NOT NULL DEFAULT 'DRAFT',approval_instance_id varchar(36) NULL,approval_reason text NULL,applied_by varchar(36) NULL,applied_at datetime(6) NULL,applied_version int NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_amendment_contract(contract_id,created_at),CONSTRAINT fk_amendment_contract FOREIGN KEY(contract_id) REFERENCES contract(id),CONSTRAINT fk_amendment_customer FOREIGN KEY(customer_id) REFERENCES customer(id),CONSTRAINT fk_amendment_applicant FOREIGN KEY(applicant_id) REFERENCES sys_user(id),CONSTRAINT fk_amendment_approval FOREIGN KEY(approval_instance_id) REFERENCES approval_instance(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `CREATE TABLE delivery_handover(id varchar(36) PRIMARY KEY,project_id varchar(36) NOT NULL,version int NOT NULL,actor_id varchar(36) NOT NULL,reason text NOT NULL,previous_owner json NOT NULL,next_owner json NOT NULL,notifications json NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),UNIQUE KEY uq_handover_version(project_id,version),CONSTRAINT fk_handover_project FOREIGN KEY(project_id) REFERENCES delivery_project(id),CONSTRAINT fk_handover_actor FOREIGN KEY(actor_id) REFERENCES sys_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      'ALTER TABLE service_ticket ADD delivery_id varchar(36) NULL,ADD KEY idx_ticket_delivery(delivery_id),ADD CONSTRAINT fk_ticket_delivery FOREIGN KEY(delivery_id) REFERENCES delivery_project(id)',
    );
    await r.query(
      'ALTER TABLE customer_success_plan ADD ticket_id varchar(36) NULL,ADD KEY idx_success_ticket(ticket_id),ADD CONSTRAINT fk_success_ticket FOREIGN KEY(ticket_id) REFERENCES service_ticket(id)',
    );
    const permissions: Record<string, string> = {
      ...CLOSEOUT_PERMISSIONS,
      'ops:delivery:reassign': '改派交付负责人',
    };
    for (const [code, name] of Object.entries(permissions)) {
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'business', code.split(':').slice(2).join(':'), name, 'ACTIVE'],
      );
      for (const role of [
        'SYS_ADMIN',
        ...Object.entries(CLOSEOUT_ROLES)
          .filter(([, codes]) => codes.includes(code))
          .map(([role]) => role),
        ...(code === 'ops:delivery:reassign' ? ['SALES_MANAGER'] : []),
      ])
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
          [code, role],
        );
    }
  }
  async down(r: QueryRunner) {
    await r.query(
      'ALTER TABLE customer_success_plan DROP FOREIGN KEY fk_success_ticket,DROP COLUMN ticket_id',
    );
    await r.query(
      'ALTER TABLE service_ticket DROP FOREIGN KEY fk_ticket_delivery,DROP COLUMN delivery_id',
    );
    await r.query('DROP TABLE delivery_handover');
    await r.query('DROP TABLE contract_amendment');
    for (const code of [...Object.keys(CLOSEOUT_PERMISSIONS), 'ops:delivery:reassign']) {
      await r.query(
        'DELETE rp FROM sys_role_permission rp JOIN sys_permission p ON p.id=rp.permission_id WHERE p.code=?',
        [code],
      );
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    }
  }
}
