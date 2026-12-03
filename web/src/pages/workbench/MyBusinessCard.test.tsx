import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MyBusinessCard, { type MyBusinessTab } from './MyBusinessCard';
import { useMyReceivables } from './MyReceivables';

const push = vi.hoisted(() => vi.fn());
vi.mock('@/router/history', () => ({ history: { push } }));

function TestBusinessCard({
  orderOverview,
  selectedTab,
}: {
  orderOverview: API.WorkbenchOrderOverview;
  selectedTab?: MyBusinessTab;
}) {
  const receivables = useMyReceivables(undefined, false);
  return (
    <MyBusinessCard
      overview={{ hasCommissionEligibility: false, orderOverview }}
      receivables={receivables}
      orderListPaths={['/orders/air-import']}
      selectedTab={selectedTab}
      showReceivables={false}
      onTabChange={vi.fn()}
      onOpenOrders={vi.fn()}
      onOpenReceivables={vi.fn()}
    />
  );
}

it('按真实品类、临期天数和航期日期展示，并直达进口订单', () => {
  renderWithClient(
    <TestBusinessCard
      orderOverview={{
        upcomingScheduleCount: 9,
        upcomingSchedules: [
          {
            orderId: 'a',
            businessType: 'AI',
            orderNo: 'AI-01',
            customerName: '客户甲',
            scheduleKind: 'ETA',
            scheduleDate: '2026-12-03',
          },
          {
            orderId: 'b',
            businessType: 'SE',
            scheduleKind: 'ETD',
            daysUntil: 0,
          },
          {
            orderId: 'c',
            businessType: 'AE',
            scheduleKind: 'ETD',
            daysUntil: 1,
          },
          {
            orderId: 'd',
            businessType: 'SI',
            scheduleKind: 'ETA',
            daysUntil: 7,
          },
        ],
      }}
    />,
  );
  for (const label of [
    '9',
    '仅展示最近 4 票',
    'AI',
    'AI-01',
    '客户甲',
    'ETA 2026-12-03',
    '今日到港',
    '今日开航',
    '明日',
    '7 天后',
  ]) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  fireEvent.click(screen.getAllByRole('button', { name: '订单详情' })[0]);
  expect(push).toHaveBeenCalledWith('/orders/air-import/a');
});

it('航期为空时说明查询范围', () => {
  renderWithClient(
    <TestBusinessCard orderOverview={{}} selectedTab="schedules" />,
  );
  expect(screen.getByText('未来 7 天内暂无临期离港或到港订单')).toBeVisible();
});
