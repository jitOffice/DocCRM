import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from './owned.entity';
@Entity('task')
@Index('idx_task_owner', ['ownerId'])
@Index('idx_task_department', ['departmentId'])
export class TaskEntity extends OwnedEntity {
  @Column({ name: 'name', type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'description', type: 'text', nullable: true }) description!: string | null;
  @Column({ name: 'customer_id', type: 'varchar', length: 36, nullable: true }) customerId!:
    string | null;
  @Column({ name: 'lead_id', type: 'varchar', length: 36, nullable: true }) leadId!: string | null;
  @Column({ name: 'opportunity_id', type: 'varchar', length: 36, nullable: true }) opportunityId!:
    string | null;
  @Column({ name: 'due_at', type: 'datetime', precision: 6 }) dueAt!: Date;
  @Column({ name: 'priority', type: 'varchar', length: 20, default: 'MEDIUM' }) priority!: string;
  @Column({ name: 'status', type: 'varchar', length: 32, default: 'TODO' }) status!: string;
  @Column({ name: 'completed_at', type: 'datetime', nullable: true, precision: 6 })
  completedAt!: Date | null;
}
