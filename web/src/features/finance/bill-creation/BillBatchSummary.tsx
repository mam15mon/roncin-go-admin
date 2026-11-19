import { Flex, Typography } from 'antd';
import Decimal from 'decimal.js';
import React from 'react';
import { formatAmount } from '@/utils/format';

const { Text } = Typography;

type BillBatchSummaryProps = {
  groups: API.BillBatchPreviewGroup[];
  incompleteCount: number;
};

export default function BillBatchSummary({
  groups,
  incompleteCount,
}: BillBatchSummaryProps) {
  const totalsByCurrency = groups.reduce<Record<string, Decimal>>(
    (totals, group) => {
      const currency = group.currency || '未配置币种';
      totals[currency] = (totals[currency] || new Decimal(0)).plus(
        group.totalAmount || 0,
      );
      return totals;
    },
    {},
  );
  const incomplete = incompleteCount > 0;
  return (
    <Flex wrap align="center" gap={12}>
      <Text>
        共 <Text strong>{groups.length}</Text> 张账单
      </Text>
      {incomplete ? (
        <Text style={{ color: '#d46b08' }}>{incompleteCount} 张待补全资料</Text>
      ) : (
        <Text type="secondary">资料已全部补全</Text>
      )}
      <Text type="secondary">合计</Text>
      {Object.entries(totalsByCurrency).map(([currency, amount]) => (
        <Text
          key={currency}
          strong
          style={{ color: '#1677ff', fontVariantNumeric: 'tabular-nums' }}
        >
          {formatAmount(amount.toFixed(2))} {currency}
        </Text>
      ))}
    </Flex>
  );
}
