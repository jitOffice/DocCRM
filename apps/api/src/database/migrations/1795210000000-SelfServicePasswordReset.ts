import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SelfServicePasswordReset1795210000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE sys_password_reset (
      email_hash char(64) NOT NULL PRIMARY KEY, user_id varchar(36) NULL,
      auth_version int NULL, code_hash char(64) NULL, created_at datetime(6) NOT NULL,
      expires_at datetime(6) NOT NULL, attempts int NOT NULL DEFAULT 0,
      verified_at datetime(6) NULL, reset_token_hash char(64) NULL,
      token_expires_at datetime(6) NULL, used_at datetime(6) NULL,
      UNIQUE KEY uq_password_reset_token (reset_token_hash), KEY idx_password_reset_expiry (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await runner.query(`CREATE TABLE sys_password_reset_rate (
      key_hash char(64) NOT NULL PRIMARY KEY, window_start datetime(6) NOT NULL,
      last_sent_at datetime(6) NULL, attempts int NOT NULL DEFAULT 0,
      KEY idx_password_reset_rate_expiry (window_start)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE sys_password_reset_rate');
    await runner.query('DROP TABLE sys_password_reset');
  }
}
