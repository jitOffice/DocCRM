import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { GraphKind } from './graph-ontology';
@Entity('graph_outbox')
export class GraphOutboxEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'source_kind', type: 'varchar', length: 32 }) sourceKind!: GraphKind;
  @Column({ name: 'source_id', type: 'varchar', length: 36 }) sourceId!: string;
  @Column({ type: 'varchar', length: 20 }) status!: 'PENDING' | 'DONE' | 'FAILED';
  @Column({ type: 'int', default: 0 }) attempts!: number;
  @Column({ type: 'int', default: 1 }) generation!: number;
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true }) errorCode!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}
@Entity('graph_projection_lock')
export class GraphProjectionLockEntity {
  @PrimaryColumn({ name: 'source_key', type: 'varchar', length: 80 }) sourceKey!: string;
}
@Entity('graph_rebuild')
export class GraphRebuildEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @Column({ type: 'varchar', length: 20 }) status!: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';
  @Column({ name: 'kind_index', type: 'int', default: 0 }) kindIndex!: number;
  @Column({ name: 'resume_cursor', type: 'varchar', length: 100, default: '' }) cursor!: string;
  @Column({ type: 'int', default: 0 }) processed!: number;
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true }) errorCode!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}
