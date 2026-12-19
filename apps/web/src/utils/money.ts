/**
 * Currency display helpers.
 *
 * Financial values arrive from the API as Decimal strings such as
 * "4748371.9000". Formatting therefore works on the decimal string and never
 * converts it to an IEEE-754 number, so large amounts and cents stay exact.
 */

export interface CurrencyMeta {
  symbol: string;
  fractionDigits: number;
}

/**
 * Display metadata for the currencies supported by DocCRM and for legacy
 * codes that already have display labels in the web client. This map is for
 * presentation only; it does not add a currency to the selection or
 * validation rules.
 */
export const CURRENCY_META: Record<string, CurrencyMeta> = {
  CNY: { symbol: '¥', fractionDigits: 2 },
  USD: { symbol: '$', fractionDigits: 2 },
  EUR: { symbol: '€', fractionDigits: 2 },
  JPY: { symbol: 'JP¥', fractionDigits: 0 },
  GBP: { symbol: '£', fractionDigits: 2 },
  HKD: { symbol: 'HK$', fractionDigits: 2 },
  AUD: { symbol: 'A$', fractionDigits: 2 },
  CAD: { symbol: 'CA$', fractionDigits: 2 },
  SGD: { symbol: 'S$', fractionDigits: 2 },
};

/** Database columns default to CNY, so a missing business currency means CNY. */
export const DEFAULT_CURRENCY = 'CNY';

export interface FormatCurrencyOptions {
  /** Text used for null, undefined, empty and invalid amounts. */
  empty?: string;
}

function normalizeCurrencyCode(value?: string | null): string {
  const code = value?.trim().toUpperCase();
  return code && /^[A-Z]{3}$/.test(code) ? code : DEFAULT_CURRENCY;
}

export function currencySymbol(value?: string | null): string {
  const code = normalizeCurrencyCode(value);
  return CURRENCY_META[code]?.symbol ?? code + ' ';
}

export function currencyFractionDigits(value?: string | null): number {
  const code = normalizeCurrencyCode(value);
  return CURRENCY_META[code]?.fractionDigits ?? 2;
}

interface ParsedDecimal {
  negative: boolean;
  whole: string;
  fraction: string;
}

function numberToDecimalString(value: number): string {
  if (!Number.isFinite(value)) return '';
  const raw = String(value);
  if (!/e/i.test(raw)) return raw;
  return value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
}

function parseDecimal(value: string | number | null | undefined): ParsedDecimal | null {
  if (value === null || value === undefined) return null;
  const raw =
    typeof value === 'number' ? numberToDecimalString(value) : String(value).trim();
  if (!raw) return null;
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(raw);
  if (!match) return null;
  const whole = match[2] || '';
  const fraction = match[3] || '';
  if (!whole && !fraction) return null;
  return { negative: match[1] === '-', whole: whole || '0', fraction };
}

function stripLeadingZeros(value: string): string {
  const normalized = value.replace(/^0+/, '');
  return normalized || '0';
}

function groupDigits(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Rounds a decimal string half-up to the requested fraction digits. */
function roundDecimal(
  parsed: ParsedDecimal,
  digits: number,
): { whole: string; fraction: string } {
  if (parsed.fraction.length <= digits) {
    return {
      whole: stripLeadingZeros(parsed.whole),
      fraction: parsed.fraction.padEnd(digits, '0'),
    };
  }
  const kept = parsed.whole + parsed.fraction.slice(0, digits);
  let rounded = kept;
  if (parsed.fraction.charCodeAt(digits) >= 53) {
    const chars = kept.split('');
    let index = chars.length - 1;
    while (index >= 0) {
      if (chars[index] === '9') {
        chars[index] = '0';
        index -= 1;
      } else {
        chars[index] = String.fromCharCode(chars[index].charCodeAt(0) + 1);
        break;
      }
    }
    if (index < 0) chars.unshift('1');
    rounded = chars.join('');
  }
  if (digits === 0) return { whole: stripLeadingZeros(rounded), fraction: '' };
  const splitAt = rounded.length - digits;
  return {
    whole: stripLeadingZeros(rounded.slice(0, splitAt) || '0'),
    fraction: rounded.slice(splitAt),
  };
}

function isZero(whole: string, fraction: string): boolean {
  return /^0+$/.test(whole) && /^0*$/.test(fraction);
}

/**
 * Formats a Decimal amount with the symbol and ISO 4217 fraction digits of its
 * own currency. It never performs arithmetic on the amount and never mutates
 * the stored value.
 *
 * @param amount Decimal string from the API (numbers are accepted for tests
 * and non-financial callers).
 * @param currencyCode Currency stored on the same business record. Missing
 * codes fall back to the system default (CNY).
 */
export function formatCurrency(
  amount: string | number | null | undefined,
  currencyCode?: string | null,
  options: FormatCurrencyOptions = {},
): string {
  const parsed = parseDecimal(amount);
  if (!parsed) return options.empty ?? '—';
  const code = normalizeCurrencyCode(currencyCode);
  const digits = CURRENCY_META[code]?.fractionDigits ?? 2;
  const { whole, fraction } = roundDecimal(parsed, digits);
  const number =
    groupDigits(whole) + (digits > 0 ? '.' + fraction.padEnd(digits, '0') : '');
  const symbol = CURRENCY_META[code]?.symbol ?? code + ' ';
  const sign = parsed.negative && !isZero(whole, fraction) ? '-' : '';
  return sign + symbol + number;
}

/**
 * Legacy number-only helper. Kept for callers that intentionally render a
 * bare number; amount displays should use {@link formatCurrency}.
 */
export function formatMoney(value?: string | null): string {
  if (value === undefined || value === null) return '0.00';
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return '—';
  const [whole, fraction = ''] = value.split('.');
  return groupDigits(whole) + '.' + fraction.padEnd(2, '0');
}
