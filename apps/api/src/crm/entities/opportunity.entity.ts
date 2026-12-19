import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from './owned.entity';
@Entity('opportunity')
@Index('idx_opportunity_owner', ['ownerId'])
@Index('idx_opportunity_department', ['departmentId'])
export class OpportunityEntity extends OwnedEntity {
  @Column({ name: 'opportunity_code', type: 'varchar', length: 40 }) opportunityCode!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'primary_contact_id', type: 'varchar', length: 36, nullable: true })
  primaryContactId!: string | null;
  @Column({ name: 'amount', type: 'decimal', default: '0.00', precision: 18, scale: 2 })
  amount!: string;
  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'CNY' }) currency!: string;
  @Column({ name: 'stage', type: 'varchar', length: 32, default: 'DISCOVERY' }) stage!: string;
  @Column({ name: 'probability', type: 'int', default: 10 }) probability!: number;
  @Column({ name: 'expected_close_date', type: 'date', nullable: true }) expectedCloseDate!:
    string | null;
  @Column({ name: 'source_lead_id', type: 'varchar', length: 36, nullable: true }) sourceLeadId!:
    string | null;
  @Column({ name: 'competitor', type: 'varchar', length: 191, nullable: true }) competitor!:
    string | null;
  @Column({ name: 'risk_level', type: 'varchar', length: 20, default: 'LOW' }) riskLevel!: string;
  @Column({ name: 'description', type: 'text', nullable: true }) description!: string | null;
  @Column({ name: 'closed_at', type: 'datetime', nullable: true, precision: 6 })
  closedAt!: Date | null;
  @Column({ name: 'close_reason', type: 'text', nullable: true }) closeReason!: string | null;
}
