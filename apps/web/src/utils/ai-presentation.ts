import {
  humanizeDisplayText,
  presentBusinessMetrics,
  type PresentedBusinessMetric,
} from './display';

const AI_FIELD_LABELS: Record<string, string> = {
  customerId: '客户编号',
  businessId: '业务编号',
  contactId: '联系人编号',
  contractId: '合同编号',
  ownerId: '负责人编号',
  recordId: '记录编号',
  status: '状态',
  stage: '业务阶段',
  riskLevel: '风险等级',
  priority: '优先级',
  dueAt: '截止时间',
  occurredAt: '发生时间',
  updatedAt: '最近更新',
  createdAt: '创建时间',
  customerType: '客户类型',
  decisionRole: '联系人角色',
  isPrimary: '主要联系人',
  phone: '联系电话',
  email: '电子邮箱',
};

export type AiBusinessMetricPresentation = PresentedBusinessMetric;

/** Translate model output into business language while preserving evidence references. */
export function humanizeAiText(input: string): string {
  return humanizeDisplayText(input).replace(
    new RegExp(
      '\\b(' +
        Object.keys(AI_FIELD_LABELS)
          .sort((left, right) => right.length - left.length)
          .join('|') +
        ')\\b',
      'g',
    ),
    (field) => AI_FIELD_LABELS[field] || field,
  );
}

/** Use concise, user-facing section names for both new and historical AI answers. */
export function humanizeAiSectionTitle(title: string): string {
  const normalized = title.trim().replace(/[：:]$/, '');
  const labels: Record<string, string> = {
    事实: '已核实的信息',
    已核实事实: '已核实的信息',
    已核实的信息: '已核实的信息',
    推断: '分析判断',
    分析判断: '分析判断',
    建议: '下一步建议',
    下一步建议: '下一步建议',
    客户情况: '客户当前情况',
    客户当前情况: '客户当前情况',
    最近跟进: '最近跟进',
    待办: '待办事项',
    待办事项: '待办事项',
    资料不足: '需要补充的信息',
  };
  return labels[normalized] || humanizeAiText(normalized);
}

export const presentAiBusinessMetrics = presentBusinessMetrics;
