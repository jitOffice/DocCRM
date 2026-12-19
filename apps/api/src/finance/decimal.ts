import { BadRequestException } from '@nestjs/common';
const MAX_CENTS = 999999999999999999n;
export function scaled(value: string, scale: number): bigint {
  const pattern = new RegExp('^(?:0|[1-9]\\d{0,15})(?:\\.\\d{1,' + scale + '})?$');
  if (typeof value !== 'string' || !pattern.test(value))
    throw new BadRequestException('金额或数量格式无效');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0'));
}
export function money(value: bigint): string {
  if (value < 0n || value > MAX_CENTS) throw new BadRequestException('金额超过允许范围');
  return (value / 100n).toString() + '.' + (value % 100n).toString().padStart(2, '0');
}
export interface QuoteLineInput {
  name: string;
  quantity: string;
  unitPrice: string;
  discountRate?: string;
  taxRate?: string;
}
export function calculateQuote(input: QuoteLineInput[]) {
  let net = 0n,
    tax = 0n;
  const items = input.map((line) => {
    const quantity = scaled(line.quantity, 3),
      price = scaled(line.unitPrice, 2),
      discount = scaled(line.discountRate || '0', 2),
      rate = scaled(line.taxRate || '0', 2);
    if (quantity <= 0n || discount > 10000n || rate > 10000n)
      throw new BadRequestException('数量必须大于零，折扣与税率须在 0–100% 之间');
    const denominator = 10000000n;
    const lineNet = (quantity * price * (10000n - discount) + denominator / 2n) / denominator;
    const lineTax = (lineNet * rate + 5000n) / 10000n;
    net += lineNet;
    tax += lineTax;
    return {
      ...line,
      discountRate: money(discount),
      taxRate: money(rate),
      unitPrice: money(price),
      netAmount: money(lineNet),
      taxAmount: money(lineTax),
      totalAmount: money(lineNet + lineTax),
    };
  });
  return { items, netAmount: money(net), taxAmount: money(tax), totalAmount: money(net + tax) };
}
