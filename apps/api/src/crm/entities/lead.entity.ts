import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from './owned.entity';
@Entity('lead')
@Index('idx_lead_owner', ['ownerId'])
@Index('idx_lead_department', ['departmentId'])
export class LeadEntity extends OwnedEntity {
  @Column({ name: 'is_public_pool', type: 'boolean', default: false }) isPublicPool!: boolean;
  @Column({ name: 'pool_released_at', type: 'datetime', precision: 6, nullable: true })
  poolReleasedAt!: Date | null;
  @Column({ name: 'pool_reason', type: 'varchar', length: 500, nullable: true }) poolReason!:
    string | null;
  @Column({ name: 'lead_code', type: 'varchar', length: 40 }) leadCode!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'company_name', type: 'varchar', length: 191 }) companyName!: string;
  @Column({ name: 'contact_name', type: 'varchar', length: 100 }) contactName!: string;
  @Column({ name: 'phone', type: 'varchar', length: 32, nullable: true }) phone!: string | null;
  @Column({ name: 'email', type: 'varchar', length: 191, nullable: true }) email!: string | null;
  @Column({ name: 'source', type: 'varchar', length: 100, nullable: true }) source!: string | null;
  @Column({ name: 'industry', type: 'varchar', length: 100, nullable: true }) industry!:
    string | null;
  @Column({ name: 'estimated_amount', type: 'decimal', default: '0.00', precision: 18, scale: 2 })
  estimatedAmount!: string;
  @Column({ name: 'status', type: 'varchar', length: 32, default: 'NEW' }) status!: string;
  @Column({ name: 'qualification', type: 'text', nullable: true }) qualification!: string | null;
  @Column({ name: 'next_follow_up_at', type: 'datetime', nullable: true, precision: 6 })
  nextFollowUpAt!: Date | null;
  @Column({ name: 'description', type: 'text', nullable: true }) description!: string | null;
  @Column({ name: 'converted_customer_id', type: 'varchar', length: 36, nullable: true })
  convertedCustomerId!: string | null;
  @Column({ name: 'converted_contact_id', type: 'varchar', length: 36, nullable: true })
  convertedContactId!: string | null;
  @Column({ name: 'converted_opportunity_id', type: 'varchar', length: 36, nullable: true })
  convertedOpportunityId!: string | null;
  @Column({ name: 'converted_at', type: 'datetime', nullable: true, precision: 6 })
  convertedAt!: Date | null;
  @Column({ name: 'converted_by', type: 'varchar', length: 36, nullable: true }) convertedBy!:
    string | null;
}
