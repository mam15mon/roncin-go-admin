import { Empty, Listy, Space, Tag, Typography } from 'antd';
import { SectionCard } from '@/components/ui';
import { formatDate } from '@/utils/format';
import { orderFlowStatusText } from './display';
import { OrderDetailsButton, WorkbenchBusinessTag } from './OrderReference';

const { Text } = Typography;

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

export default function UpcomingSchedulesCard({
  overview,
}: {
  overview?: API.WorkbenchOrderOverview;
}) {
  const schedules = overview?.upcomingSchedules ?? [];
  const total = overview?.upcomingScheduleCount ?? 0;
  return (
    <SectionCard
      title={
        <Space wrap size={[6, 2]}>
          近期离港 / 到港提醒 · 未来7天<Tag color="blue">{total} 票</Tag>
        </Space>
      }
    >
      {total > schedules.length && (
        <Text type="secondary">仅展示最近 {schedules.length} 票</Text>
      )}
      {schedules.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="未来 7 天内暂无临期离港或到港订单"
        />
      ) : (
        <Listy
          rowKey="orderId"
          items={schedules}
          itemRender={(item) => (
            <div className="workbench-row">
              <Space size={[6, 3]} wrap>
                <WorkbenchBusinessTag businessType={item.businessType} />
                <Text strong copyable={Boolean(item.orderNo)}>
                  {item.orderNo || '-'}
                </Text>
                <Text type="secondary">{item.customerName || '-'}</Text>
                <Tag>
                  {orderFlowStatusText(item.flowStatus, item.businessType)}
                </Tag>
                <Text>
                  {item.scheduleKind} {formatDate(item.scheduleDate, 'date')}
                </Text>
                <ScheduleCountdown item={item} />
              </Space>
              <OrderDetailsButton order={item} />
            </div>
          )}
        />
      )}
    </SectionCard>
  );
}
