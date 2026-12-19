import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import {
  APPROVAL_PERMISSION_NAMES,
  APPROVAL_PERSONAL_PERMISSIONS,
  APPROVAL_TEMPLATE_PERMISSIONS,
} from '../../approvals/approval.permissions';
export class M1Approvals1794560000000 implements MigrationInterface {
  name = 'M1Approvals1794560000000';
  async up(r: QueryRunner): Promise<void> {
    const base =
      'id varchar(36) NOT NULL PRIMARY KEY,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),';
    const updated =
      'updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)';
    const tables: Record<string, string> = {
      approval_template: `${base}family_id varchar(36) NOT NULL,version int NOT NULL,name varchar(191) NOT NULL,business_type varchar(32) NOT NULL,description text NOT NULL,status varchar(20) NOT NULL,created_by varchar(36) NOT NULL,${updated},UNIQUE KEY uq_approval_template_version(family_id,version),CONSTRAINT fk_approval_template_creator FOREIGN KEY(created_by) REFERENCES sys_user(id) ON DELETE RESTRICT`,
      approval_template_node: `${base}template_id varchar(36) NOT NULL,position int NOT NULL,name varchar(100) NOT NULL,approver_type varchar(10) NOT NULL,approver_ids json NOT NULL,rule varchar(10) NOT NULL,UNIQUE KEY uq_approval_node_position(template_id,position),CONSTRAINT fk_approval_node_template FOREIGN KEY(template_id) REFERENCES approval_template(id) ON DELETE RESTRICT`,
      approval_instance: `${base}template_id varchar(36) NOT NULL,template_version int NOT NULL,title varchar(191) NOT NULL,business_type varchar(32) NOT NULL,business_id varchar(36) NOT NULL,business_version int NOT NULL,applicant_id varchar(36) NOT NULL,applicant_name varchar(100) NOT NULL,applicant_department varchar(191) NOT NULL,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,customer_id varchar(36) NOT NULL,previous_instance_id varchar(36) NULL,status varchar(20) NOT NULL,current_node int NOT NULL,snapshot json NOT NULL,workflow json NOT NULL,${updated},active_business varchar(80) GENERATED ALWAYS AS (CASE WHEN status='PENDING' THEN CONCAT(business_type,':',business_id) ELSE NULL END) STORED,UNIQUE KEY uq_approval_active_business(active_business),KEY idx_approval_applicant(applicant_id,created_at),KEY idx_approval_business(business_type,business_id),CONSTRAINT fk_approval_instance_template FOREIGN KEY(template_id) REFERENCES approval_template(id) ON DELETE RESTRICT,CONSTRAINT fk_approval_instance_applicant FOREIGN KEY(applicant_id) REFERENCES sys_user(id) ON DELETE RESTRICT,CONSTRAINT fk_approval_instance_previous FOREIGN KEY(previous_instance_id) REFERENCES approval_instance(id) ON DELETE RESTRICT`,
      approval_task: `${base}instance_id varchar(36) NOT NULL,node_position int NOT NULL,approver_id varchar(36) NOT NULL,approver_name varchar(100) NOT NULL,status varchar(20) NOT NULL,opinion text NULL,processed_at datetime(6) NULL,UNIQUE KEY uq_approval_task_actor(instance_id,node_position,approver_id),KEY idx_approval_task_inbox(approver_id,status),CONSTRAINT fk_approval_task_instance FOREIGN KEY(instance_id) REFERENCES approval_instance(id) ON DELETE RESTRICT,CONSTRAINT fk_approval_task_user FOREIGN KEY(approver_id) REFERENCES sys_user(id) ON DELETE RESTRICT`,
      approval_action: `${base}instance_id varchar(36) NOT NULL,actor_id varchar(36) NOT NULL,actor_name varchar(100) NOT NULL,action varchar(32) NOT NULL,before_status varchar(20) NOT NULL,after_status varchar(20) NOT NULL,node_position int NOT NULL,opinion text NOT NULL,KEY idx_approval_action_instance(instance_id,created_at),CONSTRAINT fk_approval_action_instance FOREIGN KEY(instance_id) REFERENCES approval_instance(id) ON DELETE RESTRICT,CONSTRAINT fk_approval_action_actor FOREIGN KEY(actor_id) REFERENCES sys_user(id) ON DELETE RESTRICT`,
    };
    for (const [table, columns] of Object.entries(tables))
      await r.query(
        `CREATE TABLE ${table} (${columns}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
      );
    for (const table of ['quote', 'contract'])
      await r.query(
        `ALTER TABLE \`${table}\` ADD approval_status varchar(20) NOT NULL DEFAULT 'DRAFT',ADD approval_instance_id varchar(36) NULL,ADD approval_reason text NULL,ADD CONSTRAINT fk_${table}_approval FOREIGN KEY(approval_instance_id) REFERENCES approval_instance(id) ON DELETE RESTRICT`,
      );
    for (const [suffix, name] of Object.entries(APPROVAL_PERMISSION_NAMES)) {
      const code = 'approval:' + suffix;
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'approval', suffix, name, 'ACTIVE'],
      );
    }
    for (const [roles, codes] of [
      [['SYS_ADMIN'], APPROVAL_TEMPLATE_PERMISSIONS],
      [
        ['SALES', 'SALES_MANAGER', 'PRESALES', 'LEGAL', 'DELIVERY', 'CUSTOMER_SUCCESS', 'FINANCE'],
        APPROVAL_PERSONAL_PERMISSIONS,
      ],
    ] as const)
      for (const role of roles)
        for (const code of codes)
          await r.query(
            'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
            [code, role],
          );
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query(
      "DELETE rp FROM sys_role_permission rp JOIN sys_permission p ON p.id=rp.permission_id WHERE p.module='approval'",
    );
    await r.query("DELETE FROM sys_permission WHERE module='approval'");
    for (const table of ['quote', 'contract'])
      await r.query(
        `ALTER TABLE \`${table}\` DROP FOREIGN KEY fk_${table}_approval,DROP COLUMN approval_status,DROP COLUMN approval_instance_id,DROP COLUMN approval_reason`,
      );
    for (const table of [
      'approval_action',
      'approval_task',
      'approval_instance',
      'approval_template_node',
      'approval_template',
    ])
      await r.query(`DROP TABLE ${table}`);
  }
}
