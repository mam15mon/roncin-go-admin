import type { TableColumnsType } from 'antd';
import { Flex, Typography } from 'antd';
import { ResponsiveTable } from '@/components/ui';
import { formatAmount, trimDecimal } from '@/utils/format';

export type MonthlyLine = API.FinanceCommissionApplicationLine;

const { Text } = Typography;
const roleText: Record<string, string> = {
  SALES: '业务员',
  OPERATOR: '操作人员',
  CUSTOMER_SERVICE: '客服',
};
const basisText: Record<string, string> = {
  REALIZED_PROFIT: '已实现毛利',
  REALIZED_REVENUE: '已实现收入',
};

type BasisSnapshot = {
  basis: string;
  rate: string;
  baseAmount?: string;
  revenue?: string;
  ruleId?: string;
  ruleVersion?: number;
};

function readRuleBases(snapshot?: string): BasisSnapshot[] {
  if (!snapshot) return [];
  try {
    const value: {
      bases?: BasisSnapshot[];
      slices?: {
        Basis: string;
        RatePercent: string;
        Revenue: string;
        RuleID?: string;
        RuleVersion?: number;
      }[];
    } | null = JSON.parse(snapshot);
    if (Array.isArray(value?.bases)) return value.bases;
    // 申请快照中若只保存了回款切片，展示当时的口径、比例及已实现收入。
    if (Array.isArray(value?.slices)) {
      return value.slices.map(
        ({ Basis, RatePercent, Revenue, RuleID, RuleVersion }) => ({
          basis: Basis,
          rate: RatePercent,
          revenue: Revenue,
          ruleId: RuleID,
          ruleVersion: RuleVersion,
        }),
      );
    }
  } catch {
    return [];
  }
  return [];
}

function CalculationBasis({ row }: { row: MonthlyLine }) {
  if (row.lineType === 'MANUAL') return <Text type="secondary">手工奖惩</Text>;
  const bases = new Map(
    readRuleBases(row.rulesSnapshot).map(
      ({ basis, rate, baseAmount, revenue, ruleId, ruleVersion }) => {
        const basisAmount =
          baseAmount === undefined
            ? `已实现收入 ${formatAmount(revenue)}`
            : `基数 ${formatAmount(baseAmount)}`;
        const text = `${basisText[basis] || '计提口径未记录'} · ${trimDecimal(rate)}% · ${basisAmount}`;
        return [`${ruleId}:${ruleVersion}:${text}`, text] as const;
      },
    ),
  );
  return (
    <Flex vertical gap={2}>
      {[...bases].map(([key, label]) => (
        <span key={key}>{label}</span>
      ))}
      {bases.size === 0 && <Text type="secondary">无适用计提方案</Text>}
      {row.receivableSnapshot !== undefined && (
        <Text type="secondary">
          不含税应收 {formatAmount(row.receivableSnapshot)} · 应付{' '}
          {formatAmount(row.payableSnapshot)}
        </Text>
      )}
    </Flex>
  );
}

export const monthlyLineColumns: TableColumnsType<MonthlyLine> = [
  {
    title: '订单 / 奖惩',
    dataIndex: 'orderNo',
    width: 128,
    render: (_, row) => (
      <span style={{ overflowWrap: 'anywhere' }}>
        {row.lineType === 'MANUAL'
          ? row.manualReason || '手工奖惩'
          : row.orderNo || '-'}
      </span>
    ),
  },
  {
    title: '岗位',
    dataIndex: 'personnelRole',
    width: 82,
    render: (value) => roleText[value] || '-',
  },
  {
    title: '计提口径 / 基数 / 比例',
    key: 'calculationBasis',
    width: 270,
    render: (_, row) => <CalculationBasis row={row} />,
  },
  {
    title: '累计应得',
    dataIndex: 'cumulativeAmount',
    width: 106,
    align: 'right',
    render: (value) => formatAmount(value),
  },
  {
    title: '已申请',
    dataIndex: 'previouslyAppliedAmount',
    width: 106,
    align: 'right',
    render: (value) => formatAmount(value),
  },
  {
    title: '本次提成',
    dataIndex: 'commissionAmount',
    width: 106,
    align: 'right',
    render: (value) => formatAmount(value ?? '0'),
  },
  { title: '币种', dataIndex: 'baseCurrency', width: 68 },
];

export function MonthlyLines({ lines }: { lines: MonthlyLine[] }) {
  return (
    <ResponsiveTable<MonthlyLine>
      rowKey={(row) =>
        row.id && row.id !== '00000000-0000-0000-0000-000000000000'
          ? row.id
          : `${row.orderId}:${row.personnelRole}:${row.manualAdjustmentId}`
      }
      columns={monthlyLineColumns}
      dataSource={lines}
      pagination={{ pageSize: 20, hideOnSinglePage: true }}
      size="small"
    />
  );
}
