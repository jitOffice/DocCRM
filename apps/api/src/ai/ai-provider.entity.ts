import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('ai_provider')
@Index('idx_ai_provider_owner', ['ownerUserId'])
@Index('uq_ai_provider_owner_code', ['ownerUserId', 'providerCode'], { unique: true })
export class AiProviderEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'owner_user_id', type: 'varchar', length: 36, nullable: true }) ownerUserId!: string | null;
  @Column({ name: 'provider_code', type: 'varchar', length: 32, nullable: true }) providerCode!: string | null;
  @Column({ name: 'consent_version', type: 'varchar', length: 40, nullable: true }) consentVersion!: string | null;
  @Column({ name: 'consent_at', type: 'datetime', precision: 6, nullable: true }) consentAt!: Date | null;
  @Column({ type: 'varchar', length: 100 }) name!: string;
  @Column({ name: 'base_url', type: 'varchar', length: 500 }) baseUrl!: string;
  @Column({ type: 'varchar', length: 191 }) model!: string;
  @Column({ name: 'encrypted_key', type: 'text', nullable: true, select: false }) encryptedKey!:
    string | null;
  @Column({ name: 'has_key', type: 'boolean', default: false }) hasKey!: boolean;
  @Column({ type: 'boolean', default: true }) enabled!: boolean;
  @Column({ name: 'is_default', type: 'boolean', default: false }) isDefault!: boolean;
  @Column({ type: 'double', nullable: true }) temperature!: number | null;
  @Column({ name: 'max_tokens', type: 'int' }) maxTokens!: number;
  @Column({ name: 'token_parameter', type: 'varchar', length: 32 }) tokenParameter!:
    'max_tokens' | 'max_completion_tokens';
  @Column({ name: 'include_usage', type: 'boolean', default: true }) includeUsage!: boolean;
  @Column({ name: 'timeout_ms', type: 'int' }) timeoutMs!: number;
  @Column({ type: 'int', default: 1 }) retries!: number;
  @Column({ type: 'int', default: 1 }) version!: number;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
  @DeleteDateColumn({ name: 'deleted_at', type: 'datetime', precision: 6, nullable: true }) deletedAt!: Date | null;
}

@Entity('ai_call_log')
export class AiCallLogEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'provider_id', type: 'varchar', length: 36 }) providerId!: string;
  @Column({ name: 'user_id', type: 'varchar', length: 36 }) userId!: string;
  @Column({ name: 'run_id', type: 'varchar', length: 36, nullable: true }) runId!: string | null;
  @Column({ type: 'varchar', length: 191 }) model!: string;
  @Column({ type: 'varchar', length: 20 }) purpose!: 'CONNECTION_TEST' | 'ANSWER';
  @Column({ type: 'varchar', length: 20 }) status!: 'SUCCESS' | 'FAILED' | 'CANCELLED';
  @Column({ type: 'int' }) attempts!: number;
  @Column({ name: 'duration_ms', type: 'int' }) durationMs!: number;
  @Column({ name: 'prompt_tokens', type: 'int', nullable: true }) promptTokens!: number | null;
  @Column({ name: 'completion_tokens', type: 'int', nullable: true }) completionTokens!:
    number | null;
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true }) errorCode!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
