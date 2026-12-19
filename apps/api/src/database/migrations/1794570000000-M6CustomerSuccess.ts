import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { SUCCESS_PERMISSIONS, SUCCESS_ROLES } from '../../operations/success-plan.dto';
export class M6CustomerSuccess1794570000000 implements MigrationInterface {
  name = 'M6CustomerSuccess1794570000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE customer_success_plan(id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,name varchar(191) NOT NULL,customer_id varchar(36) NOT NULL,contract_id varchar(36) NULL,kind varchar(24) NOT NULL,status varchar(24) NOT NULL DEFAULT 'PLANNED',health varchar(20) NOT NULL DEFAULT 'WATCH',assessment text NOT NULL,target_date date NOT NULL,next_follow_up_at datetime(6) NOT NULL,expected_amount decimal(18,2) NOT NULL,currency varchar(3) NOT NULL DEFAULT 'CNY',opportunity_id varchar(36) NULL,task_id varchar(36) NULL,outcome_contract_id varchar(36) NULL,version int NOT NULL DEFAULT 1,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_success_owner(owner_id,status),KEY idx_success_customer(customer_id),KEY idx_success_due(status,next_follow_up_at),CONSTRAINT fk_success_owner FOREIGN KEY(owner_id) REFERENCES sys_user(id),CONSTRAINT fk_success_customer FOREIGN KEY(customer_id) REFERENCES customer(id),CONSTRAINT fk_success_contract FOREIGN KEY(contract_id) REFERENCES contract(id),CONSTRAINT fk_success_outcome FOREIGN KEY(outcome_contract_id) REFERENCES contract(id),CONSTRAINT fk_success_task FOREIGN KEY(task_id) REFERENCES task(id),CONSTRAINT fk_success_opportunity FOREIGN KEY(opportunity_id) REFERENCES opportunity(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    for (const [code, name] of Object.entries(SUCCESS_PERMISSIONS)) {
      const action = code.split(':')[2];
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'operations', action, name, 'ACTIVE'],
      );
      for (const role of SUCCESS_ROLES) {
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
          [code, role],
        );
        await r.query(
          "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) SELECT ?,r.id,'success',?,?,? FROM sys_role r WHERE r.code=? AND NOT EXISTS(SELECT 1 FROM sys_role_data_scope ds WHERE ds.role_id=r.id AND ds.resource_code='success' AND ds.action=?)",
          [
            randomUUID(),
            action,
            role === 'SALES_MANAGER' ? 'DEPARTMENT' : 'SELF',
            role === 'SALES_MANAGER' ? 1 : 0,
            role,
            action,
          ],
        );
      }
    }
  }
  async down(r: QueryRunner) {
    await r.query("DELETE FROM sys_role_data_scope WHERE resource_code='success'");
    for (const code of Object.keys(SUCCESS_PERMISSIONS))
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    await r.query('DROP TABLE customer_success_plan');
  }
}
