import type { MigrationInterface, QueryRunner } from 'typeorm';

export class M3LocalDocuments1794563000000 implements MigrationInterface {
  name = 'M3LocalDocuments1794563000000';
  async up(r: QueryRunner): Promise<void> {
    await r.query(`CREATE TABLE local_document (
      id varchar(36) NOT NULL PRIMARY KEY, root_id varchar(36) NOT NULL, business_type varchar(32) NOT NULL,
      business_id varchar(36) NOT NULL, name varchar(191) NOT NULL, category varchar(40) NOT NULL,
      original_name varchar(191) NOT NULL, format varchar(10) NOT NULL, byte_size int unsigned NOT NULL,
      sha256 char(64) NOT NULL, previous_version_id varchar(36) NULL, version int unsigned NOT NULL DEFAULT 1,
      status varchar(20) NOT NULL DEFAULT 'PENDING', generation int unsigned NOT NULL DEFAULT 1,
      parse_attempts int unsigned NOT NULL DEFAULT 0, error_code varchar(40) NULL,
      chunk_count int unsigned NOT NULL DEFAULT 0, file_removed tinyint NOT NULL DEFAULT 0,
      created_by varchar(36) NOT NULL,
      created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      UNIQUE KEY uq_local_document_previous(previous_version_id),
      UNIQUE KEY uq_local_document_version(root_id,version),
      KEY idx_local_document_latest(root_id,status,version),
      KEY idx_local_document_business(business_type,business_id,created_at),
      KEY idx_local_document_recovery(status,id),
      CONSTRAINT fk_local_document_creator FOREIGN KEY(created_by) REFERENCES sys_user(id) ON DELETE RESTRICT,
      CONSTRAINT fk_local_document_previous FOREIGN KEY(previous_version_id) REFERENCES local_document(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await r.query(`CREATE TABLE document_chunk (
      id varchar(36) NOT NULL PRIMARY KEY, document_id varchar(36) NOT NULL, ordinal int unsigned NOT NULL,
      locator varchar(191) NOT NULL, text text NOT NULL,
      UNIQUE KEY uq_document_chunk_position(document_id,ordinal),
      FULLTEXT KEY ft_document_chunk_text(text) WITH PARSER ngram,
      CONSTRAINT fk_document_chunk_document FOREIGN KEY(document_id) REFERENCES local_document(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE document_chunk');
    await r.query('DROP TABLE local_document');
  }
}
