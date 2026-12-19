import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../../crm/entities/owned.entity';
@Entity('quote')
@Index('idx_quote_owner', ['ownerId'])
export class QuoteEntity extends OwnedEntity {
  @Column({ name: 'approval_status', type: 'varchar', length: 20, default: 'DRAFT' })
  approvalStatus!: string;
  @Column({ name: 'approval_instance_id', type: 'varchar', length: 36, nullable: true })
  approvalInstanceId!: string | null;
  @Column({ name: 'approval_reason', type: 'text', nullable: true }) approvalReason!: string | null;
  @Column({ name: 'quote_code', type: 'varchar', length: 40 }) quoteCode!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'opportunity_id', type: 'varchar', length: 36, nullable: true }) opportunityId!:
    string | null;
  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'CNY' }) currency!: string;
  @Column({ name: 'status', type: 'varchar', length: 32, default: 'DRAFT' }) status!: string;
  @Column({ name: 'valid_until', type: 'date', nullable: true }) validUntil!: string | null;
  @Column({ name: 'items', type: 'json' }) items!:
    Record<string, unknown> | Array<Record<string, unknown>>;
  @Column({ name: 'net_amount', type: 'decimal', default: '0.00', precision: 18, scale: 2 })
  netAmount!: string;
  @Column({ name: 'tax_amount', type: 'decimal', default: '0.00', precision: 18, scale: 2 })
  taxAmount!: string;
  @Column({ name: 'total_amount', type: 'decimal', default: '0.00', precision: 18, scale: 2 })
  totalAmount!: string;
  @Column({ name: 'version', type: 'int', default: 1 }) version!: number;
}
