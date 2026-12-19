import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { TICKET_PERMISSIONS, TICKET_ROLES } from '../../operations/ticket.permissions';
export class M6ServiceTickets1794569000000 implements MigrationInterface {
  name = 'M6ServiceTickets1794569000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE service_ticket(id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,ticket_code varchar(40) NOT NULL,name varchar(191) NOT NULL,description text NOT NULL,customer_id varchar(36) NOT NULL,contact_id varchar(36) NULL,contract_id varchar(36) NULL,created_by varchar(36) NOT NULL,status varchar(24) NOT NULL DEFAULT 'NEW',priority varchar(16) NOT NULL DEFAULT 'MEDIUM',response_due_at datetime(6) NOT NULL,due_at datetime(6) NOT NULL,accepted_at datetime(6) NULL,first_response_at datetime(6) NULL,resolved_at datetime(6) NULL,closed_at datetime(6) NULL,resolution text NULL,version int NOT NULL DEFAULT 1,feedback_rating int NULL,feedback_comment text NULL,feedback_reference varchar(191) NULL,feedback_by varchar(36) NULL,feedback_at datetime(6) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,UNIQUE KEY uq_ticket_code(ticket_code),KEY idx_ticket_owner_state(owner_id,status),KEY idx_ticket_customer(customer_id,created_at),KEY idx_ticket_response(status,response_due_at),KEY idx_ticket_due(status,due_at),CONSTRAINT fk_ticket_owner FOREIGN KEY(owner_id) REFERENCES sys_user(id),CONSTRAINT fk_ticket_creator FOREIGN KEY(created_by) REFERENCES sys_user(id),CONSTRAINT fk_ticket_customer FOREIGN KEY(customer_id) REFERENCES customer(id),CONSTRAINT fk_ticket_contact FOREIGN KEY(contact_id) REFERENCES contact(id),CONSTRAINT fk_ticket_contract FOREIGN KEY(contract_id) REFERENCES contract(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `CREATE TABLE service_ticket_record(id varchar(36) PRIMARY KEY,ticket_id varchar(36) NOT NULL,actor_id varchar(36) NOT NULL,kind varchar(32) NOT NULL,content text NOT NULL,metadata json NULL,version int NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),UNIQUE KEY uq_ticket_record_version(ticket_id,version),CONSTRAINT fk_ticket_record_ticket FOREIGN KEY(ticket_id) REFERENCES service_ticket(id),CONSTRAINT fk_ticket_record_actor FOREIGN KEY(actor_id) REFERENCES sys_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `CREATE TABLE service_ticket_attachment(id varchar(36) PRIMARY KEY,ticket_id varchar(36) NOT NULL,uploaded_by varchar(36) NOT NULL,original_name varchar(191) NOT NULL,byte_size int unsigned NOT NULL,sha256 char(64) NOT NULL,deleted_at datetime(6) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),KEY idx_ticket_attachment(ticket_id,created_at),CONSTRAINT fk_ticket_attachment_ticket FOREIGN KEY(ticket_id) REFERENCES service_ticket(id),CONSTRAINT fk_ticket_attachment_user FOREIGN KEY(uploaded_by) REFERENCES sys_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    for (const [code, name] of Object.entries(TICKET_PERMISSIONS)) {
      const action = code.split(':')[2];
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'operations', action, name, 'ACTIVE'],
      );
      for (const role of TICKET_ROLES) {
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
          [code, role],
        );
        await r.query(
          "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) SELECT ?,r.id,'ticket',?, ?,? FROM sys_role r WHERE r.code=? AND NOT EXISTS(SELECT 1 FROM sys_role_data_scope ds WHERE ds.role_id=r.id AND ds.resource_code='ticket' AND ds.action=?)",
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
    await r.query("DELETE FROM sys_role_data_scope WHERE resource_code='ticket'");
    for (const code of Object.keys(TICKET_PERMISSIONS))
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    for (const table of ['service_ticket_attachment', 'service_ticket_record', 'service_ticket'])
      await r.query('DROP TABLE ' + table);
  }
}
