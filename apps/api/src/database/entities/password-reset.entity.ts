import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('sys_password_reset')
@Index('idx_password_reset_expiry', ['expiresAt'])
@Index('uq_password_reset_token', ['resetTokenHash'], { unique: true })
export class PasswordResetEntity {
  @PrimaryColumn({ name: 'email_hash', type: 'char', length: 64 }) emailHash!: string;
  @Column({ name: 'user_id', type: 'varchar', length: 36, nullable: true }) userId!: string | null;
  @Column({ name: 'auth_version', type: 'int', nullable: true }) authVersion!: number | null;
  @Column({ name: 'code_hash', type: 'char', length: 64, nullable: true }) codeHash!: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @Column({ name: 'expires_at', type: 'datetime', precision: 6 }) expiresAt!: Date;
  @Column({ type: 'int', default: 0 }) attempts!: number;
  @Column({ name: 'verified_at', type: 'datetime', precision: 6, nullable: true })
  verifiedAt!: Date | null;
  @Column({ name: 'reset_token_hash', type: 'char', length: 64, nullable: true }) resetTokenHash!:
    string | null;
  @Column({ name: 'token_expires_at', type: 'datetime', precision: 6, nullable: true })
  tokenExpiresAt!: Date | null;
  @Column({ name: 'used_at', type: 'datetime', precision: 6, nullable: true }) usedAt!: Date | null;
}
