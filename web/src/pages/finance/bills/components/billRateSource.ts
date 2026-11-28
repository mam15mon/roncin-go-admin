import {
  type ExchangeRateSourceMeta,
  exchangeRateSourceMeta,
} from '@/features/finance/rate-source';

export type BillRateSourceMeta = ExchangeRateSourceMeta;

const billDerivedTooltip =
  '该账单包含不同汇率的费用，此处为加权参考汇率，明细汇率见账单详情';

/** 统一映射账单/账单明细汇率来源展示标签与说明，列表、详情和导出共用。 */
export function billExchangeRateSourceMeta(
  source?: string,
  currency?: string,
  baseCurrency?: string,
): BillRateSourceMeta | undefined {
  return exchangeRateSourceMeta(
    source,
    currency,
    baseCurrency,
    billDerivedTooltip,
  );
}
