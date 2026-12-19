import { calculateQuote, money, scaled } from './decimal';
describe('Financial Decimal arithmetic', () => {
  it('keeps exact cents and quantity/discount/tax rounding', () => {
    const q = calculateQuote([
      { name: '服务', quantity: '3', unitPrice: '0.10', discountRate: '10', taxRate: '13' },
    ]);
    expect(q.netAmount).toBe('0.27');
    expect(q.taxAmount).toBe('0.04');
    expect(q.totalAmount).toBe('0.31');
    expect(
      calculateQuote([{ name: '边界', quantity: '0.005', unitPrice: '1.00' }]).totalAmount,
    ).toBe('0.01');
  });
  it('does not lose cents beyond safe integer range', () => {
    expect(money(scaled('9999999999999999.99', 2))).toBe('9999999999999999.99');
  });
  it('rejects negative values, excessive scales/rates, zero quantities and overflow', () => {
    for (const line of [
      { quantity: '-1', unitPrice: '1' },
      { quantity: '1', unitPrice: '0.001' },
      { quantity: '0', unitPrice: '1' },
      { quantity: '1', unitPrice: '1', taxRate: '101' },
      { quantity: '2', unitPrice: '9999999999999999.99' },
    ])
      expect(() => calculateQuote([{ name: '无效', ...line }])).toThrow();
  });
});
