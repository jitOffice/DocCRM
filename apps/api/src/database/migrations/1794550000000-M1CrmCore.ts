import type { MigrationInterface, QueryRunner } from 'typeorm';
export class M1CrmCore1794550000000 implements MigrationInterface {
  name = 'M1CrmCore1794550000000';
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      "CREATE TABLE IF NOT EXISTS customer (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,customer_code varchar(40) NOT NULL,name varchar(191) NOT NULL,normalized_name varchar(191) NOT NULL,short_name varchar(100) NULL,customer_type varchar(32) NOT NULL DEFAULT 'ENTERPRISE',industry varchar(100) NULL,scale varchar(40) NULL,region varchar(100) NULL,address varchar(500) NULL,website varchar(500) NULL,source varchar(100) NULL,status varchar(32) NOT NULL DEFAULT 'ACTIVE',description text NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_customer_owner (owner_id),KEY idx_customer_department (department_id),KEY idx_customer_created (created_at),KEY idx_customer_status (status),UNIQUE KEY uq_customer_name (normalized_name),UNIQUE KEY uq_customer_code (customer_code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await runner.query(
      "CREATE TABLE IF NOT EXISTS contact (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,customer_id varchar(36) NOT NULL,name varchar(100) NOT NULL,gender varchar(20) NULL,position varchar(100) NULL,department_name varchar(100) NULL,phone varchar(32) NULL,email varchar(191) NULL,wechat varchar(100) NULL,decision_role varchar(100) NULL,is_primary tinyint NOT NULL DEFAULT '0',created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_contact_owner (owner_id),KEY idx_contact_department (department_id),KEY idx_contact_created (created_at),primary_customer_id varchar(36) GENERATED ALWAYS AS (CASE WHEN is_primary = 1 AND deleted_at IS NULL THEN customer_id ELSE NULL END) STORED,UNIQUE KEY uq_contact_primary (primary_customer_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await runner.query(
      "CREATE TABLE IF NOT EXISTS `lead` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,lead_code varchar(40) NOT NULL,name varchar(191) NOT NULL,company_name varchar(191) NOT NULL,contact_name varchar(100) NOT NULL,phone varchar(32) NULL,email varchar(191) NULL,source varchar(100) NULL,industry varchar(100) NULL,estimated_amount decimal(18,2) NOT NULL DEFAULT '0.00',status varchar(32) NOT NULL DEFAULT 'NEW',qualification text NULL,next_follow_up_at datetime(6) NULL,description text NULL,converted_customer_id varchar(36) NULL,converted_contact_id varchar(36) NULL,converted_opportunity_id varchar(36) NULL,converted_at datetime(6) NULL,converted_by varchar(36) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_lead_owner (owner_id),KEY idx_lead_department (department_id),KEY idx_lead_created (created_at),KEY idx_lead_status (status),UNIQUE KEY uq_lead_code (lead_code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await runner.query(
      "CREATE TABLE IF NOT EXISTS opportunity (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,opportunity_code varchar(40) NOT NULL,name varchar(191) NOT NULL,customer_id varchar(36) NOT NULL,primary_contact_id varchar(36) NULL,amount decimal(18,2) NOT NULL DEFAULT '0.00',currency varchar(3) NOT NULL DEFAULT 'CNY',stage varchar(32) NOT NULL DEFAULT 'DISCOVERY',probability int NOT NULL DEFAULT '10',expected_close_date date NULL,source_lead_id varchar(36) NULL,competitor varchar(191) NULL,risk_level varchar(20) NOT NULL DEFAULT 'LOW',description text NULL,closed_at datetime(6) NULL,close_reason text NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_opportunity_owner (owner_id),KEY idx_opportunity_department (department_id),KEY idx_opportunity_created (created_at),UNIQUE KEY uq_opportunity_code (opportunity_code),KEY idx_opportunity_stage (stage)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await runner.query(
      "CREATE TABLE IF NOT EXISTS task (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,name varchar(191) NOT NULL,description text NULL,customer_id varchar(36) NULL,lead_id varchar(36) NULL,opportunity_id varchar(36) NULL,due_at datetime(6) NOT NULL,priority varchar(20) NOT NULL DEFAULT 'MEDIUM',status varchar(32) NOT NULL DEFAULT 'TODO',completed_at datetime(6) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_task_owner (owner_id),KEY idx_task_department (department_id),KEY idx_task_created (created_at),KEY idx_task_status (status)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await runner.query(
      "CREATE TABLE IF NOT EXISTS activity (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,name varchar(191) NOT NULL,type varchar(20) NOT NULL DEFAULT 'CALL',content text NOT NULL,customer_id varchar(36) NULL,lead_id varchar(36) NULL,opportunity_id varchar(36) NULL,contact_id varchar(36) NULL,occurred_at datetime(6) NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_activity_owner (owner_id),KEY idx_activity_department (department_id),KEY idx_activity_created (created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await runner.query(
      'ALTER TABLE customer ADD CONSTRAINT fk_customer_owner_id FOREIGN KEY (owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE customer ADD CONSTRAINT fk_customer_department_id FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE customer ADD CONSTRAINT fk_customer_team_id FOREIGN KEY (team_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE contact ADD CONSTRAINT fk_contact_owner_id FOREIGN KEY (owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE contact ADD CONSTRAINT fk_contact_department_id FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE contact ADD CONSTRAINT fk_contact_team_id FOREIGN KEY (team_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE contact ADD CONSTRAINT fk_contact_customer_id FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_owner_id FOREIGN KEY (owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_department_id FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_team_id FOREIGN KEY (team_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_converted_customer_id FOREIGN KEY (converted_customer_id) REFERENCES customer(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_converted_contact_id FOREIGN KEY (converted_contact_id) REFERENCES contact(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_converted_opportunity_id FOREIGN KEY (converted_opportunity_id) REFERENCES opportunity(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE `lead` ADD CONSTRAINT fk_lead_converted_by FOREIGN KEY (converted_by) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE opportunity ADD CONSTRAINT fk_opportunity_owner_id FOREIGN KEY (owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE opportunity ADD CONSTRAINT fk_opportunity_department_id FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE opportunity ADD CONSTRAINT fk_opportunity_team_id FOREIGN KEY (team_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE opportunity ADD CONSTRAINT fk_opportunity_customer_id FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE opportunity ADD CONSTRAINT fk_opportunity_primary_contact_id FOREIGN KEY (primary_contact_id) REFERENCES contact(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE opportunity ADD CONSTRAINT fk_opportunity_source_lead_id FOREIGN KEY (source_lead_id) REFERENCES `lead`(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE task ADD CONSTRAINT fk_task_owner_id FOREIGN KEY (owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE task ADD CONSTRAINT fk_task_department_id FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE task ADD CONSTRAINT fk_task_team_id FOREIGN KEY (team_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE task ADD CONSTRAINT fk_task_customer_id FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE task ADD CONSTRAINT fk_task_lead_id FOREIGN KEY (lead_id) REFERENCES `lead`(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE task ADD CONSTRAINT fk_task_opportunity_id FOREIGN KEY (opportunity_id) REFERENCES opportunity(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_owner_id FOREIGN KEY (owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_department_id FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_team_id FOREIGN KEY (team_id) REFERENCES sys_department(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_customer_id FOREIGN KEY (customer_id) REFERENCES customer(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_lead_id FOREIGN KEY (lead_id) REFERENCES `lead`(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_opportunity_id FOREIGN KEY (opportunity_id) REFERENCES opportunity(id) ON DELETE RESTRICT',
    );
    await runner.query(
      'ALTER TABLE activity ADD CONSTRAINT fk_activity_contact_id FOREIGN KEY (contact_id) REFERENCES contact(id) ON DELETE RESTRICT',
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE customer DROP FOREIGN KEY fk_customer_owner_id');
    await runner.query('ALTER TABLE customer DROP FOREIGN KEY fk_customer_department_id');
    await runner.query('ALTER TABLE customer DROP FOREIGN KEY fk_customer_team_id');
    await runner.query('ALTER TABLE contact DROP FOREIGN KEY fk_contact_owner_id');
    await runner.query('ALTER TABLE contact DROP FOREIGN KEY fk_contact_department_id');
    await runner.query('ALTER TABLE contact DROP FOREIGN KEY fk_contact_team_id');
    await runner.query('ALTER TABLE contact DROP FOREIGN KEY fk_contact_customer_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_owner_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_department_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_team_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_converted_customer_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_converted_contact_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_converted_opportunity_id');
    await runner.query('ALTER TABLE `lead` DROP FOREIGN KEY fk_lead_converted_by');
    await runner.query('ALTER TABLE opportunity DROP FOREIGN KEY fk_opportunity_owner_id');
    await runner.query('ALTER TABLE opportunity DROP FOREIGN KEY fk_opportunity_department_id');
    await runner.query('ALTER TABLE opportunity DROP FOREIGN KEY fk_opportunity_team_id');
    await runner.query('ALTER TABLE opportunity DROP FOREIGN KEY fk_opportunity_customer_id');
    await runner.query(
      'ALTER TABLE opportunity DROP FOREIGN KEY fk_opportunity_primary_contact_id',
    );
    await runner.query('ALTER TABLE opportunity DROP FOREIGN KEY fk_opportunity_source_lead_id');
    await runner.query('ALTER TABLE task DROP FOREIGN KEY fk_task_owner_id');
    await runner.query('ALTER TABLE task DROP FOREIGN KEY fk_task_department_id');
    await runner.query('ALTER TABLE task DROP FOREIGN KEY fk_task_team_id');
    await runner.query('ALTER TABLE task DROP FOREIGN KEY fk_task_customer_id');
    await runner.query('ALTER TABLE task DROP FOREIGN KEY fk_task_lead_id');
    await runner.query('ALTER TABLE task DROP FOREIGN KEY fk_task_opportunity_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_owner_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_department_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_team_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_customer_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_lead_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_opportunity_id');
    await runner.query('ALTER TABLE activity DROP FOREIGN KEY fk_activity_contact_id');
    await runner.query('DROP TABLE activity');
    await runner.query('DROP TABLE task');
    await runner.query('DROP TABLE opportunity');
    await runner.query('DROP TABLE `lead`');
    await runner.query('DROP TABLE contact');
    await runner.query('DROP TABLE customer');
  }
}
