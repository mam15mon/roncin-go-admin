import type { TabsProps, TimelineProps } from 'antd';
import { Col, Empty, Space, Tabs, Tag, Timeline, Typography } from 'antd';
import React from 'react';
import type { OrderFormTemplateSection } from '@/components/ui';
import { getOrderFlowStatusText } from '@/constants/statusMeta';
import { OrderBusinessType } from '@/enums.generated';
import { formatDate } from '@/utils/format';

const { Text } = Typography;

/** 类型扩展向「关联与记录」卡片贡献的记录页签。 */
export interface OrderRecordTab {
  key: string;
  label: React.ReactNode;
  content: React.ReactNode;
}

const timelineStatus: Record<
  string,
  Record<string, { label: string; color: string }>
> = {
  TERMINATION: {
    TERMINATING: { label: '发起退关', color: 'red' },
    TERMINATED: { label: '完成退关', color: 'red' },
    ACTIVE: { label: '恢复订单', color: 'blue' },
  },
  CLOSURE: {
    CLOSED: { label: '完结订单', color: 'green' },
    OPEN: { label: '重开订单', color: 'blue' },
  },
};

const labeledFlowStatuses = new Set([
  'DRAFT',
  'BOOKED',
  'SPACE_ALLOCATED',
  'TRUCKING_ARRANGED',
  'DOCUMENT_CUTOFF',
  'CUSTOMS_DECLARATION_ARRANGED',
  'DOCUMENT_RELEASED',
]);

function renderTimelineContent(
  label: string,
  operator: string,
  timestamp?: string,
  reason?: string,
) {
  return (
    <div>
      <Space>
        <Text strong>{label}</Text>
        <Tag>{operator}</Tag>
      </Space>
      <div>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(timestamp, 'datetime')}
        </Text>
      </div>
      {reason && <div>{reason}</div>}
    </div>
  );
}

export function OrderAuditTimelineContent({ order }: { order?: API.Order }) {
  const items: NonNullable<TimelineProps['items']> = [];
  if (order?.createdAt) {
    items.push({
      color: 'green',
      content: renderTimelineContent(
        '初始建单',
        order.creatorName || '系统录入',
        order.createdAt,
      ),
    });
  }

  const records = (order?.statusRecords ?? [])
    .map((record) => ({
      record,
      timestamp: record.changedAt ? Date.parse(record.changedAt) : Infinity,
    }))
    .sort((a, b) => a.timestamp - b.timestamp);
  // 进出口空运的提货和签单使用同一套文案。
  const flowBusinessType =
    order?.businessType === OrderBusinessType.BUSINESS_TYPE_AI
      ? OrderBusinessType.BUSINESS_TYPE_AE
      : order?.businessType;
  for (const { record } of records) {
    const { dimension, status, operatorName, changedAt, reason } = record;
    const meta = timelineStatus[dimension ?? '']?.[status ?? ''];
    const label =
      dimension === 'FLOW' && status && labeledFlowStatuses.has(status)
        ? getOrderFlowStatusText(status, flowBusinessType)
        : (meta?.label ?? (status || '草稿'));
    items.push({
      color: meta?.color ?? 'blue',
      content: renderTimelineContent(
        label,
        operatorName || '系统记录',
        changedAt,
        reason?.trim(),
      ),
    });
  }

  const lastRecord = records.at(-1);
  if (
    order?.updatedAt &&
    (!lastRecord || Date.parse(order.updatedAt) > lastRecord.timestamp)
  ) {
    items.push({
      color: 'blue',
      content: renderTimelineContent(
        '订单资料最近更新',
        '系统记录',
        order.updatedAt,
      ),
    });
  }

  return (
    <div style={{ padding: '8px 12px' }}>
      {items.length > 0 ? (
        <Timeline items={items} />
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="暂无操作记录"
        />
      )}
    </div>
  );
}

/**
 * 详情后置「关联与记录」卡片：操作记录为默认页签，类型扩展可追加
 * 同批订单、拆票与改配记录等专属页签；原独立后置卡片不再单独成卡。
 */
export function buildOrderRecordsSection(
  order: API.Order | undefined,
  extraTabs: OrderRecordTab[] = [],
): OrderFormTemplateSection {
  const tabItems: TabsProps['items'] = [
    {
      key: 'operation-logs',
      label: '操作记录',
      children: <OrderAuditTimelineContent order={order} />,
      forceRender: true,
    },
    ...extraTabs.map((tab) => ({
      key: tab.key,
      label: tab.label,
      children: tab.content,
      forceRender: true,
    })),
  ];
  return {
    key: 'order-related-records',
    title: '关联与记录',
    content: (
      <Col span={24}>
        <Tabs defaultActiveKey="operation-logs" items={tabItems} />
      </Col>
    ),
  };
}
