import type { TableColumnsType } from 'antd';
import { ResponsiveTable } from '@/components/ui';
import { formatAmount } from '@/utils/format';

export type MonthlyLine = {
  id?: string;
  orderId?: string;
  orderNo?: string;
  lineType?: string;
  personnelRole?: string;
  cumulativeAmount?: string;
  previouslyAppliedAmount?: string;
  commissionAmount?: string;
  baseCurrency?: string;
  rulesSnapshot?: string;
  manualAdjustmentId?: string;
  manualReason?: string;
};
const roleText: Record<string, string> = {
  SALES: '业务人员',
  OPERATOR: '操作人员',
  CUSTOMER_SERVICE: '客服人员',
};
export const monthlyLineColumns: TableColumnsType<MonthlyLine> = [
  {
    title: '订单 / 奖惩',
    dataIndex: 'orderNo',
    render: (_, row) =>
      row.lineType === 'MANUAL'
        ? row.manualReason || '手工奖惩'
        : row.orderNo || '-',
  },
  {
    title: '岗位',
    dataIndex: 'personnelRole',
    render: (v) => roleText[v] || '-',
  },
  {
    title: '累计应得',
    dataIndex: 'cumulativeAmount',
    align: 'right',
    render: (v) => formatAmount(v),
  },
  {
    title: '已申请',
    dataIndex: 'previouslyAppliedAmount',
    align: 'right',
    render: (v) => formatAmount(v),
  },
  {
    title: '本次金额',
    dataIndex: 'commissionAmount',
    align: 'right',
    render: (v) => formatAmount(v ?? '0'),
  },
  { title: '币种', dataIndex: 'baseCurrency' },
];
export function MonthlyLines({ lines }: { lines: MonthlyLine[] }) {
  return (
    <ResponsiveTable<MonthlyLine>
      rowKey={(r) =>
        r.id || `${r.orderId}:${r.personnelRole}:${r.manualAdjustmentId}`
      }
      columns={monthlyLineColumns}
      dataSource={lines}
      pagination={{ pageSize: 20 }}
      size="small"
    />
  );
}
