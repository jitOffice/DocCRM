import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../crm/entities/owned.entity';
@Entity('contract_amendment')
@Index('idx_amendment_contract', ['contractId', 'createdAt'])
export class ContractAmendmentEntity extends OwnedEntity {
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'contract_id', type: 'varchar', length: 36 }) contractId!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'base_version', type: 'int' }) baseVersion!: number;
  @Column({ name: 'original_snapshot', type: 'json' }) originalSnapshot!: Record<string, unknown>;
  @Column({ type: 'json' }) proposed!: Record<string, unknown>;
  @Column({ type: 'json' }) differences!: Array<{ field: string; before: unknown; after: unknown }>;
  @Column({ type: 'text' }) reason!: string;
  @Column({ name: 'applicant_id', type: 'varchar', length: 36 }) applicantId!: string;
  @Column({ type: 'int', default: 1 }) version!: number;
  @Column({ name: 'approval_status', type: 'varchar', length: 20, default: 'DRAFT' })
  approvalStatus!: string;
  @Column({ name: 'approval_instance_id', type: 'varchar', length: 36, nullable: true })
  approvalInstanceId!: string | null;
  @Column({ name: 'approval_reason', type: 'text', nullable: true }) approvalReason!: string | null;
  @Column({ name: 'applied_by', type: 'varchar', length: 36, nullable: true }) appliedBy!:
    string | null;
  @Column({ name: 'applied_at', type: 'datetime', precision: 6, nullable: true })
  appliedAt!: Date | null;
  @Column({ name: 'applied_version', type: 'int', nullable: true }) appliedVersion!: number | null;
}
