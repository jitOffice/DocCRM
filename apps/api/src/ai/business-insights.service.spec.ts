import { BusinessInsightsService } from './business-insights.service';

const customerId = '19d1b673-d877-4389-a19c-72ec86457ce3';
const departmentIds = ['department-a', 'department-b'];

function queryBuilder(alias: string, sql = ''): any {
  const builder: any = { alias };
  builder.select = jest.fn().mockReturnThis();
  builder.andWhere = jest.fn().mockReturnThis();
  builder.orderBy = jest.fn().mockReturnThis();
  builder.addOrderBy = jest.fn().mockReturnThis();
  builder.take = jest.fn().mockReturnThis();
  builder.getQuery = jest.fn().mockReturnValue(sql);
  builder.getParameters = jest.fn().mockReturnValue({});
  builder.getMany = jest.fn().mockResolvedValue([]);
  return builder;
}

describe('BusinessInsightsService customer snapshot SQL parameter mapping', () => {
  async function createSnapshotService() {
    const paymentQuery = queryBuilder('payment');
    const deliveryQuery = queryBuilder('delivery');
    const ticketQuery = queryBuilder('ticket');
    const successQuery = queryBuilder('success');

    const paymentContractQuery = queryBuilder(
      'contract',
      'SELECT contract.id FROM crm_contract contract WHERE contract.department_id IN (:...customer_scopeSharedDepartments) AND contract.customer_id = :insight_customer',
    );
    paymentContractQuery.getParameters.mockReturnValue({
      customer_scopeSharedDepartments: departmentIds,
      insight_customer: customerId,
    });

    const deliveryContractQuery = queryBuilder(
      'contract',
      'SELECT contract.id FROM crm_contract contract WHERE contract.department_id IN (:...customer_scopeSharedDepartments) AND contract.customer_id = :health_customer',
    );
    deliveryContractQuery.getParameters.mockReturnValue({
      customer_scopeSharedDepartments: departmentIds,
      health_customer: customerId,
    });

    let contractQueryIndex = 0;
    const finance = {
      query: jest.fn(async (kind: string) => {
        if (kind === 'payment') return paymentQuery;
        if (kind === 'contract') {
          return contractQueryIndex++ === 0 ? paymentContractQuery : deliveryContractQuery;
        }
        throw new Error('Unexpected finance query: ' + kind);
      }),
    };
    const crm = {
      get: jest.fn().mockResolvedValue({ id: customerId, name: '测试客户' }),
    };
    const permissions = {
      hasPermission: jest.fn(
        async (_user: string, permission: string) =>
          permission === 'ai:workspace:use' || permission === 'crm:payment:read',
      ),
    };
    const tickets = { query: jest.fn().mockResolvedValue(ticketQuery) };
    const delivery = { query: jest.fn().mockResolvedValue(deliveryQuery) };
    const success = { query: jest.fn().mockResolvedValue(successQuery) };

    const service = new BusinessInsightsService(
      crm as any,
      finance as any,
      permissions as any,
      tickets as any,
      delivery as any,
      success as any,
    );

    await service.snapshot('customer', customerId, 'user-1');

    return { paymentQuery, deliveryQuery };
  }

  it('maps customer payment contract parameters without prefix collisions', async () => {
    const { paymentQuery } = await createSnapshotService();
    const [sql, params] = paymentQuery.andWhere.mock.calls[0];

    expect(sql).toContain(':...insight_customer_scopeSharedDepartments');
    expect(sql).toContain(':insight_insight_customer');
    expect(sql).not.toContain('insight_insight_customer_scopeSharedDepartments');
    expect(params).toEqual({
      insight_customer_scopeSharedDepartments: departmentIds,
      insight_insight_customer: customerId,
    });
  });

  it('maps customer delivery contract parameters without prefix collisions', async () => {
    const { deliveryQuery } = await createSnapshotService();
    const [sql, params] = deliveryQuery.andWhere.mock.calls[0];

    expect(sql).toContain(':...health_customer_scopeSharedDepartments');
    expect(sql).toContain(':health_health_customer');
    expect(sql).not.toContain('health_health_customer_scopeSharedDepartments');
    expect(params).toEqual({
      health_customer_scopeSharedDepartments: departmentIds,
      health_health_customer: customerId,
    });
  });
});
