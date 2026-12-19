import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../../crm/entities/owned.entity';
@Entity('contract')
@Index('idx_contract_owner', ['ownerId'])
export class ContractEntity extends OwnedEntity {
  @Column({ name: 'approval_status', type: 'varchar', length: 20, default: 'DRAFT' })
  approvalStatus!: string;
  @Column({ name: 'approval_instance_id', type: 'varchar', length: 36, nullable: true })
  approvalInstanceId!: string | null;
  @Column({ name: 'approval_reason', type: 'text', nullable: true }) approvalReason!: string | null;
  @Column({ name: 'contract_code', type: 'varchar', length: 40 }) contractCode!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'opportunity_id', type: 'varchar', length: 36, nullable: true }) opportunityId!:
    string | null;
  @Column({ name: 'quote_id', type: 'varchar', length: 36, nullable: true }) quoteId!:
    string | null;
  @Column({ name: 'quote_revision_id', type: 'varchar', length: 36, nullable: true })
  quoteRevisionId!: string | null;
  @Column({ name: 'amount', type: 'decimal', precision: 18, scale: 2 }) amount!: string;
  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'CNY' }) currency!: string;
  @Column({ name: 'sign_date', type: 'date', nullable: true }) signDate!: string | null;
  @Column({ name: 'effective_date', type: 'date', nullable: true }) effectiveDate!: string | null;
  @Column({ name: 'expiry_date', type: 'date', nullable: true }) expiryDate!: string | null;
  @Column({ name: 'archive_reference', type: 'varchar', length: 191, nullable: true })
  archiveReference!: string | null;
  @Column({ name: 'status', type: 'varchar', length: 32, default: 'DRAFT' }) status!: string;
  @Column({ name: 'description', type: 'text', nullable: true }) description!: string | null;
  @Column({ name: 'version', type: 'int', default: 1 }) version!: number;
}
