import type { MigrationInterface, QueryRunner } from 'typeorm';

export class M6DocumentBindingSources1794576000000 implements MigrationInterface {
  name = 'M6DocumentBindingSources1794576000000';

  async up(r: QueryRunner): Promise<void> {
    await r.query(`CREATE TABLE biz_document_binding_source (
      id varchar(36) NOT NULL PRIMARY KEY,
      binding_id varchar(36) NOT NULL,
      local_document_id varchar(36) NOT NULL,
      local_document_version int unsigned NOT NULL,
      local_document_version_id varchar(36) NOT NULL,
      import_mode varchar(32) NOT NULL,
      sha256 char(64) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'PENDING',
      created_by varchar(36) NOT NULL,
      imported_at datetime(6) NULL,
      created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      UNIQUE KEY uq_biz_doc_binding_source_version(local_document_id,local_document_version),
      UNIQUE KEY uq_biz_doc_binding_source_version_id(local_document_version_id),
      KEY idx_biz_doc_binding_source_binding(binding_id,created_at),
      CONSTRAINT fk_biz_doc_binding_source_binding FOREIGN KEY(binding_id) REFERENCES biz_document_binding(id) ON DELETE RESTRICT,
      CONSTRAINT fk_biz_doc_binding_source_version FOREIGN KEY(local_document_version_id) REFERENCES local_document(id) ON DELETE RESTRICT,
      CONSTRAINT fk_biz_doc_binding_source_creator FOREIGN KEY(created_by) REFERENCES sys_user(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }

  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE biz_document_binding_source');
  }
}
