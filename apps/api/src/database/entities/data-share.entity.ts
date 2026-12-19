import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type DataShareGranteeType = 'USER' | 'DEPARTMENT';
export type DataShareSource = 'MANUAL' | 'OWNER_ASSIGNMENT';

@Entity('sys_data_share')
@Index('idx_data_share_resource', ['resourceCode', 'resourceId', 'action'])
@Index('idx_data_share_grantee', ['granteeType', 'granteeId'])
export class DataShareEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'resource_code', type: 'varchar', length: 64 })
  resourceCode!: string;

  @Column({ name: 'resource_id', type: 'varchar', length: 64 })
  resourceId!: string;

  @Column({ type: 'varchar', length: 32 })
  action!: string;

  @Column({ name: 'grantee_type', type: 'varchar', length: 20 })
  granteeType!: DataShareGranteeType;

  @Column({ name: 'grantee_id', type: 'varchar', length: 36 })
  granteeId!: string;

  @Column({ name: 'granted_by', type: 'varchar', length: 36, nullable: true })
  grantedBy!: string | null;

  /**
   * Source of the grant. Manual shares are never removed automatically; shares created
   * by an owner transfer are tracked against the business record that required them so
   * a later transfer can revoke only that narrow grant.
   */
  @Column({ type: 'varchar', length: 32, default: 'MANUAL' })
  source!: DataShareSource;

  @Column({ name: 'source_resource_code', type: 'varchar', length: 64, nullable: true })
  sourceResourceCode!: string | null;

  @Column({ name: 'source_resource_id', type: 'varchar', length: 64, nullable: true })
  sourceResourceId!: string | null;

  @Column({ name: 'expires_at', type: 'datetime', precision: 6, nullable: true })
  expiresAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt!: Date;
}
