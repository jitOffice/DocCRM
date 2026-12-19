import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { OwnedEntity } from '../crm/entities/owned.entity';
@Entity('service_ticket')
@Index('idx_ticket_owner_state', ['ownerId', 'status'])
export class ServiceTicketEntity extends OwnedEntity {
  @Column({ name: 'ticket_code', type: 'varchar', length: 40 }) ticketCode!: string;
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ type: 'text' }) description!: string;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'delivery_id', type: 'varchar', length: 36, nullable: true }) deliveryId!:
    string | null;
  @Column({ name: 'contact_id', type: 'varchar', length: 36, nullable: true }) contactId!:
    string | null;
  @Column({ name: 'contract_id', type: 'varchar', length: 36, nullable: true }) contractId!:
    string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @Column({ type: 'varchar', length: 24, default: 'NEW' }) status!: string;
  @Column({ type: 'varchar', length: 16, default: 'MEDIUM' }) priority!: string;
  @Column({ name: 'response_due_at', type: 'datetime', precision: 6 }) responseDueAt!: Date;
  @Column({ name: 'due_at', type: 'datetime', precision: 6 }) dueAt!: Date;
  @Column({ name: 'accepted_at', type: 'datetime', precision: 6, nullable: true })
  acceptedAt!: Date | null;
  @Column({ name: 'first_response_at', type: 'datetime', precision: 6, nullable: true })
  firstResponseAt!: Date | null;
  @Column({ name: 'resolved_at', type: 'datetime', precision: 6, nullable: true })
  resolvedAt!: Date | null;
  @Column({ name: 'closed_at', type: 'datetime', precision: 6, nullable: true })
  closedAt!: Date | null;
  @Column({ type: 'text', nullable: true }) resolution!: string | null;
  @Column({ type: 'int', default: 1 }) version!: number;
  @Column({ name: 'feedback_rating', type: 'int', nullable: true }) feedbackRating!: number | null;
  @Column({ name: 'feedback_comment', type: 'text', nullable: true }) feedbackComment!:
    string | null;
  @Column({ name: 'feedback_reference', type: 'varchar', length: 191, nullable: true })
  feedbackReference!: string | null;
  @Column({ name: 'feedback_by', type: 'varchar', length: 36, nullable: true }) feedbackBy!:
    string | null;
  @Column({ name: 'feedback_at', type: 'datetime', precision: 6, nullable: true })
  feedbackAt!: Date | null;
}
@Entity('service_ticket_record')
@Index('uq_ticket_record_version', ['ticketId', 'version'], { unique: true })
export class ServiceTicketRecordEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'ticket_id', type: 'varchar', length: 36 }) ticketId!: string;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ type: 'varchar', length: 32 }) kind!: string;
  @Column({ type: 'text' }) content!: string;
  @Column({ type: 'json', nullable: true }) metadata!: Record<string, unknown> | null;
  @Column({ type: 'int' }) version!: number;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
@Entity('service_ticket_attachment')
@Index('idx_ticket_attachment', ['ticketId', 'createdAt'])
export class ServiceTicketAttachmentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'ticket_id', type: 'varchar', length: 36 }) ticketId!: string;
  @Column({ name: 'uploaded_by', type: 'varchar', length: 36 }) uploadedBy!: string;
  @Column({ name: 'original_name', type: 'varchar', length: 191 }) originalName!: string;
  @Column({ name: 'byte_size', type: 'int', unsigned: true }) byteSize!: number;
  @Column({ type: 'char', length: 64 }) sha256!: string;
  @Column({ name: 'deleted_at', type: 'datetime', precision: 6, nullable: true })
  deletedAt!: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
