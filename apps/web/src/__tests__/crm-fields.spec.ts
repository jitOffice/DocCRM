import { describe, expect, it } from 'vitest';
import { fields } from '@/views/crm/fields';

describe('CRM contact form fields', () => {
  it('offers the standard CRM decision roles as a fixed single-select', () => {
    const decisionRole = fields.contact.find((item) => item.key === 'decisionRole');

    expect(decisionRole?.type).toBe('select');
    expect(decisionRole?.options).toEqual([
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
    ]);
  });
});
