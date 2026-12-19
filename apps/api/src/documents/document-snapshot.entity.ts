import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('crm_document_save_state')
export class DocumentSaveState {
  @PrimaryColumn({ name: 'binding_id', type: 'varchar', length: 36 }) bindingId!: string;
  @Column({ name: 'requested_seq', type: 'int', unsigned: true, default: 0 }) requestedSeq!: number;
  @Column({ name: 'persisted_seq', type: 'int', unsigned: true, default: 0 }) persistedSeq!: number;
  @Column({ name: 'current_version', type: 'int', unsigned: true, default: 0 })
  currentVersion!: number;
}

@Entity('crm_document_save_request')
export class DocumentSaveRequest {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 36 }) id!: string;
  @Column({ name: 'binding_id', type: 'varchar', length: 36 }) bindingId!: string;
  @Column({ name: 'event_key', type: 'varchar', length: 80 }) eventKey!: string;
  @Column({ name: 'seq', type: 'int', unsigned: true }) seq!: number;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ name: 'display_name', type: 'varchar', length: 191 }) displayName!: string;
  @Column({ name: 'origin', type: 'varchar', length: 255 }) origin!: string;
  @Column({ name: 'expected_text', type: 'mediumtext' }) expectedText!: string;
  @Column({ name: 'content_json', type: 'mediumtext', nullable: true }) contentJson!: string | null;
  @Column({ name: 'status', type: 'varchar', length: 20 }) status!: string;
  @Column({ name: 'lease_token', type: 'varchar', length: 36, nullable: true }) leaseToken!:
    string | null;
  @Column({ name: 'attempts', type: 'int', unsigned: true, default: 0 }) attempts!: number;
  @Column({ name: 'version', type: 'int', unsigned: true, default: 0 }) version!: number;
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true }) errorCode!:
    string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @Column({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}

@Entity('crm_document_snapshot')
export class DocumentSnapshot {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 36 }) id!: string;
  @Column({ name: 'binding_id', type: 'varchar', length: 36 }) bindingId!: string;
  @Column({ name: 'version', type: 'int', unsigned: true }) version!: number;
  @Column({ name: 'request_id', type: 'varchar', length: 36, nullable: true }) requestId!:
    string | null;
  @Column({ name: 'sha256', type: 'char', length: 64 }) sha256!: string;
  @Column({ name: 'byte_size', type: 'int', unsigned: true }) byteSize!: number;
  @Column({ name: 'source', type: 'varchar', length: 40 }) source!: string;
  @Column({ name: 'restored_from', type: 'int', unsigned: true, nullable: true }) restoredFrom!:
    number | null;
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @Column({ name: 'created_by_name', type: 'varchar', length: 191 }) createdByName!: string;
  @Column({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}

@Entity('crm_document_comment')
export class DocumentComment {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 36 }) id!: string;
  @Column({ name: 'binding_id', type: 'varchar', length: 36 }) bindingId!: string;
  @Column({ name: 'snapshot_id', type: 'varchar', length: 36 }) snapshotId!: string;
  @Column({ name: 'parent_id', type: 'varchar', length: 36, nullable: true }) parentId!:
    string | null;
  @Column({ name: 'quote', type: 'varchar', length: 500 }) quote!: string;
  @Column({ name: 'start_offset', type: 'int', unsigned: true }) start!: number;
  @Column({ name: 'body', type: 'varchar', length: 2000 }) body!: string;
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @Column({ name: 'created_by_name', type: 'varchar', length: 191 }) createdByName!: string;
  @Column({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}

export const SNAPSHOT_ENTITIES = [
  DocumentSaveState,
  DocumentSaveRequest,
  DocumentSnapshot,
  DocumentComment,
];
