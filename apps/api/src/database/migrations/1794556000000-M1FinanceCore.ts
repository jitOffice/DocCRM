import type { MigrationInterface, QueryRunner } from 'typeorm';
export class M1FinanceCore1794556000000 implements MigrationInterface {
  name = 'M1FinanceCore1794556000000';
  async up(r: QueryRunner): Promise<void> {
    await r.query(
      "CREATE TABLE `quote` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,`quote_code` varchar(40) NOT NULL,`name` varchar(191) NOT NULL,`customer_id` varchar(36) NOT NULL,`opportunity_id` varchar(36) NULL,`currency` varchar(3) NOT NULL DEFAULT 'CNY',`status` varchar(32) NOT NULL DEFAULT 'DRAFT',`valid_until` date NULL,`items` json NOT NULL,`net_amount` decimal(18,2) NOT NULL DEFAULT '0.00',`tax_amount` decimal(18,2) NOT NULL DEFAULT '0.00',`total_amount` decimal(18,2) NOT NULL DEFAULT '0.00',`version` int NOT NULL DEFAULT '1',created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_quote_owner (owner_id),KEY idx_quote_department (department_id),KEY idx_quote_created (created_at),KEY idx_quote_status (status),UNIQUE KEY uq_quote_code (quote_code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await r.query(
      'CREATE TABLE `quote_revision` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,`quote_id` varchar(36) NOT NULL,`version` int NOT NULL,`actor_id` varchar(36) NOT NULL,`snapshot` json NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_quote_revision_owner (owner_id),KEY idx_quote_revision_department (department_id),KEY idx_quote_revision_created (created_at),UNIQUE KEY uq_quote_revision_version (quote_id,version)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
    );
    await r.query(
      "CREATE TABLE `contract` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,`contract_code` varchar(40) NOT NULL,`name` varchar(191) NOT NULL,`customer_id` varchar(36) NOT NULL,`opportunity_id` varchar(36) NULL,`quote_id` varchar(36) NULL,`quote_revision_id` varchar(36) NULL,`amount` decimal(18,2) NOT NULL,`currency` varchar(3) NOT NULL DEFAULT 'CNY',`sign_date` date NULL,`effective_date` date NULL,`expiry_date` date NULL,`archive_reference` varchar(191) NULL,`status` varchar(32) NOT NULL DEFAULT 'DRAFT',`description` text NULL,`version` int NOT NULL DEFAULT '1',created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_contract_owner (owner_id),KEY idx_contract_department (department_id),KEY idx_contract_created (created_at),KEY idx_contract_status (status),UNIQUE KEY uq_contract_code (contract_code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await r.query(
      'CREATE TABLE `contract_revision` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,`contract_id` varchar(36) NOT NULL,`version` int NOT NULL,`actor_id` varchar(36) NOT NULL,`snapshot` json NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_contract_revision_owner (owner_id),KEY idx_contract_revision_department (department_id),KEY idx_contract_revision_created (created_at),UNIQUE KEY uq_contract_revision_version (contract_id,version)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
    );
    await r.query(
      "CREATE TABLE `payment_plan` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,`contract_id` varchar(36) NOT NULL,`contract_revision_id` varchar(36) NOT NULL,`name` varchar(191) NOT NULL,`amount` decimal(18,2) NOT NULL,`received_amount` decimal(18,2) NOT NULL DEFAULT '0.00',`currency` varchar(3) NOT NULL DEFAULT 'CNY',`due_date` date NOT NULL,`status` varchar(32) NOT NULL DEFAULT 'PENDING',`version` int NOT NULL DEFAULT '1',created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_payment_plan_owner (owner_id),KEY idx_payment_plan_department (department_id),KEY idx_payment_plan_created (created_at),KEY idx_payment_plan_status (status)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await r.query(
      "CREATE TABLE `payment_receipt` (id varchar(36) NOT NULL PRIMARY KEY,owner_id varchar(36) NOT NULL,department_id varchar(36) NULL,team_id varchar(36) NULL,`receipt_code` varchar(40) NOT NULL,`plan_id` varchar(36) NOT NULL,`contract_id` varchar(36) NOT NULL,`name` varchar(191) NOT NULL,`amount` decimal(18,2) NOT NULL,`currency` varchar(3) NOT NULL DEFAULT 'CNY',`received_at` datetime(6) NOT NULL,`reference` varchar(100) NOT NULL,`idempotency_key` varchar(36) NOT NULL,`actor_id` varchar(36) NOT NULL,`note` text NULL,`reversed_at` datetime(6) NULL,`reversed_by` varchar(36) NULL,`reverse_reason` text NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),deleted_at datetime(6) NULL,KEY idx_payment_receipt_owner (owner_id),KEY idx_payment_receipt_department (department_id),KEY idx_payment_receipt_created (created_at),UNIQUE KEY uq_receipt_code (receipt_code),UNIQUE KEY uq_receipt_idempotency (idempotency_key),active_reference varchar(100) GENERATED ALWAYS AS (CASE WHEN reversed_at IS NULL THEN reference ELSE NULL END) STORED,UNIQUE KEY uq_receipt_reference (plan_id,active_reference)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
    await r.query(
      'ALTER TABLE `quote` ADD CONSTRAINT fk_quote_owner_id FOREIGN KEY (`owner_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote` ADD CONSTRAINT fk_quote_department_id FOREIGN KEY (`department_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote` ADD CONSTRAINT fk_quote_team_id FOREIGN KEY (`team_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote` ADD CONSTRAINT fk_quote_customer_id FOREIGN KEY (`customer_id`) REFERENCES `customer`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote` ADD CONSTRAINT fk_quote_opportunity_id FOREIGN KEY (`opportunity_id`) REFERENCES `opportunity`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote_revision` ADD CONSTRAINT fk_quote_revision_owner_id FOREIGN KEY (`owner_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote_revision` ADD CONSTRAINT fk_quote_revision_department_id FOREIGN KEY (`department_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote_revision` ADD CONSTRAINT fk_quote_revision_team_id FOREIGN KEY (`team_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote_revision` ADD CONSTRAINT fk_quote_revision_quote_id FOREIGN KEY (`quote_id`) REFERENCES `quote`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `quote_revision` ADD CONSTRAINT fk_quote_revision_actor_id FOREIGN KEY (`actor_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_owner_id FOREIGN KEY (`owner_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_department_id FOREIGN KEY (`department_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_team_id FOREIGN KEY (`team_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_customer_id FOREIGN KEY (`customer_id`) REFERENCES `customer`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_opportunity_id FOREIGN KEY (`opportunity_id`) REFERENCES `opportunity`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_quote_id FOREIGN KEY (`quote_id`) REFERENCES `quote`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract` ADD CONSTRAINT fk_contract_quote_revision_id FOREIGN KEY (`quote_revision_id`) REFERENCES `quote_revision`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract_revision` ADD CONSTRAINT fk_contract_revision_owner_id FOREIGN KEY (`owner_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract_revision` ADD CONSTRAINT fk_contract_revision_department_id FOREIGN KEY (`department_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract_revision` ADD CONSTRAINT fk_contract_revision_team_id FOREIGN KEY (`team_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract_revision` ADD CONSTRAINT fk_contract_revision_contract_id FOREIGN KEY (`contract_id`) REFERENCES `contract`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `contract_revision` ADD CONSTRAINT fk_contract_revision_actor_id FOREIGN KEY (`actor_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_plan` ADD CONSTRAINT fk_payment_plan_owner_id FOREIGN KEY (`owner_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_plan` ADD CONSTRAINT fk_payment_plan_department_id FOREIGN KEY (`department_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_plan` ADD CONSTRAINT fk_payment_plan_team_id FOREIGN KEY (`team_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_plan` ADD CONSTRAINT fk_payment_plan_contract_id FOREIGN KEY (`contract_id`) REFERENCES `contract`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_plan` ADD CONSTRAINT fk_payment_plan_contract_revision_id FOREIGN KEY (`contract_revision_id`) REFERENCES `contract_revision`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_owner_id FOREIGN KEY (`owner_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_department_id FOREIGN KEY (`department_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_team_id FOREIGN KEY (`team_id`) REFERENCES `sys_department`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_plan_id FOREIGN KEY (`plan_id`) REFERENCES `payment_plan`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_contract_id FOREIGN KEY (`contract_id`) REFERENCES `contract`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_actor_id FOREIGN KEY (`actor_id`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
    await r.query(
      'ALTER TABLE `payment_receipt` ADD CONSTRAINT fk_payment_receipt_reversed_by FOREIGN KEY (`reversed_by`) REFERENCES `sys_user`(id) ON DELETE RESTRICT',
    );
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query('ALTER TABLE `quote` DROP FOREIGN KEY fk_quote_owner_id');
    await r.query('ALTER TABLE `quote` DROP FOREIGN KEY fk_quote_department_id');
    await r.query('ALTER TABLE `quote` DROP FOREIGN KEY fk_quote_team_id');
    await r.query('ALTER TABLE `quote` DROP FOREIGN KEY fk_quote_customer_id');
    await r.query('ALTER TABLE `quote` DROP FOREIGN KEY fk_quote_opportunity_id');
    await r.query('ALTER TABLE `quote_revision` DROP FOREIGN KEY fk_quote_revision_owner_id');
    await r.query('ALTER TABLE `quote_revision` DROP FOREIGN KEY fk_quote_revision_department_id');
    await r.query('ALTER TABLE `quote_revision` DROP FOREIGN KEY fk_quote_revision_team_id');
    await r.query('ALTER TABLE `quote_revision` DROP FOREIGN KEY fk_quote_revision_quote_id');
    await r.query('ALTER TABLE `quote_revision` DROP FOREIGN KEY fk_quote_revision_actor_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_owner_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_department_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_team_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_customer_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_opportunity_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_quote_id');
    await r.query('ALTER TABLE `contract` DROP FOREIGN KEY fk_contract_quote_revision_id');
    await r.query('ALTER TABLE `contract_revision` DROP FOREIGN KEY fk_contract_revision_owner_id');
    await r.query(
      'ALTER TABLE `contract_revision` DROP FOREIGN KEY fk_contract_revision_department_id',
    );
    await r.query('ALTER TABLE `contract_revision` DROP FOREIGN KEY fk_contract_revision_team_id');
    await r.query(
      'ALTER TABLE `contract_revision` DROP FOREIGN KEY fk_contract_revision_contract_id',
    );
    await r.query('ALTER TABLE `contract_revision` DROP FOREIGN KEY fk_contract_revision_actor_id');
    await r.query('ALTER TABLE `payment_plan` DROP FOREIGN KEY fk_payment_plan_owner_id');
    await r.query('ALTER TABLE `payment_plan` DROP FOREIGN KEY fk_payment_plan_department_id');
    await r.query('ALTER TABLE `payment_plan` DROP FOREIGN KEY fk_payment_plan_team_id');
    await r.query('ALTER TABLE `payment_plan` DROP FOREIGN KEY fk_payment_plan_contract_id');
    await r.query(
      'ALTER TABLE `payment_plan` DROP FOREIGN KEY fk_payment_plan_contract_revision_id',
    );
    await r.query('ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_owner_id');
    await r.query(
      'ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_department_id',
    );
    await r.query('ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_team_id');
    await r.query('ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_plan_id');
    await r.query('ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_contract_id');
    await r.query('ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_actor_id');
    await r.query('ALTER TABLE `payment_receipt` DROP FOREIGN KEY fk_payment_receipt_reversed_by');
    await r.query('DROP TABLE `payment_receipt`');
    await r.query('DROP TABLE `payment_plan`');
    await r.query('DROP TABLE `contract_revision`');
    await r.query('DROP TABLE `contract`');
    await r.query('DROP TABLE `quote_revision`');
    await r.query('DROP TABLE `quote`');
  }
}
