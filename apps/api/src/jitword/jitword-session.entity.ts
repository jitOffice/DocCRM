import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('biz_jitword_session')
@Index('uq_jitword_session_jti', ['jti'], { unique: true })
@Index('idx_jitword_session_actor_status_expiry', ['actorId', 'status', 'expiresAt'])
@Index('idx_jitword_session_binding_status', ['bindingId', 'status', 'createdAt'])
@Index('idx_jitword_session_business_status', ['businessType', 'businessId', 'status'])
export class JitwordSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'binding_id', type: 'varchar', length: 36 })
  bindingId!: string;

  @Column({ name: 'business_type', type: 'varchar', length: 32 })
  businessType!: 'lead' | 'customer' | 'opportunity' | 'contract' | 'ticket' | 'delivery' | 'success';

  @Column({ name: 'business_id', type: 'varchar', length: 36 })
  businessId!: string;

  @Column({ name: 'actor_id', type: 'varchar', length: 36 })
  actorId!: string;

  @Column({ name: 'doc_id', type: 'varchar', length: 191 })
  docId!: string;

  @Column({ name: 'jti', type: 'varchar', length: 200, nullable: true })
  jti!: string | null;

  @Column({ name: 'origin', type: 'varchar', length: 255 })
  origin!: string;

  @Column({ name: 'permission', type: 'varchar', length: 8 })
  permission!: 'READ' | 'EDIT';

  @Column({ name: 'status', type: 'varchar', length: 24, default: 'ISSUING' })
  status!: 'ISSUING' | 'ACTIVE' | 'REVOKE_PENDING' | 'REVOKED' | 'EXPIRED' | 'FAILED';

  @Column({ name: 'expires_at', type: 'datetime', precision: 6 })
  expiresAt!: Date;

  @Column({ name: 'revoke_reason', type: 'varchar', length: 80, nullable: true })
  revokeReason!: string | null;

  @Column({ name: 'revoke_attempts', type: 'int', default: 0 })
  revokeAttempts!: number;

  @Column({ name: 'revoked_at', type: 'datetime', precision: 6, nullable: true })
  revokedAt!: Date | null;

  @Column({ name: 'last_error_code', type: 'varchar', length: 64, nullable: true })
  lastErrorCode!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt!: Date;
}
