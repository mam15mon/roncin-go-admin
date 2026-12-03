import type { ProColumns } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { Button, Listy, Space, Tag, Typography } from 'antd';
import { SectionCard } from '@/components/ui';
import { workbenchServiceListMyReceivables } from '@/services/roncin/workbenchService';
import { ensureListResponse, unwrapPage } from '@/utils/api';
import { formatDate } from '@/utils/format';
import { amountWithCurrency } from './display';
import WorkbenchListModal from './WorkbenchListModal';

async function requestReceivables(
  params: API.WorkbenchServiceListMyReceivablesParams,
) {
  return unwrapPage(
    ensureListResponse(
      await workbenchServiceListMyReceivables(params),
      '待回款账单加载失败',
    ),
  );
}

export function useMyReceivables(
  organizationId: string | undefined,
  canOperateBusiness: boolean,
) {
  return useQuery({
    queryKey: ['workbench', organizationId, 'my-receivables'],
    enabled: canOperateBusiness && Boolean(organizationId),
    queryFn: () => requestReceivables({ page: 1, pageSize: 5 }),
    meta: { errorMessage: '待回款账单加载失败' },
  });
}

function OverdueTag({ days = 0 }: { days?: number }) {
  return days > 0 ? <Tag color="error">逾期 {days} 天</Tag> : <Tag>未逾期</Tag>;
}

const columns: ProColumns<API.WorkbenchMyReceivable>[] = [
  { title: '账单号', dataIndex: 'billNo', width: 150 },
  { title: '结算方', dataIndex: 'settlementPartyName', width: 180 },
  {
    title: '原币未结余额',
    width: 160,
    align: 'right',
    render: (_, bill) =>
      amountWithCurrency(bill.unverifiedAmount, bill.currency),
  },
  {
    title: '到期日',
    width: 120,
    render: (_, bill) => formatDate(bill.dueDate, 'date'),
  },
  {
    title: '逾期状态',
    width: 110,
    render: (_, bill) => <OverdueTag days={bill.overdueDays} />,
  },
];

export function MyReceivablesModal({ onClose }: { onClose: () => void }) {
  return (
    <WorkbenchListModal
      title="我的全部待回款账单"
      rowKey="billId"
      columns={columns}
      request={requestReceivables}
      onClose={onClose}
    />
  );
}

export default function MyReceivablesCard({
  bills,
  onOpen,
}: {
  bills?: API.WorkbenchMyReceivable[];
  onOpen: () => void;
}) {
  if (!bills?.length) return null;
  return (
    <SectionCard
      title="我的待回款账单"
      extra={
        <Button size="small" onClick={onOpen}>
          查看全部
        </Button>
      }
    >
      <Listy
        rowKey="billId"
        items={bills.slice(0, 5)}
        itemRender={(bill) => (
          <div className="workbench-row">
            <Space size={[6, 3]} wrap>
              <Typography.Text strong>{bill.billNo || '-'}</Typography.Text>
              <Typography.Text>
                {bill.settlementPartyName || '-'}
              </Typography.Text>
              <Typography.Text type="secondary">
                到期 {formatDate(bill.dueDate, 'date')}
              </Typography.Text>
            </Space>
            <Space size={[6, 3]} wrap>
              <Typography.Text strong>
                {amountWithCurrency(bill.unverifiedAmount, bill.currency)}
              </Typography.Text>
              <OverdueTag days={bill.overdueDays} />
            </Space>
          </div>
        )}
      />
    </SectionCard>
  );
}
