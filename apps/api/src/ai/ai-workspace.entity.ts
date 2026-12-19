import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { LocalDocumentBusinessType as DocumentBusinessType } from '../documents/local-document.types';
export interface AiEvidence {
  sourceType?: 'document' | 'business';
  snapshot?: import('./business-insights.service').BusinessSnapshot;
  ref: string;
  documentId: string;
  chunkId: string;
  ordinal: number;
  name: string;
  locator: string;
  version: number;
  businessType: DocumentBusinessType;
  businessId: string;
}
export interface AiStep {
  tool: string;
  label: string;
  status: 'RUNNING' | 'SUCCESS' | 'FAILED';
  durationMs?: number;
  count?: number;
}

@Entity('ai_conversation')
export class AiConversationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'owner_id', type: 'varchar', length: 36 }) ownerId!: string;
  @Column({ type: 'varchar', length: 100 }) title!: string;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
@Entity('ai_run')
export class AiRunEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'conversation_id', type: 'varchar', length: 36 }) conversationId!: string;
  @Column({ name: 'owner_id', type: 'varchar', length: 36 }) ownerId!: string;
  @Column({ type: 'text' }) question!: string;
  @Column({ type: 'json' }) filters!: Record<string, string>;
  @Column({ type: 'varchar', length: 20 }) status!:
    'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  @Column({ name: 'provider_id', type: 'varchar', length: 36, nullable: true }) providerId!:
    string | null;
  @Column({ type: 'varchar', length: 191, nullable: true }) model!: string | null;
  @Column({ type: 'longtext' }) answer!: string;
  @Column({ type: 'json' }) evidence!: AiEvidence[];
  @Column({ type: 'json' }) steps!: AiStep[];
  @Column({ type: 'boolean', default: false }) verified!: boolean;
  @Column({ name: 'cancel_requested', type: 'boolean', default: false }) cancelRequested!: boolean;
  @Column({ name: 'retrieval_ms', type: 'int', nullable: true }) retrievalMs!: number | null;
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true }) errorCode!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}
@Entity('ai_action_draft')
export class AiActionDraftEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'run_id', type: 'varchar', length: 36 }) runId!: string;
  @Column({ name: 'owner_id', type: 'varchar', length: 36 }) ownerId!: string;
  @Column({ type: 'json' }) payload!: {
    name: string;
    dueAt: string;
    priority: string;
    customerId?: string;
    description?: string;
  };
  @Column({ type: 'varchar', length: 20 }) status!: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  @Column({ name: 'result_id', type: 'varchar', length: 36, nullable: true }) resultId!:
    string | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}
export interface AiTaskSuggestionPayload {
  name: string;
  customerId: string | null;
  reason: string;
  goal: string;
  executionSteps: string[];
  completionCriteria: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  priorityReason: string | null;
  evidenceRefs: string[];
}
@Entity('ai_task_suggestion')
@Index('idx_ai_task_suggestion_run', ['runId'])
@Index('idx_ai_task_suggestion_owner', ['ownerId'])
export class AiTaskSuggestionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'run_id', type: 'varchar', length: 36 }) runId!: string;
  @Column({ name: 'owner_id', type: 'varchar', length: 36 }) ownerId!: string;
  @Column({ name: 'conversation_id', type: 'varchar', length: 36 }) conversationId!: string;
  @Column({ type: 'json' }) payload!: AiTaskSuggestionPayload;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
@Entity('ai_task_creation')
@Index('uq_ai_task_creation_request', ['ownerId', 'requestKey'], { unique: true })
@Index('idx_ai_task_creation_run', ['runId'])
export class AiTaskCreationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'run_id', type: 'varchar', length: 36 }) runId!: string;
  @Column({ name: 'owner_id', type: 'varchar', length: 36 }) ownerId!: string;
  @Column({ name: 'request_key', type: 'varchar', length: 64 }) requestKey!: string;
  @Column({ name: 'task_id', type: 'varchar', length: 36 }) taskId!: string;
  @Column({ name: 'conversation_id', type: 'varchar', length: 36, nullable: true })
  conversationId!: string | null;
  @Column({ name: 'suggestion_id', type: 'varchar', length: 36, nullable: true })
  suggestionId!: string | null;
  @Column({ name: 'suggestion_summary', type: 'text', nullable: true })
  suggestionSummary!: string | null;
  @Column({ type: 'json', nullable: true }) suggestion!: AiTaskSuggestionPayload | null;
  @Column({ name: 'evidence_refs', type: 'json', nullable: true }) evidenceRefs!: string[] | null;
  @Column({ name: 'final_content', type: 'json', nullable: true })
  finalContent!: Record<string, string> | null;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
