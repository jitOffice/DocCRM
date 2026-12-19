import type { MigrationInterface, QueryRunner } from 'typeorm';

export class M1GDocumentBindings1794561000000 implements MigrationInterface {
  name = 'M1GDocumentBindings1794561000000';

  async up(r: QueryRunner): Promise<void> {
    await r.query(
      "CREATE TABLE biz_document_binding (id varchar(36) NOT NULL PRIMARY KEY,business_type varchar(32) NOT NULL,business_id varchar(36) NOT NULL,doc_id varchar(191) NOT NULL,name varchar(191) NOT NULL,category varchar(40) NOT NULL,description varchar(500) NULL,status varchar(20) NOT NULL DEFAULT 'ACTIVE',created_by varchar(36) NOT NULL,archived_by varchar(36) NULL,archived_at datetime(6) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),UNIQUE KEY uq_biz_document_doc_id(doc_id),KEY idx_biz_document_binding(business_type,business_id,status,created_at),KEY idx_biz_document_creator(created_by,created_at),CONSTRAINT fk_biz_document_creator FOREIGN KEY(created_by) REFERENCES sys_user(id) ON DELETE RESTRICT,CONSTRAINT fk_biz_document_archived_by FOREIGN KEY(archived_by) REFERENCES sys_user(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
  }

  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE biz_document_binding');
  }
}
