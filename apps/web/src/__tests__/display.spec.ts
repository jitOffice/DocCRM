import { describe, expect, it } from 'vitest';
import {
  displayCurrency,
  displayEnum,
  displayLeadSource,
  displayResourceType,
  formatDisplayDateTime,
  presentAuditMetadata,
  presentBusinessMetrics,
} from '@/utils/display';

describe('user-facing business display', () => {
  it('translates common backend enum values and hides unknown enum tokens', () => {
    expect(displayEnum('ACTIVE')).toBe('正常跟进');
    expect(displayEnum('GOVERNMENT')).toBe('政府类客户');
    expect(displayEnum('IN_PROGRESS')).toBe('进行中');
    expect(displayEnum('UNRECOGNIZED_BACKEND_STATE')).toBe('待确认');
    expect(displayEnum('正在沟通')).toBe('正在沟通');
  });

  it('formats currency and timestamps in a consistent business timezone', () => {
    expect(displayCurrency('CNY')).toBe('人民币');
    expect(displayCurrency('USD')).toBe('美元');
    expect(formatDisplayDateTime('2026-11-19T05:07:58.166Z')).toBe('2026-11-19 13:07');
    expect(formatDisplayDateTime('2026-11-19')).toBe('2026-11-19');
  });

  it('translates lead sources and resource types without exposing unknown enum codes', () => {
    expect(displayLeadSource('EXHIBITION')).toBe('展会活动');
    expect(displayLeadSource('DEMO_SEED_V1')).toBe('演示数据');
    expect(displayLeadSource('UNKNOWN_SOURCE_CODE')).toBe('其他来源');
    expect(displayResourceType('customer')).toBe('客户');
    expect(displayResourceType('unknown_backend_resource')).toBe('业务记录');
  });

  it('presents business intelligence metrics without raw UUID, JSON or technical counters', () => {
    const rows = presentBusinessMetrics(
      [
        { label: '业务名称', value: '杭州云杉智造科技有限公司', type: 'FACT' },
        { label: '当前业务状态', value: 'ACTIVE', type: 'FACT' },
        { label: '客户类型', value: 'GOVERNMENT', type: 'FACT' },
        { label: '数据读取时间', value: '2026-11-19T05:07:58.166Z', type: 'FACT' },
        { label: '可见近 200 条联系人中的记录数', value: '2', type: 'CALCULATION' },
        {
          label: '客户联系人 2ae3f102-043e-4a22-b1d1-a662e514c58c',
          value: JSON.stringify({
            name: '陈可欣',
            position: '采购经理',
            department: '采购部',
            decisionRole: 'INFLUENCER',
            isPrimary: false,
            phone: '19600000002',
            email: 'chen.kexin@example.com',
            contactId: '2ae3f102-043e-4a22-b1d1-a662e514c58c',
          }),
          type: 'FACT',
        },
      ],
      'customer',
    );

    expect(rows).toHaveLength(4);
    expect(rows[1].value).toBe('合作中');
    expect(rows[2].value).toBe('政府类客户');
    expect(rows[3].label).toBe('联系人信息');
    expect(rows[3].value).toContain('联系人姓名：陈可欣');
    expect(rows[3].value).toContain('联系人角色：影响者');
    expect(rows[3].value).not.toContain('2ae3f102');
    expect(rows[3].value).not.toContain('contactId');
    expect(rows[3].value).not.toContain('{');
    expect(rows[0].typeLabel).toBe('业务记录');
  });

  it('formats AI business amounts with the record currency instead of its name', () => {
    const rows = presentBusinessMetrics([
      { label: '业务金额', value: '128000.00' },
      { label: '币种', value: 'USD' },
      { label: '进行中商机金额（CNY，当前样本）', value: '4748371.90', type: 'CALCULATION' },
    ]);
    expect(rows.find((row) => row.label === '业务金额')?.value).toBe('$128,000.00');
    expect(rows.find((row) => row.label === '进行中的商机金额（人民币）')?.value).toBe(
      '¥4,748,371.90',
    );
  });

  it('turns audit metadata into readable labels and omits internal identifiers', () => {
    const rows = presentAuditMetadata({
      status: 'ACTIVE',
      customerId: '2ae3f102-043e-4a22-b1d1-a662e514c58c',
      traceId: 'trace-secret',
      previousOwner: {
        ownerId: '2ae3f102-043e-4a22-b1d1-a662e514c58c',
        name: '张三',
        departmentName: '销售部',
      },
      currency: 'CNY',
    });
    const rendered = rows.map((row) => row.label + '：' + row.value).join('；');
    expect(rendered).toContain('当前状态：正常跟进');
    expect(rendered).toContain('人民币');
    expect(rendered).toContain('张三');
    expect(rendered).not.toContain('customerId');
    expect(rendered).not.toContain('traceId');
    expect(rendered).not.toContain('2ae3f102');
  });
});
