import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { LocalDocumentBusinessType as DocumentBusinessType } from './local-document.types';

@Entity('local_document')
@Index('idx_local_document_business', ['businessType', 'businessId', 'createdAt'])
@Index('uq_local_document_previous', ['previousVersionId'], { unique: true })
export class LocalDocumentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'root_id', type: 'varchar', length: 36 }) rootId!: string;
  @Column({ name: 'business_type', type: 'varchar', length: 32 })
  businessType!: DocumentBusinessType;
  @Column({ name: 'business_id', type: 'varchar', length: 36 }) businessId!: string;
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ type: 'varchar', length: 40 }) category!: string;
  @Column({ name: 'original_name', type: 'varchar', length: 191 }) originalName!: string;
  @Column({ type: 'varchar', length: 10 }) format!: 'txt' | 'doc' | 'docx' | 'xlsx';
  @Column({ name: 'byte_size', type: 'int', unsigned: true }) byteSize!: number;
  @Column({ type: 'char', length: 64 }) sha256!: string;
  @Column({ name: 'previous_version_id', type: 'varchar', length: 36, nullable: true })
  previousVersionId!: string | null;
  @Column({ type: 'int', unsigned: true, default: 1 }) version!: number;
  @Column({ type: 'varchar', length: 20, default: 'PENDING' }) status!:
    'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'DELETED';
  @Column({ type: 'int', unsigned: true, default: 1 }) generation!: number;
  @Column({ name: 'parse_attempts', type: 'int', unsigned: true, default: 0 })
  parseAttempts!: number;
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true }) errorCode!:
    string | null;
  @Column({ name: 'chunk_count', type: 'int', unsigned: true, default: 0 }) chunkCount!: number;
  @Column({ name: 'file_removed', type: 'boolean', default: false }) fileRemoved!: boolean;
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}

@Entity('document_chunk')
@Index('uq_document_chunk_position', ['documentId', 'ordinal'], { unique: true })
export class DocumentChunkEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'document_id', type: 'varchar', length: 36 }) documentId!: string;
  @Column({ type: 'int', unsigned: true }) ordinal!: number;
  @Column({ type: 'varchar', length: 191 }) locator!: string;
  @Column({ type: 'text' }) text!: string;
}
