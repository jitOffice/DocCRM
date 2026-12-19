import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../crm/entities/owned.entity';
@Entity('delivery_project')
@Index('idx_delivery_owner', ['ownerId'])
export class DeliveryProjectEntity extends OwnedEntity {
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'contract_id', type: 'varchar', length: 36 }) contractId!: string;
  @Column({ type: 'varchar', length: 24, default: 'PLANNED' }) status!: string;
  @Column({ name: 'start_date', type: 'date' }) startDate!: string;
  @Column({ name: 'due_date', type: 'date' }) dueDate!: string;
  @Column({ type: 'text', nullable: true }) description!: string | null;
  @Column({ type: 'int', default: 1 }) version!: number;
  @Column({ name: 'accepted_at', type: 'datetime', precision: 6, nullable: true })
  acceptedAt!: Date | null;
  @Column({ name: 'acceptance_reference', type: 'varchar', length: 191, nullable: true })
  acceptanceReference!: string | null;
}
@Entity('delivery_milestone')
@Index('idx_milestone_project', ['projectId'])
export class DeliveryMilestoneEntity extends OwnedEntity {
  @Column({ name: 'project_id', type: 'varchar', length: 36 }) projectId!: string;
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'due_date', type: 'date' }) dueDate!: string;
  @Column({ type: 'varchar', length: 24, default: 'TODO' }) status!: string;
  @Column({ type: 'int', default: 0 }) progress!: number;
  @Column({ type: 'text', nullable: true }) issue!: string | null;
  @Column({ name: 'acceptance_reference', type: 'varchar', length: 191, nullable: true })
  acceptanceReference!: string | null;
  @Column({ type: 'int', default: 1 }) version!: number;
}
