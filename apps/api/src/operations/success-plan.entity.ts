import { Column, Entity } from 'typeorm';
import { OwnedEntity } from '../crm/entities/owned.entity';
@Entity('customer_success_plan')
export class SuccessPlanEntity extends OwnedEntity {
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'ticket_id', type: 'varchar', length: 36, nullable: true }) ticketId!:
    string | null;
  @Column({ name: 'contract_id', type: 'varchar', length: 36, nullable: true }) contractId!:
    string | null;
  @Column({ type: 'varchar', length: 24 }) kind!: string;
  @Column({ type: 'varchar', length: 24, default: 'PLANNED' }) status!: string;
  @Column({ type: 'varchar', length: 20, default: 'WATCH' }) health!: string;
  @Column({ type: 'text' }) assessment!: string;
  @Column({ name: 'target_date', type: 'date' }) targetDate!: string;
  @Column({ name: 'next_follow_up_at', type: 'datetime', precision: 6 }) nextFollowUpAt!: Date;
  @Column({ name: 'expected_amount', type: 'decimal', precision: 18, scale: 2 })
  expectedAmount!: string;
  @Column({ type: 'varchar', length: 3, default: 'CNY' }) currency!: string;
  @Column({ name: 'opportunity_id', type: 'varchar', length: 36, nullable: true }) opportunityId!:
    string | null;
  @Column({ name: 'task_id', type: 'varchar', length: 36, nullable: true }) taskId!: string | null;
  @Column({ name: 'outcome_contract_id', type: 'varchar', length: 36, nullable: true })
  outcomeContractId!: string | null;
  @Column({ type: 'int', default: 1 }) version!: number;
}
