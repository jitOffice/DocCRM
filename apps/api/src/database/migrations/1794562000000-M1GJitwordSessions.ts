import type { MigrationInterface, QueryRunner } from 'typeorm';

export class M1GJitwordSessions1794562000000 implements MigrationInterface {
  name = 'M1GJitwordSessions1794562000000';

  async up(r: QueryRunner): Promise<void> {
    await r.query(
      "CREATE TABLE biz_jitword_session (id varchar(36) NOT NULL PRIMARY KEY,binding_id varchar(36) NOT NULL,business_type varchar(32) NOT NULL,business_id varchar(36) NOT NULL,actor_id varchar(36) NOT NULL,doc_id varchar(191) NOT NULL,jti varchar(200) NULL,origin varchar(255) NOT NULL,permission varchar(8) NOT NULL,status varchar(24) NOT NULL DEFAULT 'ISSUING',expires_at datetime(6) NOT NULL,revoke_reason varchar(80) NULL,revoke_attempts int NOT NULL DEFAULT 0,revoked_at datetime(6) NULL,last_error_code varchar(64) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),UNIQUE KEY uq_jitword_session_jti(jti),KEY idx_jitword_session_actor_status_expiry(actor_id,status,expires_at),KEY idx_jitword_session_binding_status(binding_id,status,created_at),KEY idx_jitword_session_business_status(business_type,business_id,status),CONSTRAINT fk_jitword_session_binding FOREIGN KEY(binding_id) REFERENCES biz_document_binding(id) ON DELETE RESTRICT,CONSTRAINT fk_jitword_session_actor FOREIGN KEY(actor_id) REFERENCES sys_user(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
  }

  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE biz_jitword_session');
  }
}
