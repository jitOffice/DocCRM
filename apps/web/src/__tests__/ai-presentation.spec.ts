import { describe, expect, it } from 'vitest';
import {
  humanizeAiSectionTitle,
  humanizeAiText,
  presentAiBusinessMetrics,
} from '@/utils/ai-presentation';

describe('AI answer presentation', () => {
  it('translates CRM enum values and formats timestamps for business users', () => {
    const result = humanizeAiText(
      '客户状态 ACTIVE，客户类型 GOVERNMENT；最近通过 CALL 沟通。任务 TODO，优先级 HIGH，金额 CNY 128000.00，截止 2026-11-20T09:00:00.000Z。',
    );

    expect(result).toContain('正常跟进');
    expect(result).toContain('政府类客户');
    expect(result).toContain('电话沟通');
    expect(result).toContain('待处理');
    expect(result).toContain('高优先级');
    expect(result).toContain('人民币');
    expect(result).toContain('2026-11-20 17:00');
    expect(result).not.toContain('ACTIVE');
    expect(result).not.toContain('GOVERNMENT');
    expect(result).not.toContain('2026-11-20T');
  });

  it('renames legacy answer headings without changing evidence references', () => {
    expect(humanizeAiSectionTitle('事实')).toBe('已核实的信息');
    expect(humanizeAiSectionTitle('推断')).toBe('分析判断');
    expect(humanizeAiSectionTitle('建议')).toBe('下一步建议');
    expect(humanizeAiText('已核实客户状态 [E1]。')).toContain('[E1]');
  });

  it('hides technical metrics and presents business record details in readable Chinese', () => {
    const result = presentAiBusinessMetrics([
      { label: '数据读取时间', value: '2026-11-19T04:00:00.000Z' },
      { label: '联系人指标', value: '未获读取授权' },
      {
        label: '客户联系人 123e4567-e89b-12d3-a456-426614174000',
        value: JSON.stringify({
          name: '张三',
          position: '采购经理',
          decisionRole: 'DECISION_MAKER',
          isPrimary: true,
          phone: '13800000000',
          contactId: 'internal-id',
        }),
      },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].label).toBe('联系人信息');
    expect(result[0].value).toContain('联系人姓名');
    expect(result[0].value).toContain('采购经理');
    expect(result[0].value).toContain('主要联系人：是');
    expect(result[0].value).not.toContain('contactId');
    expect(result[0].value).not.toContain('internal-id');
  });
});
