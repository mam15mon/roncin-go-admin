export interface ExchangeRateSourceMeta {
  label: string;
  color: string;
  tooltip?: string;
}

const defaultDerivedTooltip =
  '包含不同汇率的明细，此处为加权参考汇率，明细汇率见关联明细';

/**
 * 统一映射财务单据（账单、发票、资金流水）的汇率来源展示标签与说明。
 * 同币种单据由后端记为 SYSTEM 且 currency === baseCurrency，展示为「本币」。
 */
export function exchangeRateSourceMeta(
  source?: string,
  currency?: string,
  baseCurrency?: string,
  derivedTooltip = defaultDerivedTooltip,
): ExchangeRateSourceMeta | undefined {
  if (!source) return undefined;
  if (source === 'MANUAL') {
    return { label: '手工', color: 'purple' };
  }
  if (source === 'DERIVED') {
    return {
      label: '加权',
      color: 'cyan',
      tooltip: derivedTooltip,
    };
  }
  if (
    source === 'SYSTEM' &&
    currency &&
    baseCurrency &&
    currency === baseCurrency
  ) {
    return { label: '本币', color: 'default' };
  }
  return { label: '系统', color: 'default' };
}
