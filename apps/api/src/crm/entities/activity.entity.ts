import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from './owned.entity';
@Entity('activity')
@Index('idx_activity_owner', ['ownerId'])
@Index('idx_activity_department', ['departmentId'])
@Index('idx_activity_task', ['taskId'])
export class ActivityEntity extends OwnedEntity {
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'type', type: 'varchar', length: 20, default: 'CALL' }) type!: string;
  @Column({ name: 'content', type: 'text' }) content!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36, nullable: true }) customerId!:
    string | null;
  @Column({ name: 'lead_id', type: 'varchar', length: 36, nullable: true }) leadId!: string | null;
  @Column({ name: 'opportunity_id', type: 'varchar', length: 36, nullable: true }) opportunityId!:
    string | null;
  @Column({ name: 'contact_id', type: 'varchar', length: 36, nullable: true }) contactId!:
    string | null;
  @Column({ name: 'task_id', type: 'varchar', length: 36, nullable: true }) taskId!: string | null;
  @Column({ name: 'occurred_at', type: 'datetime', precision: 6 }) occurredAt!: Date;
}
