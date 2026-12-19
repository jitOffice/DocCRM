import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiTaskCreation1795400000000 implements MigrationInterface {
  name = 'AiTaskCreation1795400000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE ai_task_creation(id varchar(36) PRIMARY KEY,run_id varchar(36) NOT NULL,owner_id varchar(36) NOT NULL,request_key varchar(64) NOT NULL,task_id varchar(36) NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),UNIQUE KEY uq_ai_task_creation_request(owner_id,request_key),KEY idx_ai_task_creation_run(run_id),KEY idx_ai_task_creation_task(task_id),CONSTRAINT fk_ai_task_creation_run FOREIGN KEY(run_id) REFERENCES ai_run(id) ON DELETE RESTRICT,CONSTRAINT fk_ai_task_creation_task FOREIGN KEY(task_id) REFERENCES task(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
  }
  async down(r: QueryRunner) {
    await r.query('DROP TABLE ai_task_creation');
  }
}
