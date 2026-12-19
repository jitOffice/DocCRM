import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AI_PERMISSIONS, AI_PERSONAL_PERMISSIONS } from '../../ai/ai.permissions';

export class M3AiProviders1794564000000 implements MigrationInterface {
  name = 'M3AiProviders1794564000000';
  async up(r: QueryRunner) {
    await r.query(`CREATE TABLE ai_provider (
      id varchar(36) PRIMARY KEY, name varchar(100) NOT NULL, base_url varchar(500) NOT NULL, model varchar(191) NOT NULL,
      encrypted_key text NULL,has_key tinyint NOT NULL DEFAULT 0,enabled tinyint NOT NULL DEFAULT 1,is_default tinyint NOT NULL DEFAULT 0,
      default_slot tinyint GENERATED ALWAYS AS (CASE WHEN is_default=1 THEN 1 ELSE NULL END) STORED,
      temperature double NULL,max_tokens int NOT NULL,token_parameter varchar(32) NOT NULL,include_usage tinyint NOT NULL DEFAULT 1,
      timeout_ms int NOT NULL,retries int NOT NULL DEFAULT 1,version int NOT NULL DEFAULT 1,
      created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
      UNIQUE KEY uq_ai_provider_default(default_slot)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    await r.query(`CREATE TABLE ai_call_log (
      id varchar(36) PRIMARY KEY,provider_id varchar(36) NOT NULL,user_id varchar(36) NOT NULL,run_id varchar(36) NULL,
      model varchar(191) NOT NULL,purpose varchar(20) NOT NULL,status varchar(20) NOT NULL,attempts int NOT NULL,duration_ms int NOT NULL,
      prompt_tokens int NULL,completion_tokens int NULL,error_code varchar(40) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      KEY idx_ai_log_user(user_id,created_at),KEY idx_ai_log_run(run_id),
      CONSTRAINT fk_ai_log_provider FOREIGN KEY(provider_id) REFERENCES ai_provider(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    for (const [code, name] of Object.entries(AI_PERMISSIONS)) {
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'ai', code.split(':').slice(1).join(':'), name, 'ACTIVE'],
      );
      await r.query(
        'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
        [code, 'SYS_ADMIN'],
      );
      if (AI_PERSONAL_PERMISSIONS.includes(code))
        for (const role of [
          'SALES',
          'SALES_MANAGER',
          'PRESALES',
          'LEGAL',
          'DELIVERY',
          'CUSTOMER_SUCCESS',
          'FINANCE',
        ]) {
          await r.query(
            'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
            [code, role],
          );
        }
    }
  }
  async down(r: QueryRunner) {
    for (const code of Object.keys(AI_PERMISSIONS))
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    await r.query('DROP TABLE ai_call_log');
    await r.query('DROP TABLE ai_provider');
  }
}
