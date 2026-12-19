import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
export type ApprovalStatus =
  'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'CANCELLED';
export type TaskStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED' | 'CANCELLED';
export type BusinessType = 'quote' | 'contract' | 'contract_amendment';
export interface NodeConfig {
  name: string;
  approverType: 'USER' | 'ROLE';
  approverIds: string[];
  rule: 'ANY' | 'ALL';
}
export interface ResolvedNode extends NodeConfig {
  position: number;
  users: Array<{ id: string; name: string }>;
}
abstract class RecordEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt!: Date;
}
@Entity('approval_template')
@Index('uq_approval_template_version', ['familyId', 'version'], { unique: true })
export class ApprovalTemplateEntity extends RecordEntity {
  @Column({ name: 'family_id', type: 'varchar', length: 36 }) familyId!: string;
  @Column({ type: 'int' }) version!: number;
  @Column({ type: 'varchar', length: 191 }) name!: string;
  @Column({ name: 'business_type', type: 'varchar', length: 32 }) businessType!: BusinessType;
  @Column({ type: 'text' }) description!: string;
  @Column({ type: 'varchar', length: 20 }) status!: 'DRAFT' | 'PUBLISHED' | 'DISABLED';
  @Column({ name: 'created_by', type: 'varchar', length: 36 }) createdBy!: string;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}
@Entity('approval_template_node')
@Index('uq_approval_node_position', ['templateId', 'position'], { unique: true })
export class ApprovalTemplateNodeEntity extends RecordEntity implements NodeConfig {
  @Column({ name: 'template_id', type: 'varchar', length: 36 }) templateId!: string;
  @Column({ type: 'int' }) position!: number;
  @Column({ type: 'varchar', length: 100 }) name!: string;
  @Column({ name: 'approver_type', type: 'varchar', length: 10 }) approverType!: 'USER' | 'ROLE';
  @Column({ name: 'approver_ids', type: 'json' }) approverIds!: string[];
  @Column({ type: 'varchar', length: 10 }) rule!: 'ANY' | 'ALL';
}
@Entity('approval_instance')
@Index('idx_approval_applicant', ['applicantId', 'createdAt'])
@Index('idx_approval_business', ['businessType', 'businessId'])
export class ApprovalInstanceEntity extends RecordEntity {
  @Column({ name: 'template_id', type: 'varchar', length: 36 }) templateId!: string;
  @Column({ name: 'template_version', type: 'int' }) templateVersion!: number;
  @Column({ type: 'varchar', length: 191 }) title!: string;
  @Column({ name: 'business_type', type: 'varchar', length: 32 }) businessType!: BusinessType;
  @Column({ name: 'business_id', type: 'varchar', length: 36 }) businessId!: string;
  @Column({ name: 'business_version', type: 'int' }) businessVersion!: number;
  @Column({ name: 'applicant_id', type: 'varchar', length: 36 }) applicantId!: string;
  @Column({ name: 'applicant_name', type: 'varchar', length: 100 }) applicantName!: string;
  @Column({ name: 'applicant_department', type: 'varchar', length: 191 })
  applicantDepartment!: string;
  @Column({ name: 'owner_id', type: 'varchar', length: 36 }) ownerId!: string;
  @Column({ name: 'department_id', type: 'varchar', length: 36, nullable: true }) departmentId!:
    string | null;
  @Column({ name: 'team_id', type: 'varchar', length: 36, nullable: true }) teamId!: string | null;
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'previous_instance_id', type: 'varchar', length: 36, nullable: true })
  previousInstanceId!: string | null;
  @Column({ type: 'varchar', length: 20 }) status!: ApprovalStatus;
  @Column({ name: 'current_node', type: 'int' }) currentNode!: number;
  @Column({ type: 'json' }) snapshot!: Record<string, unknown>;
  @Column({ type: 'json' }) workflow!: ResolvedNode[];
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt!: Date;
}
@Entity('approval_task')
@Index('uq_approval_task_actor', ['instanceId', 'nodePosition', 'approverId'], { unique: true })
@Index('idx_approval_task_inbox', ['approverId', 'status'])
export class ApprovalTaskEntity extends RecordEntity {
  @Column({ name: 'instance_id', type: 'varchar', length: 36 }) instanceId!: string;
  @Column({ name: 'node_position', type: 'int' }) nodePosition!: number;
  @Column({ name: 'approver_id', type: 'varchar', length: 36 }) approverId!: string;
  @Column({ name: 'approver_name', type: 'varchar', length: 100 }) approverName!: string;
  @Column({ type: 'varchar', length: 20 }) status!: TaskStatus;
  @Column({ type: 'text', nullable: true }) opinion!: string | null;
  @Column({ name: 'processed_at', type: 'datetime', precision: 6, nullable: true })
  processedAt!: Date | null;
}
@Entity('approval_action')
@Index('idx_approval_action_instance', ['instanceId', 'createdAt'])
export class ApprovalActionEntity extends RecordEntity {
  @Column({ name: 'instance_id', type: 'varchar', length: 36 }) instanceId!: string;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ name: 'actor_name', type: 'varchar', length: 100 }) actorName!: string;
  @Column({ type: 'varchar', length: 32 }) action!: string;
  @Column({ name: 'before_status', type: 'varchar', length: 20 }) beforeStatus!: ApprovalStatus;
  @Column({ name: 'after_status', type: 'varchar', length: 20 }) afterStatus!: ApprovalStatus;
  @Column({ name: 'node_position', type: 'int' }) nodePosition!: number;
  @Column({ type: 'text' }) opinion!: string;
}
export const APPROVAL_ENTITIES = [
  ApprovalTemplateEntity,
  ApprovalTemplateNodeEntity,
  ApprovalInstanceEntity,
  ApprovalTaskEntity,
  ApprovalActionEntity,
];
