import { CRM_ENTITIES } from '../crm/entities';
import { ServiceTicketEntity } from '../operations/ticket.entity';
import { SuccessPlanEntity } from '../operations/success-plan.entity';
import { DeliveryProjectEntity, DeliveryMilestoneEntity } from '../operations/delivery.entity';
import { UserEntity } from '../database/entities/user.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { LocalDocumentEntity } from '../documents/local-document.entity';
import { BusinessDocumentBindingEntity } from '../documents/business-document-binding.entity';
import { QuoteEntity } from '../finance/entities/quote.entity';
import { ContractEntity } from '../finance/entities/contract.entity';
import { PaymentPlanEntity } from '../finance/entities/payment_plan.entity';
import { PaymentReceiptEntity } from '../finance/entities/payment_receipt.entity';
export const GRAPH_SOURCES = {
  success: SuccessPlanEntity,
  ticket: ServiceTicketEntity,
  delivery: DeliveryProjectEntity,
  milestone: DeliveryMilestoneEntity,
  ...CRM_ENTITIES,
  quote: QuoteEntity,
  contract: ContractEntity,
  payment: PaymentPlanEntity,
  receipt: PaymentReceiptEntity,
  document: LocalDocumentEntity,
  binding: BusinessDocumentBindingEntity,
  user: UserEntity,
  department: DepartmentEntity,
};
export type GraphKind = keyof typeof GRAPH_SOURCES;
export const GRAPH_LABELS: Record<GraphKind, string> = {
  success: '客户成功计划',
  ticket: '服务工单',
  delivery: '交付项目',
  milestone: '交付任务',
  customer: '客户',
  contact: '联系人',
  lead: '线索',
  opportunity: '商机',
  task: '任务',
  activity: '活动',
  quote: '报价',
  contract: '合同',
  payment: '应收计划',
  receipt: '回款',
  document: '本地文档',
  binding: '协同文档',
  user: '用户',
  department: '部门',
};
export const GRAPH_RELATIONS: Record<string, string> = {
  FOR_TASK: '跟进任务',
  OUTCOME_CONTRACT: '达成合同',
  FOR_DELIVERY: '交付项目',
  OWNED_BY: '负责人',
  IN_DEPARTMENT: '归属部门',
  CONTACT_OF: '任职于',
  FOR_CUSTOMER: '关联客户',
  FOR_OPPORTUNITY: '关联商机',
  FROM_LEAD: '来源线索',
  PRIMARY_CONTACT: '主要联系人',
  RELATED_CONTACT: '关联联系人',
  CONVERTED_CUSTOMER: '转化客户',
  CONVERTED_CONTACT: '转化联系人',
  CONVERTED_OPPORTUNITY: '转化商机',
  FROM_QUOTE: '来源报价',
  FOR_CONTRACT: '关联合同',
  FOR_PLAN: '核销计划',
  DOCUMENT_OF: '业务资料',
  PARENT_DEPARTMENT: '上级部门',
};
export interface GraphLink {
  source: string;
  target: string;
  type: string;
}
export function graphKey(kind: GraphKind, id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('INVALID_GRAPH_ID');
  return kind + ':' + id;
}
export function graphLinks(kind: GraphKind, row: Record<string, unknown>): GraphLink[] {
  const links: GraphLink[] = [];
  const source = graphKey(kind, String(row.id));
  function link(field: string, targetKind: GraphKind, type: string) {
    const id = row[field];
    if (typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id))
      links.push({ source, target: graphKey(targetKind, id), type });
  }
  link('ownerId', 'user', 'OWNED_BY');
  link('departmentId', 'department', 'IN_DEPARTMENT');
  if (kind === 'user') link('primaryDepartmentId', 'department', 'IN_DEPARTMENT');
  if (kind === 'department') link('parentId', 'department', 'PARENT_DEPARTMENT');
  link('customerId', 'customer', kind === 'contact' ? 'CONTACT_OF' : 'FOR_CUSTOMER');
  link('opportunityId', 'opportunity', 'FOR_OPPORTUNITY');
  link('sourceLeadId', 'lead', 'FROM_LEAD');
  link('leadId', 'lead', 'FROM_LEAD');
  link('primaryContactId', 'contact', 'PRIMARY_CONTACT');
  link('convertedCustomerId', 'customer', 'CONVERTED_CUSTOMER');
  link('convertedContactId', 'contact', 'CONVERTED_CONTACT');
  link('convertedOpportunityId', 'opportunity', 'CONVERTED_OPPORTUNITY');
  link('quoteId', 'quote', 'FROM_QUOTE');
  link('contractId', 'contract', 'FOR_CONTRACT');
  link('outcomeContractId', 'contract', 'OUTCOME_CONTRACT');
  link('taskId', 'task', 'FOR_TASK');
  link('contactId', 'contact', 'RELATED_CONTACT');
  link('projectId', 'delivery', 'FOR_DELIVERY');
  link('planId', 'payment', 'FOR_PLAN');
  if (
    (kind === 'document' || kind === 'binding') &&
    typeof row.businessType === 'string' &&
    row.businessType in GRAPH_SOURCES
  )
    link('businessId', row.businessType as GraphKind, 'DOCUMENT_OF');
  return links;
}
export const GRAPH_PERMISSION_NAMES = {
  'graph:read': '查询业务关系图谱',
  'graph:manage': '管理图谱同步与重建',
};
