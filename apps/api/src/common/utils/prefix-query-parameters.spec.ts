import { prefixQueryParameters } from './prefix-query-parameters';

describe('prefixQueryParameters', () => {
  it('rewrites every original placeholder once when generated names share prefixes', () => {
    const departmentIds = ['department-a', 'department-b'];
    const parameters = {
      customer_scopeSharedDepartments: departmentIds,
      health_customer: 'customer-123',
      status: 'ACTIVE',
    };

    const result = prefixQueryParameters(
      'record.id IN (SELECT id WHERE department_id IN (:...customer_scopeSharedDepartments) AND customer_id = :health_customer AND status = :status)',
      parameters,
      'health_',
    );

    expect(result.sql).toBe(
      'record.id IN (SELECT id WHERE department_id IN (:...health_customer_scopeSharedDepartments) AND customer_id = :health_health_customer AND status = :health_status)',
    );
    expect(result.params).toEqual({
      health_customer_scopeSharedDepartments: departmentIds,
      health_health_customer: 'customer-123',
      health_status: 'ACTIVE',
    });
    expect(result.sql).not.toContain('health_health_customer_scopeSharedDepartments');
  });

  it('preserves placeholders that are not present in the supplied parameter map', () => {
    const result = prefixQueryParameters(
      'record.id = :recordId AND record.status = :unbound_status',
      { recordId: 'record-1' },
      'outer_',
    );

    expect(result.sql).toBe('record.id = :outer_recordId AND record.status = :unbound_status');
    expect(result.params).toEqual({ outer_recordId: 'record-1' });
  });

  it('supports scalar and spread parameters without changing their values', () => {
    const ids = ['one', 'two'];
    const result = prefixQueryParameters(
      'record.id IN (:...ids) AND record.ownerId = :owner',
      { ids, owner: 'user-1' },
      'parent_',
    );

    expect(result.sql).toBe('record.id IN (:...parent_ids) AND record.ownerId = :parent_owner');
    expect(result.params).toEqual({ parent_ids: ids, parent_owner: 'user-1' });
  });
});
