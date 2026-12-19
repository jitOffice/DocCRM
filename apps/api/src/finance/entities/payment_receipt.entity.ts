import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../../crm/entities/owned.entity';
@Entity('payment_receipt')
@Index('idx_payment_receipt_owner', ['ownerId'])
export class PaymentReceiptEntity extends OwnedEntity {
  @Column({ name: 'receipt_code', type: 'varchar', length: 40 }) receiptCode!: string;
  @Column({ name: 'plan_id', type: 'varchar', length: 36 }) planId!: string;
  @Column({ name: 'contract_id', type: 'varchar', length: 36 }) contractId!: string;
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'amount', type: 'decimal', precision: 18, scale: 2 }) amount!: string;
  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'CNY' }) currency!: string;
  @Column({ name: 'received_at', type: 'datetime', precision: 6 }) receivedAt!: Date;
  @Column({ name: 'reference', type: 'varchar', length: 100 }) reference!: string;
  @Column({ name: 'idempotency_key', type: 'varchar', length: 36 }) idempotencyKey!: string;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ name: 'note', type: 'text', nullable: true }) note!: string | null;
  @Column({ name: 'reversed_at', type: 'datetime', nullable: true, precision: 6 })
  reversedAt!: Date | null;
  @Column({ name: 'reversed_by', type: 'varchar', length: 36, nullable: true }) reversedBy!:
    string | null;
  @Column({ name: 'reverse_reason', type: 'text', nullable: true }) reverseReason!: string | null;
}
