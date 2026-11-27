import type { Dayjs } from 'dayjs';
import { formatAmount } from '@/utils/format';

export type RuleValues = {
  name: string;
  personnelRole: 'SALES' | 'OPERATOR' | 'CUSTOMER_SERVICE';
  calculationBasis: 'REALIZED_PROFIT' | 'REALIZED_REVENUE';
  ratePercent: number;
  effectiveRange?: [Dayjs | null, Dayjs | null];
  enabled: boolean;
  note?: string;
  employeeIds?: string[];
};

export const personnelRoleMeta: Record<string, string> = {
  SALES: '业务人员',
  OPERATOR: '操作人员',
  CUSTOMER_SERVICE: '客服人员',
};

export const personnelRoleText = (value?: string) =>
  personnelRoleMeta[value || ''] || '业务人员';

export const calculationBasisMeta: Record<string, string> = {
  REALIZED_PROFIT: '已实现毛利（不含税）',
  REALIZED_REVENUE: '已实现收入（不含税）',
};

export const calculationBasisText = (value?: string) =>
  calculationBasisMeta[value || ''] || '已实现毛利（不含税）';

export const cnyExchangeRateSourceText = (value?: string) => {
  if (value === 'BASE_CURRENCY') return '本位币即 CNY';
  if (value === 'DERIVED') return '倒数派生';
  return value || '-';
};

/** 提成金额展示文案：全站统一保留两位小数（含千分位），委托公共 formatAmount。 */
export const decimalText = (value?: string) => formatAmount(value ?? '0');

function readReasonField(source: unknown): unknown {
  if (typeof source !== 'object' || source === null) return undefined;
  if (!('reason' in source)) return undefined;
  return (source as { reason?: unknown }).reason;
}

/** 从请求错误中提取业务失败 reason；兼容 data / response.data / 顶层三种包裹层级。 */
export function getBusinessReason(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const { data, response } = error as { data?: unknown; response?: unknown };
  const nestedResponseData =
    typeof response === 'object' && response !== null
      ? (response as { data?: unknown }).data
      : undefined;
  const reason =
    readReasonField(data) ??
    readReasonField(nestedResponseData) ??
    readReasonField(error);
  return (reason ?? '') as string;
}
