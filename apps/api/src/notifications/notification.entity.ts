import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity('sys_notification')
@Index('uq_notification_event_recipient', ['eventKey', 'recipientId'], { unique: true })
@Index('idx_notification_recipient_created', ['recipientId', 'createdAt'])
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'recipient_id', type: 'varchar', length: 36 }) recipientId!: string;
  @Column({ name: 'event_key', type: 'varchar', length: 191 }) eventKey!: string;
  @Column({ type: 'varchar', length: 50 }) kind!: string;
  @Column({ type: 'varchar', length: 191 }) title!: string;
  @Column({ name: 'resource_code', type: 'varchar', length: 32, nullable: true }) resourceCode!:
    string | null;
  @Column({ name: 'resource_id', type: 'varchar', length: 36, nullable: true }) resourceId!:
    string | null;
  @Column({ name: 'read_at', type: 'datetime', precision: 6, nullable: true }) readAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
