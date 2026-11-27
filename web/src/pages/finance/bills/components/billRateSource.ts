export interface BillRateSourceMeta {
  label: string;
  color: string;
  tooltip?: string;
}

/** 统一映射账单/账单明细汇率来源展示标签与说明，列表、详情和导出共用。 */
export function billExchangeRateSourceMeta(
  source?: string,
  currency?: string,
  baseCurrency?: string,
): BillRateSourceMeta | undefined {
  if (!source) return undefined;
  if (source === 'MANUAL') {
    return { label: '手工', color: 'purple' };
  }
  if (source === 'DERIVED') {
    return {
      label: '加权',
      color: 'cyan',
      tooltip:
        '该账单包含不同汇率的费用，此处为加权参考汇率，明细汇率见账单详情',
    };
  }
  if (
    source === 'BASE_CURRENCY' ||
    (source === 'SYSTEM' &&
      currency &&
      baseCurrency &&
      currency === baseCurrency)
  ) {
    return { label: '本币', color: 'default' };
  }
  return { label: '系统', color: 'default' };
}
