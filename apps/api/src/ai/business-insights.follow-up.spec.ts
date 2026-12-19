import { BusinessInsightsService } from './business-insights.service';

const customerId = '19d1b673-d877-4389-a19c-72ec86457ce3';

function queryBuilder(alias: string, rows: Record<string, unknown>[] = []): any {
  const builder: any = { alias };
  builder.select = jest.fn().mockReturnThis();
  builder.andWhere = jest.fn().mockReturnThis();
  builder.orderBy = jest.fn().mockReturnThis();
  builder.addOrderBy = jest.fn().mockReturnThis();
  builder.take = jest.fn().mockReturnThis();
  builder.getQuery = jest.fn().mockReturnValue('SELECT contract.id FROM contract contract');
  builder.getParameters = jest.fn().mockReturnValue({});
  builder.getMany = jest.fn().mockResolvedValue(rows);
  builder.getCount = jest.fn().mockResolvedValue(rows.length);
  return builder;
}

describe('BusinessInsightsService customer follow-up evidence', () => {
  it('includes authorized contact, activity and task details in the customer snapshot', async () => {
    const rowsByKind: Record<string, Record<string, unknown>[]> = {
      contact: [
        {
          id: 'contact-1',
          name: '李经理',
          position: '采购负责人',
          departmentName: '采购部',
          decisionRole: 'DECIDER',
          isPrimary: true,
          phone: '13800000000',
          email: 'li@example.test',
        },
      ],
      task: [
        {
          id: 'task-1',
          name: '发送更新版方案',
          description: '根据客户反馈调整报价方案',
          status: 'TODO',
          priority: 'HIGH',
          dueAt: new Date('2026-11-21T10:00:00.000Z'),
          completedAt: null,
        },
      ],
      activity: [
        {
          id: 'activity-1',
          name: '客户电话沟通',
          type: 'CALL',
          content: '客户希望本周收到更新版方案',
          occurredAt: new Date('2026-11-18T08:30:00.000Z'),
          contactId: 'contact-1',
        },
      ],
    };

    const crm = {
      get: jest.fn().mockResolvedValue({ id: customerId, name: '示例客户' }),
      query: jest.fn(async (kind: string) => queryBuilder(kind, rowsByKind[kind] || [])),
    };
    const finance = {
      query: jest.fn(async (kind: string) => queryBuilder(kind)),
      get: jest.fn(),
    };
    const permissions = { hasPermission: jest.fn().mockResolvedValue(true) };
    const tickets = { query: jest.fn(async () => queryBuilder('ticket')) };
    const delivery = { query: jest.fn(async () => queryBuilder('delivery')) };
    const success = { query: jest.fn(async () => queryBuilder('success')) };

    const service = new BusinessInsightsService(
      crm as any,
      finance as any,
      permissions as any,
      tickets as any,
      delivery as any,
      success as any,
    );

    const snapshot = await service.snapshot('customer', customerId, 'user-1');
    const metric = (label: string) => snapshot.metrics.find((item) => item.label === label)?.value;

    expect(JSON.parse(metric('客户联系人 1') || '{}')).toMatchObject({
      name: '李经理',
      position: '采购负责人',
      isPrimary: true,
    });
    expect(JSON.parse(metric('客户跟进活动 1') || '{}')).toMatchObject({
      name: '客户电话沟通',
      type: 'CALL',
      content: '客户希望本周收到更新版方案',
      contactName: '李经理',
    });
    expect(JSON.parse(metric('客户待办任务 1') || '{}')).toMatchObject({
      name: '发送更新版方案',
      status: 'TODO',
      priority: 'HIGH',
    });
    const evidenceText = snapshot.metrics.map((item) => item.label + ':' + item.value).join(' ');
    expect(evidenceText).not.toContain('contact-1');
    expect(evidenceText).not.toContain('activity-1');
    expect(evidenceText).not.toContain('task-1');
  });
});
