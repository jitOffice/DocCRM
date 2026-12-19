import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OnlineDocumentImportState1794978000000 implements MigrationInterface {
  async up(r: QueryRunner): Promise<void> {
    await r.query(`ALTER TABLE biz_document_binding_source
      ADD import_attempt_id varchar(36) NULL,
      ADD import_actor_id varchar(36) NULL,
      ADD import_lease_until datetime(6) NULL,
      ADD error_code varchar(64) NULL`);
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query(`ALTER TABLE biz_document_binding_source
      DROP COLUMN import_attempt_id, DROP COLUMN import_actor_id,
      DROP COLUMN import_lease_until, DROP COLUMN error_code`);
  }
}
