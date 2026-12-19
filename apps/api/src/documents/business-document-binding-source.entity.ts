import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('biz_document_binding_source')
@Index('uq_biz_doc_binding_source_version', ['localDocumentId', 'localDocumentVersion'], {
  unique: true,
})
@Index('uq_biz_doc_binding_source_version_id', ['localDocumentVersionId'], { unique: true })
@Index('idx_biz_doc_binding_source_binding', ['bindingId', 'createdAt'])
export class BusinessDocumentBindingSourceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'binding_id', type: 'varchar', length: 36 })
  bindingId!: string;

  /** Stable local attachment root ID shared by all uploaded versions. */
  @Column({ name: 'local_document_id', type: 'varchar', length: 36 })
  localDocumentId!: string;

  @Column({ name: 'local_document_version', type: 'int', unsigned: true })
  localDocumentVersion!: number;

  /** Immutable row ID for the exact attachment version imported into JitWord. */
  @Column({ name: 'local_document_version_id', type: 'varchar', length: 36 })
  localDocumentVersionId!: string;

  @Column({ name: 'import_mode', type: 'varchar', length: 32 })
  importMode!: 'NEW' | 'REIMPORT_PREVIOUS';

  @Column({ type: 'char', length: 64 })
  sha256!: string;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status!: 'PENDING' | 'IMPORTING' | 'IMPORTED' | 'FAILED';

  @Column({ name: 'import_attempt_id', type: 'varchar', length: 36, nullable: true })
  importAttemptId!: string | null;

  @Column({ name: 'import_actor_id', type: 'varchar', length: 36, nullable: true })
  importActorId!: string | null;

  @Column({ name: 'import_lease_until', type: 'datetime', precision: 6, nullable: true })
  importLeaseUntil!: Date | null;

  @Column({ name: 'error_code', type: 'varchar', length: 64, nullable: true })
  errorCode!: string | null;

  @Column({ name: 'created_by', type: 'varchar', length: 36 })
  createdBy!: string;

  @Column({ name: 'imported_at', type: 'datetime', precision: 6, nullable: true })
  importedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt!: Date;
}
