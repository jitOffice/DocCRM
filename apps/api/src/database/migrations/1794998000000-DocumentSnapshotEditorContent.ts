import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DocumentSnapshotEditorContent1794998000000 implements MigrationInterface {
  name = 'DocumentSnapshotEditorContent1794998000000';
  async up(r: QueryRunner): Promise<void> {
    await r.query('ALTER TABLE crm_document_save_request ADD content_json MEDIUMTEXT NULL');
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query('ALTER TABLE crm_document_save_request DROP COLUMN content_json');
  }
}
