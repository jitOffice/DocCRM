import type { MigrationInterface, QueryRunner } from 'typeorm';
export class TeamInvitations1795160000000 implements MigrationInterface {
  name = 'TeamInvitations1795160000000';
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE sys_registration_invitation (
      id varchar(36) NOT NULL PRIMARY KEY, token_hash varchar(64) NOT NULL UNIQUE,
      created_by varchar(36) NOT NULL, department_id varchar(36) NOT NULL,
      role_ids json NOT NULL, expires_at datetime(6) NOT NULL,
      revoked_at datetime(6) NULL, used_at datetime(6) NULL, used_by varchar(36) NULL,
      created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      INDEX idx_registration_invitation_department (department_id), INDEX idx_registration_invitation_user (used_by),
      CONSTRAINT fk_registration_invitation_department FOREIGN KEY (department_id) REFERENCES sys_department(id) ON DELETE RESTRICT,
      CONSTRAINT fk_registration_invitation_creator FOREIGN KEY (created_by) REFERENCES sys_user(id) ON DELETE RESTRICT,
      CONSTRAINT fk_registration_invitation_user FOREIGN KEY (used_by) REFERENCES sys_user(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
  }
  async down(): Promise<void> {
    throw new Error('Invitation history must be retained; use a forward migration');
  }
}
