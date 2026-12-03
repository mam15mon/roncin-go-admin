import { Button, Tabs, Tag, Typography } from 'antd';
import type { ReactNode } from 'react';
import { SectionCard } from '@/components/ui';
import { orderListPath } from '@/features/orders/navigation';
import { history } from '@/router/history';
import { formatDate } from '@/utils/format';
import {
  amountWithCurrency,
  orderFlowStatusText,
  orderTerminationStatusText,
} from './display';
import { OverdueTag, type useMyReceivables } from './MyReceivables';
import { OrderDetailsButton, WorkbenchBusinessTag } from './OrderReference';

const { Text } = Typography;

export type MyBusinessTab = 'orders' | 'schedules' | 'receivables';

function TabLabel({
  title,
  count,
  warning,
}: {
  title: string;
  count?: number;
  warning?: boolean;
}) {
  return (
    <span className="workbench-tab-label">
      {title}
      <Tag variant="filled" color={warning ? 'warning' : undefined}>
        {count ?? '-'}
      </Tag>
    </span>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="workbench-empty-line">{children}</p>;
}

function OrderIdentity({
  order,
}: {
  order: Pick<
    API.WorkbenchRecentOrder,
    'businessType' | 'orderNo' | 'customerName'
  >;
}) {
  return (
    <>
      <WorkbenchBusinessTag businessType={order.businessType} />
      <Text strong copyable={Boolean(order.orderNo)}>
        {order.orderNo || '-'}
      </Text>
      <Text type="secondary">{order.customerName || '-'}</Text>
    </>
  );
}

function RecentOrders({ orders }: { orders: API.WorkbenchRecentOrder[] }) {
  if (orders.length === 0) {
    return <EmptyLine>暂无由您协作的近期订单</EmptyLine>;
  }

  return (
    <ul className="workbench-list">
      {orders.map((order) => (
        <li key={order.orderId} className="workbench-list-row">
          <div className="workbench-row-content">
            <OrderIdentity order={order} />
            <Tag color="processing">
              {orderFlowStatusText(order.flowStatus, order.businessType)}
            </Tag>
            {order.terminationStatus &&
              order.terminationStatus !== 'ACTIVE' && (
                <Tag color="error">
                  {orderTerminationStatusText(order.terminationStatus)}
                </Tag>
              )}
            <span className="workbench-secondary">
              下单 {formatDate(order.orderDate || order.createdAt, 'date')}
            </span>
          </div>
          <OrderDetailsButton order={order} />
        </li>
      ))}
    </ul>
  );
}

function ScheduleCountdown({ item }: { item: API.WorkbenchScheduleReminder }) {
  // ProtoJSON 省略零值，缺省天数表示今日。
  const days = item.daysUntil ?? 0;
  const today = item.scheduleKind === 'ETA' ? '今日到港' : '今日开航';
  return (
    <Tag color={days === 0 ? 'red' : days === 1 ? 'orange' : 'blue'}>
      {days === 0 ? today : days === 1 ? '明日' : `${days} 天后`}
    </Tag>
  );
}

function UpcomingSchedules({
  overview,
}: {
  overview?: API.WorkbenchOrderOverview;
}) {
  const schedules = overview?.upcomingSchedules ?? [];
  if (schedules.length === 0) {
    return <EmptyLine>未来 7 天内暂无临期离港或到港订单</EmptyLine>;
  }

  return (
    <>
      {(overview?.upcomingScheduleCount ?? 0) > schedules.length && (
        <span className="workbench-secondary">
          仅展示最近 {schedules.length} 票
        </span>
      )}
      <ul className="workbench-list">
        {schedules.map((item) => (
          <li key={item.orderId} className="workbench-list-row">
            <div className="workbench-row-content">
              <OrderIdentity order={item} />
              <Tag>
                {orderFlowStatusText(item.flowStatus, item.businessType)}
              </Tag>
              <span className="workbench-secondary">
                {item.scheduleKind} {formatDate(item.scheduleDate, 'date')}
              </span>
              <ScheduleCountdown item={item} />
            </div>
            <OrderDetailsButton order={item} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Receivables({
  query,
}: {
  query: ReturnType<typeof useMyReceivables>;
}) {
  if (query.isError) {
    return <Text type="danger">待回款账单加载失败</Text>;
  }
  if (!query.data) {
    return <EmptyLine>正在加载待回款账单…</EmptyLine>;
  }
  if (query.data.data.length === 0) {
    return <EmptyLine>当前暂无待回款账单</EmptyLine>;
  }

  return (
    <ul className="workbench-list">
      {query.data.data.slice(0, 5).map((bill) => (
        <li key={bill.billId} className="workbench-list-row">
          <div className="workbench-row-content">
            <Text strong>{bill.billNo || '-'}</Text>
            <Text type="secondary">{bill.settlementPartyName || '-'}</Text>
            <span className="workbench-secondary">
              到期 {formatDate(bill.dueDate, 'date')}
            </span>
          </div>
          <div className="workbench-row-content workbench-receivable-amount">
            <Text strong>
              {amountWithCurrency(bill.unverifiedAmount, bill.currency)}
            </Text>
            <OverdueTag days={bill.overdueDays} />
          </div>
        </li>
      ))}
    </ul>
  );
}

type Props = {
  overview?: API.GetWorkbenchOverviewData;
  receivables: ReturnType<typeof useMyReceivables>;
  orderListPaths: string[];
  showReceivables: boolean;
  selectedTab?: MyBusinessTab;
  onTabChange: (tab: MyBusinessTab) => void;
  onOpenOrders: () => void;
  onOpenReceivables: () => void;
};

export default function MyBusinessCard({
  overview,
  receivables,
  orderListPaths,
  showReceivables,
  selectedTab,
  onTabChange,
  onOpenOrders,
  onOpenReceivables,
}: Props) {
  const orders = overview?.recentOrders ?? [];
  const scheduleCount = overview?.orderOverview?.upcomingScheduleCount ?? 0;
  const canReadOrders = orderListPaths.length > 0;
  const items: { key: MyBusinessTab; label: ReactNode; children: ReactNode }[] =
    [];
  if (canReadOrders) {
    items.push(
      {
        key: 'orders',
        label: <TabLabel title="近期订单" count={orders.length} />,
        children: <RecentOrders orders={orders} />,
      },
      {
        key: 'schedules',
        label: (
          <TabLabel
            title="7天离/到港"
            count={scheduleCount}
            warning={scheduleCount > 0}
          />
        ),
        children: <UpcomingSchedules overview={overview?.orderOverview} />,
      },
    );
  }
  if (showReceivables) {
    items.push({
      key: 'receivables',
      label: <TabLabel title="我的待回款" count={receivables.data?.total} />,
      children: <Receivables query={receivables} />,
    });
  }
  if (items.length === 0) return null;

  const defaultTab =
    canReadOrders && scheduleCount > 0 ? 'schedules' : items[0].key;
  const activeTab =
    items.find(({ key }) => key === selectedTab)?.key ?? defaultTab;
  const recentListPath = orderListPath(orders[0]?.businessType);
  const listPath =
    recentListPath && orderListPaths.includes(recentListPath)
      ? recentListPath
      : orderListPaths[0];

  return (
    <SectionCard
      title="我的业务"
      className="workbench-business-card"
      extra={
        activeTab !== 'schedules' && (
          <>
            <Button
              size="small"
              type="link"
              onClick={
                activeTab === 'orders' ? onOpenOrders : onOpenReceivables
              }
            >
              查看全部
            </Button>
            {activeTab === 'orders' && (
              <Button
                type="link"
                size="small"
                onClick={() => history.push(listPath)}
              >
                订单列表
              </Button>
            )}
          </>
        )
      }
    >
      <Tabs
        size="small"
        tabBarGutter={12}
        activeKey={activeTab}
        items={items}
        destroyOnHidden
        onChange={(key) => {
          const tab = items.find((item) => item.key === key);
          if (tab) onTabChange(tab.key);
        }}
      />
    </SectionCard>
  );
}
