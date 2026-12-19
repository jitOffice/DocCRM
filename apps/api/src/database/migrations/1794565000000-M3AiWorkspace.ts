import type { MigrationInterface, QueryRunner } from 'typeorm';
export class M3AiWorkspace1794565000000 implements MigrationInterface {
  name = 'M3AiWorkspace1794565000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE ai_conversation(id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,title varchar(100) NOT NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),KEY idx_ai_conversation_owner(owner_id,created_at),CONSTRAINT fk_ai_conversation_owner FOREIGN KEY(owner_id) REFERENCES sys_user(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(`CREATE TABLE ai_run(id varchar(36) PRIMARY KEY,conversation_id varchar(36) NOT NULL,owner_id varchar(36) NOT NULL,question text NOT NULL,filters json NOT NULL,status varchar(20) NOT NULL,provider_id varchar(36) NULL,model varchar(191) NULL,answer longtext NOT NULL,evidence json NOT NULL,steps json NOT NULL,verified tinyint NOT NULL DEFAULT 0,cancel_requested tinyint NOT NULL DEFAULT 0,retrieval_ms int NULL,error_code varchar(40) NULL,
   active_owner varchar(36) GENERATED ALWAYS AS (CASE WHEN status IN ('QUEUED','RUNNING') THEN owner_id ELSE NULL END) STORED,
   created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
   UNIQUE KEY uq_ai_run_active_owner(active_owner),KEY idx_ai_run_conversation(conversation_id,created_at),KEY idx_ai_run_recovery(status,updated_at),CONSTRAINT fk_ai_run_conversation FOREIGN KEY(conversation_id) REFERENCES ai_conversation(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await r.query(`CREATE TABLE ai_action_draft(id varchar(36) PRIMARY KEY,run_id varchar(36) NOT NULL,owner_id varchar(36) NOT NULL,payload json NOT NULL,status varchar(20) NOT NULL,result_id varchar(36) NULL,
   created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),KEY idx_ai_draft_owner(owner_id,status),CONSTRAINT fk_ai_draft_run FOREIGN KEY(run_id) REFERENCES ai_run(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }
  async down(r: QueryRunner) {
    for (const table of ['ai_action_draft', 'ai_run', 'ai_conversation'])
      await r.query('DROP TABLE ' + table);
  }
}
