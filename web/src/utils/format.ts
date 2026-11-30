import dayjs from 'dayjs';
import Decimal from 'decimal.js';

type DateFormat = 'date' | 'minute' | 'datetime';

export function formatDate(
  value?: string | number | Date | null,
  format: DateFormat = 'datetime',
): string {
  if (value === undefined || value === null || value === '') return '-';
  const parsed = dayjs(value);
  if (!parsed.isValid()) return '-';
  const pattern =
    format === 'date'
      ? 'YYYY-MM-DD'
      : format === 'minute'
        ? 'YYYY-MM-DD HH:mm'
        : 'YYYY-MM-DD HH:mm:ss';
  return parsed.format(pattern);
}

/** 按十进制原值舍入，正负中点均向远离零的方向进位。 */
export function roundAmount(
  value?: string | number | null,
  decimals = 2,
): string | undefined {
  const text = String(value ?? '').trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text))
    return undefined;
  const amount = new Decimal(text);
  if (!amount.isFinite() || amount.e > 308) return undefined;
  return amount.toFixed(decimals, Decimal.ROUND_HALF_UP);
}

export function formatAmount(
  value?: string | number | null,
  decimals = 2,
): string {
  const rounded = roundAmount(value, decimals);
  if (rounded === undefined) return '-';
  const [integer, fraction] = rounded.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

export function trimDecimal(value?: string | number | null): string {
  if (value === undefined || value === null || value === '') return '-';
  return String(value)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
}
