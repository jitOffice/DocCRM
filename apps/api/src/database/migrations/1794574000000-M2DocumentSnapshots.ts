import type { MigrationInterface, QueryRunner } from 'typeorm';
export class M2DocumentSnapshots1794574000000 implements MigrationInterface {
  name = 'M2DocumentSnapshots1794574000000';
  async up(r: QueryRunner): Promise<void> {
    await r.query(`CREATE TABLE crm_document_save_state (
binding_id varchar(36) NOT NULL PRIMARY KEY,
requested_seq int unsigned NOT NULL DEFAULT 0,
persisted_seq int unsigned NOT NULL DEFAULT 0,
current_version int unsigned NOT NULL DEFAULT 0,
CONSTRAINT fk_crm_document_save_state_binding FOREIGN KEY(binding_id) REFERENCES biz_document_binding(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await r.query(`CREATE TABLE crm_document_save_request (
id varchar(36) NOT NULL PRIMARY KEY,
binding_id varchar(36) NOT NULL,
event_key varchar(80) NOT NULL,
seq int unsigned NOT NULL,
actor_id varchar(36) NOT NULL,
display_name varchar(191) NOT NULL,
origin varchar(255) NOT NULL,
expected_text mediumtext NOT NULL,
status varchar(20) NOT NULL,
attempts int unsigned NOT NULL DEFAULT 0,
lease_token varchar(36) NULL,
version int unsigned NOT NULL DEFAULT 0,
error_code varchar(40) NULL,
created_at datetime(6) NOT NULL,
updated_at datetime(6) NOT NULL,
UNIQUE KEY uq_crm_save_event(binding_id,event_key), UNIQUE KEY uq_crm_save_seq(binding_id,seq), KEY idx_crm_save_recovery(status,updated_at),CONSTRAINT fk_crm_document_save_request_binding FOREIGN KEY(binding_id) REFERENCES biz_document_binding(id) ON DELETE RESTRICT, CONSTRAINT fk_crm_document_save_request_actor FOREIGN KEY(actor_id) REFERENCES sys_user(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await r.query(`CREATE TABLE crm_document_snapshot (
id varchar(36) NOT NULL PRIMARY KEY,
binding_id varchar(36) NOT NULL,
version int unsigned NOT NULL,
request_id varchar(36) NULL,
sha256 char(64) NOT NULL,
byte_size int unsigned NOT NULL,
source varchar(40) NOT NULL,
restored_from int unsigned NULL,
created_by varchar(36) NOT NULL,
created_by_name varchar(191) NOT NULL,
created_at datetime(6) NOT NULL,
UNIQUE KEY uq_crm_snapshot_version(binding_id,version), UNIQUE KEY uq_crm_snapshot_request(request_id),CONSTRAINT fk_crm_document_snapshot_binding FOREIGN KEY(binding_id) REFERENCES biz_document_binding(id) ON DELETE RESTRICT, CONSTRAINT fk_crm_snapshot_request FOREIGN KEY(request_id) REFERENCES crm_document_save_request(id) ON DELETE RESTRICT, CONSTRAINT fk_crm_document_snapshot_actor FOREIGN KEY(created_by) REFERENCES sys_user(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await r.query(`CREATE TABLE crm_document_comment (
id varchar(36) NOT NULL PRIMARY KEY,
binding_id varchar(36) NOT NULL,
snapshot_id varchar(36) NOT NULL,
parent_id varchar(36) NULL,
quote varchar(500) NOT NULL,
start_offset int unsigned NOT NULL,
body varchar(2000) NOT NULL,
created_by varchar(36) NOT NULL,
created_by_name varchar(191) NOT NULL,
created_at datetime(6) NOT NULL,
KEY idx_crm_comment_snapshot(binding_id,snapshot_id,created_at),CONSTRAINT fk_crm_document_comment_binding FOREIGN KEY(binding_id) REFERENCES biz_document_binding(id) ON DELETE RESTRICT, CONSTRAINT fk_crm_comment_snapshot FOREIGN KEY(snapshot_id) REFERENCES crm_document_snapshot(id) ON DELETE RESTRICT, CONSTRAINT fk_crm_comment_parent FOREIGN KEY(parent_id) REFERENCES crm_document_comment(id) ON DELETE RESTRICT, CONSTRAINT fk_crm_document_comment_actor FOREIGN KEY(created_by) REFERENCES sys_user(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE crm_document_comment');
    await r.query('DROP TABLE crm_document_snapshot');
    await r.query('DROP TABLE crm_document_save_request');
    await r.query('DROP TABLE crm_document_save_state');
  }
}
