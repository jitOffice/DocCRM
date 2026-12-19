import type { CrmResource } from '@doccrm/shared';
export interface BusinessField {
  key: string;
  label: string;
  required?: boolean;
  type?: 'text' | 'textarea' | 'select' | 'date' | 'datetime' | 'boolean' | 'money';
  options?: string[];
  relation?: CrmResource;
}
const field = (key: string, label: string, extras: Partial<BusinessField> = {}): BusinessField => ({
  key,
  label,
  ...extras,
});
const customer = field('customerId', '关联客户', { required: true, relation: 'customer' });
const description = field('description', '说明', { type: 'textarea' });
export const titles: Record<CrmResource, string> = {
  customer: '客户',
  contact: '联系人',
  lead: '线索',
  opportunity: '商机',
  task: '任务',
  activity: '跟进记录',
};
export const descriptions: Record<CrmResource, string> = {
  customer: '沉淀客户资产，让每一次业务连接持续产生价值。',
  contact: '连接关键联系人，建立完整的客户决策关系。',
  lead: '从第一次接触开始，让每一条线索都有下一步。',
  opportunity: '聚焦关键销售阶段，持续推进每一个成交机会。',
  task: '明确负责人和截止时间，推动计划落地。',
  activity: '记录每一次沟通，让团队协作有据可循。',
};
export const statuses: Record<CrmResource, string[]> = {
  customer: ['ACTIVE', 'PROSPECT', 'INACTIVE'],
  contact: [],
  lead: ['NEW', 'ASSIGNED', 'FOLLOWING', 'QUALIFIED', 'CONVERTED', 'INVALID'],
  opportunity: ['DISCOVERY', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'],
  task: ['TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  activity: ['CALL', 'VISIT', 'MEETING', 'EMAIL', 'OTHER'],
};
export const fields: Record<CrmResource, BusinessField[]> = {
  customer: [
    field('name', '客户全称', { required: true }),
    field('shortName', '客户简称'),
    field('customerType', '客户类型', {
      type: 'select',
      options: ['ENTERPRISE', 'PARTNER', 'GOVERNMENT', 'OTHER'],
    }),
    field('industry', '所属行业'),
    field('scale', '企业规模'),
    field('region', '所在地区'),
    field('source', '客户来源'),
    field('website', '企业网站'),
    field('address', '详细地址'),
    field('status', '客户状态', { type: 'select', options: statuses.customer }),
    description,
  ],
  contact: [
    field('name', '联系人姓名', { required: true }),
    customer,
    field('position', '职务'),
    field('departmentName', '所属部门'),
    field('phone', '联系电话'),
    field('email', '电子邮箱'),
    field('wechat', '微信'),
    field('decisionRole', '决策角色', {
      type: 'select',
      options: [
        '决策者',
        '预算负责人',
        '业务发起人',
        '内部支持者',
        '影响者',
        '实际使用者',
        '技术评估者',
        '采购负责人',
        '风险审核人',
        '把关人',
        '其他',
      ],
    }),
    field('isPrimary', '设为主要联系人', { type: 'boolean' }),
  ],
  lead: [
    field('name', '线索名称', { required: true }),
    field('companyName', '企业名称', { required: true }),
    field('contactName', '联系人', { required: true }),
    field('phone', '联系电话'),
    field('email', '电子邮箱'),
    field('industry', '所属行业'),
    field('source', '线索来源'),
    field('estimatedAmount', '预计金额（元）', { type: 'money' }),
    field('status', '线索状态', {
      type: 'select',
      options: statuses.lead.filter((s) => s !== 'CONVERTED'),
    }),
    field('nextFollowUpAt', '下次跟进', { type: 'datetime' }),
    field('qualification', '资格判断', { type: 'textarea' }),
    description,
  ],
  opportunity: [
    field('name', '商机名称', { required: true }),
    customer,
    field('primaryContactId', '主要联系人', { relation: 'contact' }),
    field('amount', '商机金额（元）', { type: 'money' }),
    field('currency', '币种', { type: 'select', options: ['CNY', 'USD', 'EUR'] }),
    field('expectedCloseDate', '预计成交日期', { type: 'date' }),
    field('riskLevel', '业务风险等级', { type: 'select', options: ['LOW', 'MEDIUM', 'HIGH'] }),
    field('competitor', '主要竞品'),
    description,
  ],
  task: [
    field('name', '任务标题', { required: true }),
    field('customerId', '关联客户', { relation: 'customer' }),
    field('leadId', '关联线索', { relation: 'lead' }),
    field('opportunityId', '关联商机', { relation: 'opportunity' }),
    field('dueAt', '截止时间', { required: true, type: 'datetime' }),
    field('priority', '优先级', { type: 'select', options: ['LOW', 'MEDIUM', 'HIGH'] }),
    field('status', '任务状态', { type: 'select', options: statuses.task }),
    description,
  ],
  activity: [
    field('name', '跟进主题', { required: true }),
    field('type', '沟通方式', { type: 'select', options: statuses.activity }),
    field('customerId', '关联客户', { relation: 'customer' }),
    field('leadId', '关联线索', { relation: 'lead' }),
    field('opportunityId', '关联商机', { relation: 'opportunity' }),
    field('contactId', '关联联系人', { relation: 'contact' }),
    field('occurredAt', '沟通时间', { required: true, type: 'datetime' }),
    field('content', '沟通内容', { required: true, type: 'textarea' }),
  ],
};
