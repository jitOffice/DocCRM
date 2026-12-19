import { describe, it, expect } from 'vitest';
import { currencyFractionDigits, formatCurrency, formatMoney } from '@/utils/money';

describe('Decimal money display', () => {
  it('preserves cents beyond the safe integer range', () => {
    expect(formatMoney('9999999999999999.99')).toBe('9,999,999,999,999,999.99');
    expect(formatCurrency('9999999999999999.99', 'CNY')).toBe('¥9,999,999,999,999,999.99');
  });
  it('formats decimal strings and rejects unexpected input', () => {
    expect(formatMoney('0.1')).toBe('0.10');
    expect(formatMoney('1234.56')).toBe('1,234.56');
    expect(formatMoney('NaN')).toBe('—');
  });
});

describe('formatCurrency', () => {
  it('uses the symbol and ISO fraction digits of each supported currency', () => {
    expect(formatCurrency('1000', 'CNY')).toBe('¥1,000.00');
    expect(formatCurrency('12500', 'USD')).toBe('$12,500.00');
    expect(formatCurrency('8600', 'EUR')).toBe('€8,600.00');
    expect(formatCurrency('120000', 'JPY')).toBe('JP¥120,000');
    expect(formatCurrency('5200', 'GBP')).toBe('£5,200.00');
    expect(formatCurrency('36000', 'HKD')).toBe('HK$36,000.00');
    expect(formatCurrency('8500', 'AUD')).toBe('A$8,500.00');
    expect(formatCurrency('7200', 'CAD')).toBe('CA$7,200.00');
    expect(formatCurrency('9000', 'SGD')).toBe('S$9,000.00');
  });

  it('keeps negative signs before the symbol and formats zero per currency', () => {
    expect(formatCurrency('-1200.50', 'CNY')).toBe('-¥1,200.50');
    expect(formatCurrency('-500', 'USD')).toBe('-$500.00');
    expect(formatCurrency('0', 'CNY')).toBe('¥0.00');
    expect(formatCurrency('0', 'USD')).toBe('$0.00');
    expect(formatCurrency('0', 'JPY')).toBe('JP¥0');
    expect(formatCurrency('-0.00', 'CNY')).toBe('¥0.00');
  });

  it('formats large and high-precision decimal strings without floating point loss', () => {
    expect(formatCurrency('4748371.90', 'CNY')).toBe('¥4,748,371.90');
    expect(formatCurrency('123456789.1234', 'CNY')).toBe('¥123,456,789.12');
    expect(formatCurrency('0.999', 'USD')).toBe('$1.00');
    expect(formatCurrency('9.995', 'CNY')).toBe('¥10.00');
  });

  it('distinguishes empty amounts from real zero', () => {
    expect(formatCurrency(null, 'CNY')).toBe('—');
    expect(formatCurrency(undefined, 'CNY')).toBe('—');
    expect(formatCurrency('', 'CNY')).toBe('—');
    expect(formatCurrency('not-a-number', 'CNY')).toBe('—');
    expect(formatCurrency('0', 'CNY')).toBe('¥0.00');
  });

  it('defaults a missing code to CNY and keeps unknown codes explicit', () => {
    expect(formatCurrency('1000')).toBe('¥1,000.00');
    expect(formatCurrency('1000', null)).toBe('¥1,000.00');
    expect(formatCurrency('1234.56', 'XYZ')).toBe('XYZ 1,234.56');
    expect(currencyFractionDigits('JPY')).toBe(0);
    expect(currencyFractionDigits('USD')).toBe(2);
  });
});
