import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from './owned.entity';
@Entity('customer')
@Index('idx_customer_owner', ['ownerId'])
@Index('idx_customer_department', ['departmentId'])
export class CustomerEntity extends OwnedEntity {
  @Column({ name: 'is_public_pool', type: 'boolean', default: false }) isPublicPool!: boolean;
  @Column({ name: 'pool_released_at', type: 'datetime', precision: 6, nullable: true })
  poolReleasedAt!: Date | null;
  @Column({ name: 'pool_reason', type: 'varchar', length: 500, nullable: true }) poolReason!:
    string | null;
  @Column({ name: 'customer_code', type: 'varchar', length: 40 }) customerCode!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'normalized_name', type: 'varchar', length: 191 }) normalizedName!: string;
  @Column({ name: 'short_name', type: 'varchar', length: 100, nullable: true }) shortName!:
    string | null;
  @Column({ name: 'customer_type', type: 'varchar', length: 32, default: 'ENTERPRISE' })
  customerType!: string;
  @Column({ name: 'industry', type: 'varchar', length: 100, nullable: true }) industry!:
    string | null;
  @Column({ name: 'scale', type: 'varchar', length: 40, nullable: true }) scale!: string | null;
  @Column({ name: 'region', type: 'varchar', length: 100, nullable: true }) region!: string | null;
  @Column({ name: 'address', type: 'varchar', length: 500, nullable: true }) address!:
    string | null;
  @Column({ name: 'website', type: 'varchar', length: 500, nullable: true }) website!:
    string | null;
  @Column({ name: 'source', type: 'varchar', length: 100, nullable: true }) source!: string | null;
  @Column({ name: 'status', type: 'varchar', length: 32, default: 'ACTIVE' }) status!: string;
  @Column({ name: 'description', type: 'text', nullable: true }) description!: string | null;
}
