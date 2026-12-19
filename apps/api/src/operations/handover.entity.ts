import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity('delivery_handover')
@Index('uq_handover_version', ['projectId', 'version'], { unique: true })
export class DeliveryHandoverEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'project_id', type: 'varchar', length: 36 }) projectId!: string;
  @Column({ type: 'int' }) version!: number;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ type: 'text' }) reason!: string;
  @Column({ name: 'previous_owner', type: 'json' }) previousOwner!: Record<string, unknown>;
  @Column({ name: 'next_owner', type: 'json' }) nextOwner!: Record<string, unknown>;
  @Column({ type: 'json' }) notifications!: Array<{ recipientId: string; status: string }>;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
