import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('biz_document_binding')
@Index('uq_biz_document_doc_id', ['docId'], { unique: true })
@Index('idx_biz_document_binding', ['businessType', 'businessId', 'status', 'createdAt'])
export class BusinessDocumentBindingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'business_type', type: 'varchar', length: 32 })
  businessType!: 'lead' | 'customer' | 'opportunity' | 'contract' | 'ticket' | 'delivery' | 'success';

  @Column({ name: 'business_id', type: 'varchar', length: 36 })
  businessId!: string;

  @Column({ name: 'doc_id', type: 'varchar', length: 191 })
  docId!: string;

  @Column({ name: 'name', type: 'varchar', length: 191 })
  name!: string;

  @Column({ name: 'category', type: 'varchar', length: 40 })
  category!: string;

  @Column({ name: 'description', type: 'varchar', length: 500, nullable: true })
  description!: string | null;

  @Column({ name: 'status', type: 'varchar', length: 20, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'ARCHIVED';

  @Column({ name: 'created_by', type: 'varchar', length: 36 })
  createdBy!: string;

  @Column({ name: 'archived_by', type: 'varchar', length: 36, nullable: true })
  archivedBy!: string | null;

  @Column({ name: 'archived_at', type: 'datetime', precision: 6, nullable: true })
  archivedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt!: Date;
}
