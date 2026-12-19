import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { ApprovalStatus, TaskStatus } from './approval.entities';
export function assertPending(status: ApprovalStatus) {
  if (status !== 'PENDING') throw new ConflictException('审批已结束或已撤回，不能重复操作');
}
export function nodeCompleted(rule: 'ANY' | 'ALL', statuses: TaskStatus[]): boolean {
  return rule === 'ANY'
    ? statuses.includes('APPROVED')
    : statuses.length > 0 && statuses.every((s) => s === 'APPROVED');
}
/** Future document adapter must supply a persisted business binding and verified revision snapshot. */
export interface ProposalReviewAdapter {
  authorizedRevision(
    opportunityId: string,
    documentId: string,
    revisionId: string,
    actorId: string,
  ): Promise<Record<string, unknown>>;
}
export function requireSupportedBusiness(
  type: string,
): asserts type is 'quote' | 'contract' | 'contract_amendment' {
  if (!['quote', 'contract', 'contract_amendment'].includes(type))
    throw new ServiceUnavailableException('该业务尚未完成真实审批接入');
}
