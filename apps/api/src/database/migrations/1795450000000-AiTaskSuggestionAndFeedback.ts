import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiTaskSuggestionAndFeedback1795450000000 implements MigrationInterface {
  name = 'AiTaskSuggestionAndFeedback1795450000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE ai_task_suggestion(id varchar(36) PRIMARY KEY,run_id varchar(36) NOT NULL,owner_id varchar(36) NOT NULL,conversation_id varchar(36) NOT NULL,payload json NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),KEY idx_ai_task_suggestion_run(run_id),KEY idx_ai_task_suggestion_owner(owner_id),CONSTRAINT fk_ai_task_suggestion_run FOREIGN KEY(run_id) REFERENCES ai_run(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `ALTER TABLE ai_task_creation ADD COLUMN conversation_id varchar(36) NULL, ADD COLUMN suggestion_id varchar(36) NULL, ADD COLUMN suggestion_summary text NULL, ADD COLUMN suggestion json NULL, ADD COLUMN evidence_refs json NULL, ADD COLUMN final_content json NULL`,
    );
    await r.query(
      `ALTER TABLE activity ADD COLUMN task_id varchar(36) NULL, ADD KEY idx_activity_task(task_id)`,
    );
  }
  async down(r: QueryRunner) {
    await r.query('ALTER TABLE activity DROP INDEX idx_activity_task, DROP COLUMN task_id');
    await r.query(
      'ALTER TABLE ai_task_creation DROP COLUMN final_content, DROP COLUMN evidence_refs, DROP COLUMN suggestion, DROP COLUMN suggestion_summary, DROP COLUMN suggestion_id, DROP COLUMN conversation_id',
    );
    await r.query('DROP TABLE ai_task_suggestion');
  }
}
