import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Add account-scoped AI provider configurations while preserving the existing
 * administrator-managed global provider records and their call-log references.
 */
export class M6PersonalAiProviders1794575000000 implements MigrationInterface {
  name = 'M6PersonalAiProviders1794575000000';

  async up(r: QueryRunner): Promise<void> {
    await r.query('ALTER TABLE ai_provider DROP INDEX uq_ai_provider_default');
    await r.query('ALTER TABLE ai_provider DROP COLUMN default_slot');
    await r.query(`ALTER TABLE ai_provider
      ADD COLUMN owner_user_id varchar(36) NULL AFTER id,
      ADD COLUMN provider_code varchar(32) NULL AFTER owner_user_id,
      ADD COLUMN consent_version varchar(40) NULL,
      ADD COLUMN consent_at datetime(6) NULL,
      ADD COLUMN deleted_at datetime(6) NULL,
      ADD COLUMN default_slot varchar(36) GENERATED ALWAYS AS (
        CASE WHEN is_default=1 THEN COALESCE(owner_user_id,'GLOBAL') ELSE NULL END
      ) STORED`);
    await r.query(`ALTER TABLE ai_provider
      ADD UNIQUE KEY uq_ai_provider_default(default_slot),
      ADD UNIQUE KEY uq_ai_provider_owner_code(owner_user_id,provider_code),
      ADD KEY idx_ai_provider_owner(owner_user_id),
      ADD CONSTRAINT fk_ai_provider_owner FOREIGN KEY(owner_user_id)
        REFERENCES sys_user(id) ON DELETE RESTRICT`);
  }

  async down(r: QueryRunner): Promise<void> {
    const rows = await r.query(
      'SELECT COUNT(*) AS total FROM ai_provider WHERE owner_user_id IS NOT NULL',
    );
    if (Number(rows?.[0]?.total ?? 0) > 0) {
      throw new Error(
        'Cannot revert personal AI provider migration while personal provider rows exist; export/remove those rows first.',
      );
    }
    await r.query('ALTER TABLE ai_provider DROP FOREIGN KEY fk_ai_provider_owner');
    await r.query(`ALTER TABLE ai_provider
      DROP INDEX uq_ai_provider_default,
      DROP INDEX uq_ai_provider_owner_code,
      DROP INDEX idx_ai_provider_owner,
      DROP COLUMN default_slot,
      DROP COLUMN owner_user_id,
      DROP COLUMN provider_code,
      DROP COLUMN consent_version,
      DROP COLUMN consent_at,
      DROP COLUMN deleted_at`);
    await r.query(`ALTER TABLE ai_provider
      ADD COLUMN default_slot tinyint GENERATED ALWAYS AS (
        CASE WHEN is_default=1 THEN 1 ELSE NULL END
      ) STORED,
      ADD UNIQUE KEY uq_ai_provider_default(default_slot)`);
  }
}
