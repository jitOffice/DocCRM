import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../../crm/entities/owned.entity';
@Entity('payment_plan')
@Index('idx_payment_plan_owner', ['ownerId'])
export class PaymentPlanEntity extends OwnedEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 36 }) contractId!: string;
  @Column({ name: 'contract_revision_id', type: 'varchar', length: 36 })
  contractRevisionId!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'amount', type: 'decimal', precision: 18, scale: 2 }) amount!: string;
  @Column({ name: 'received_amount', type: 'decimal', default: '0.00', precision: 18, scale: 2 })
  receivedAmount!: string;
  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'CNY' }) currency!: string;
  @Column({ name: 'due_date', type: 'date' }) dueDate!: string;
  @Column({ name: 'status', type: 'varchar', length: 32, default: 'PENDING' }) status!: string;
  @Column({ name: 'version', type: 'int', default: 1 }) version!: number;
}
