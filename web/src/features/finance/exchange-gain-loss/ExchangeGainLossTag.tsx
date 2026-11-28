import { Tag } from 'antd';
import { formatAmount } from '@/utils/format';

type ExchangeGainLossTagProps = {
  value: string | number | null | undefined;
  baseCurrency?: string | null;
};

/**
 * 汇兑损益展示：正数收益绿标、负数损失红标、零显示 0.00 本位币。
 * 口径与计算留在调用方；此处只负责展示形态。
 */
export function ExchangeGainLossTag({
  value,
  baseCurrency,
}: ExchangeGainLossTagProps) {
  const numeric = Number(value || 0);
  const currencySuffix = baseCurrency ? ` ${baseCurrency}` : '';
  if (numeric > 0) {
    return (
      <Tag color="green" style={{ margin: 0 }}>
        +{formatAmount(value)}
        {currencySuffix} (收益)
      </Tag>
    );
  }
  if (numeric < 0) {
    return (
      <Tag color="red" style={{ margin: 0 }}>
        {formatAmount(value)}
        {currencySuffix} (损失)
      </Tag>
    );
  }
  return (
    <span style={{ color: '#8c8c8c' }}>
      0.00{currencySuffix}
    </span>
  );
}
