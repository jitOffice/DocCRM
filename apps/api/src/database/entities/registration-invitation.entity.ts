import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity('sys_registration_invitation')
export class RegistrationInvitationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'token_hash', type: 'varchar', length: 64, unique: true }) tokenHash!: string;
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @Index() @Column({ name: 'department_id', type: 'varchar', length: 36 }) departmentId!: string;
  @Column({ name: 'role_ids', type: 'json' }) roleIds!: string[];
  @Column({ name: 'expires_at', type: 'datetime', precision: 6 }) expiresAt!: Date;
  @Column({ name: 'revoked_at', type: 'datetime', precision: 6, nullable: true })
  revokedAt!: Date | null;
  @Column({ name: 'used_at', type: 'datetime', precision: 6, nullable: true }) usedAt!: Date | null;
  @Index() @Column({ name: 'used_by', type: 'varchar', length: 36, nullable: true }) usedBy!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
