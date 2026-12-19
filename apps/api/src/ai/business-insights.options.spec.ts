import { BusinessInsightsService } from './business-insights.service';

interface OptionRow {
  id: string;
  name: string;
}

function queryBuilder(alias: string, rows: OptionRow[] = [], total = rows.length): any {
  const builder: any = { alias };
  builder.select = jest.fn().mockReturnThis();
  builder.andWhere = jest.fn().mockReturnThis();
  builder.orderBy = jest.fn().mockReturnThis();
  builder.addOrderBy = jest.fn().mockReturnThis();
  builder.take = jest.fn().mockReturnThis();
  builder.getManyAndCount = jest.fn().mockResolvedValue([rows, total]);
  builder.getMany = jest.fn().mockResolvedValue(rows);
  builder.getCount = jest.fn().mockResolvedValue(total);
  builder.getQuery = jest.fn().mockReturnValue('');
  builder.getParameters = jest.fn().mockReturnValue({});
  return builder;
}

function createService(crmBuilder: any, financeBuilder: any) {
  const crm = { query: jest.fn().mockResolvedValue(crmBuilder), get: jest.fn() };
  const finance = { query: jest.fn().mockResolvedValue(financeBuilder), get: jest.fn() };
  const permissions = { hasPermission: jest.fn().mockResolvedValue(true) };
  const tickets = { query: jest.fn() };
  const delivery = { query: jest.fn() };
  const success = { query: jest.fn() };
  const service = new BusinessInsightsService(
    crm as any,
    finance as any,
    permissions as any,
    tickets as any,
    delivery as any,
    success as any,
  );
  return { service, crm, finance };
}

describe('BusinessInsightsService.options', () => {
  it('searches customer name, short name and customer code with escaped literal wildcards', async () => {
    const builder = queryBuilder('record');
    const { service, crm } = createService(builder, queryBuilder('record'));

    await service.options('customer', ' 华 东 % _ ', 'user-1');

    expect(crm.query).toHaveBeenCalledWith('customer', 'user-1');
    const [sql, params] = builder.andWhere.mock.calls[0];
    expect(sql).toContain('record.name LIKE :insight_search ESCAPE');
    expect(sql).toContain('record.shortName LIKE :insight_search ESCAPE');
    expect(sql).toContain('record.customerCode LIKE :insight_search ESCAPE');
    expect(sql).toContain(' OR ');
    expect(params).toEqual({ insight_search: '%华 东 !% !_%' });
    expect(builder.take).toHaveBeenCalledWith(20);
    expect(builder.orderBy).toHaveBeenCalledWith('record.updatedAt', 'DESC');
    expect(builder.addOrderBy).toHaveBeenCalledWith('record.id', 'ASC');
    expect(builder.andWhere.mock.invocationCallOrder[0]).toBeLessThan(
      builder.take.mock.invocationCallOrder[0],
    );
  });

  it('searches lead name, company name and contact name', async () => {
    const builder = queryBuilder('record');
    const { service, crm } = createService(builder, queryBuilder('record'));

    await service.options('lead', '云启', 'user-1');

    expect(crm.query).toHaveBeenCalledWith('lead', 'user-1');
    const [sql, params] = builder.andWhere.mock.calls[0];
    expect(sql).toContain('record.name LIKE :insight_search ESCAPE');
    expect(sql).toContain('record.companyName LIKE :insight_search ESCAPE');
    expect(sql).toContain('record.contactName LIKE :insight_search ESCAPE');
    expect(params).toEqual({ insight_search: '%云启%' });
  });

  it('searches real code fields for opportunities, quotes and contracts', async () => {
    const opportunityBuilder = queryBuilder('record');
    const opportunity = createService(opportunityBuilder, queryBuilder('record'));
    await opportunity.service.options('opportunity', '商机', 'user-1');
    const opportunitySql = opportunityBuilder.andWhere.mock.calls[0][0] as string;
    expect(opportunitySql).toContain('record.name');
    expect(opportunitySql).toContain('record.opportunityCode');

    const quoteBuilder = queryBuilder('record');
    const quote = createService(queryBuilder('record'), quoteBuilder);
    await quote.service.options('quote', '报价', 'user-1');
    expect(quote.finance.query).toHaveBeenCalledWith('quote', 'user-1');
    const quoteSql = quoteBuilder.andWhere.mock.calls[0][0] as string;
    expect(quoteSql).toContain('record.name');
    expect(quoteSql).toContain('record.quoteCode');

    const contractBuilder = queryBuilder('record');
    const contract = createService(queryBuilder('record'), contractBuilder);
    await contract.service.options('contract', '合同', 'user-1');
    expect(contract.finance.query).toHaveBeenCalledWith('contract', 'user-1');
    const contractSql = contractBuilder.andWhere.mock.calls[0][0] as string;
    expect(contractSql).toContain('record.name');
    expect(contractSql).toContain('record.contractCode');

    const paymentBuilder = queryBuilder('record');
    const payment = createService(queryBuilder('record'), paymentBuilder);
    await payment.service.options('payment', '回款', 'user-1');
    expect(payment.finance.query).toHaveBeenCalledWith('payment', 'user-1');
    const paymentSql = paymentBuilder.andWhere.mock.calls[0][0] as string;
    expect(paymentSql).toContain('record.name');
    expect(paymentSql).not.toContain('record.quoteCode');
    expect(paymentSql).not.toContain('record.contractCode');
  });

  it('returns recent authorized records without a filter for an empty keyword', async () => {
    const rows = [
      { id: 'row-1', name: '最近客户' },
      { id: 'row-2', name: '较早客户' },
    ];
    const builder = queryBuilder('record', rows, 2);
    const { service } = createService(builder, queryBuilder('record'));

    const result = await service.options('customer', '   ', 'user-1');

    expect(builder.andWhere).not.toHaveBeenCalled();
    expect(builder.orderBy).toHaveBeenCalledWith('record.updatedAt', 'DESC');
    expect(builder.take).toHaveBeenCalledWith(20);
    expect(result).toEqual({
      items: rows,
      total: 2,
      hasMore: false,
    });
  });

  it('reports more matching records than the returned page', async () => {
    const rows = [{ id: 'row-1', name: '客户 1' }];
    const builder = queryBuilder('record', rows, 42);
    const { service } = createService(builder, queryBuilder('record'));

    const result = await service.options('customer', '客户', 'user-1');

    expect(result.total).toBe(42);
    expect(result.hasMore).toBe(true);
    expect(result.items).toEqual(rows);
  });

  it('skips fields that the entity metadata does not expose', async () => {
    const builder = queryBuilder('record');
    builder.expressionMap = {
      mainAlias: {
        metadata: {
          findColumnWithPropertyName: jest.fn((field: string) => field !== 'shortName'),
        },
      },
    };
    const { service } = createService(builder, queryBuilder('record'));

    await service.options('customer', '客户', 'user-1');

    const sql = builder.andWhere.mock.calls[0][0] as string;
    expect(sql).not.toContain('record.shortName');
    expect(sql).toContain('record.customerCode');
  });
});
