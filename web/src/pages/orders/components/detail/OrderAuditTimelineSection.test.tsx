import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderBusinessType } from '@/enums.generated';
import { formatDate } from '@/utils/format';
import { OrderAuditTimelineContent } from './OrderAuditTimelineSection';

const createdAt = '2026-09-20T10:00:00Z';
const changedAt = '2026-09-21T14:44:52Z';
const updatedAt = '2026-09-22T08:00:00Z';

function expectTimeline(labels: string[]) {
  const nodes = labels.map((label) => screen.getByText(label));
  for (const [index, node] of nodes.slice(1).entries()) {
    expect(nodes[index].compareDocumentPosition(node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  }
}

describe('订单操作记录', () => {
  it('没有流转记录时展示真实建单、更新时间和系统操作人', () => {
    render(<OrderAuditTimelineContent order={{ createdAt, updatedAt }} />);

    expectTimeline(['初始建单', '订单资料最近更新']);
    expect(screen.getByText('系统录入')).toHaveClass('ant-tag');
    expect(screen.getByText('系统记录')).toHaveClass('ant-tag');
    expect(screen.getByText(formatDate(createdAt, 'datetime'))).toBeVisible();
    expect(screen.getByText(formatDate(updatedAt, 'datetime'))).toBeVisible();
  });

  it('时间与流转记录均为空时显示空状态', () => {
    render(<OrderAuditTimelineContent order={{ statusRecords: [] }} />);

    expect(screen.getByText('暂无操作记录')).toBeVisible();
    expect(screen.queryByText('初始建单')).not.toBeInTheDocument();
    expect(screen.queryByText('订单资料最近更新')).not.toBeInTheDocument();
  });

  it.each([
    [OrderBusinessType.BUSINESS_TYPE_SE, '拖车已安排', '已放单'],
    [OrderBusinessType.BUSINESS_TYPE_AE, '提货已安排', '已签单'],
    [OrderBusinessType.BUSINESS_TYPE_AI, '提货已安排', '已签单'],
  ])(
    '按实际时间排序业务类型 %s 的流转记录，并保留退关备注',
    (businessType, trucking, release) => {
      render(
        <OrderAuditTimelineContent
          order={{
            businessType,
            creatorName: '建单员',
            createdAt,
            updatedAt: changedAt,
            statusRecords: [
              { dimension: 'FLOW', status: 'DOCUMENT_RELEASED', changedAt },
              { dimension: 'CLOSURE', status: 'OPEN' },
              {
                dimension: 'TERMINATION',
                status: 'TERMINATING',
                changedAt: '2026-09-21T21:00:00+08:00',
                operatorName: '退关操作员',
                reason: '  客户取消订舱  ',
              },
              {
                dimension: 'FLOW',
                status: 'TRUCKING_ARRANGED',
                changedAt: '2026-09-21T12:00:00Z',
              },
            ],
          }}
        />,
      );

      expectTimeline(['初始建单', trucking, '发起退关', release, '重开订单']);
      expect(screen.getByText('建单员')).toHaveClass('ant-tag');
      expect(screen.getByText('退关操作员')).toHaveClass('ant-tag');
      expect(screen.getByText('客户取消订舱').textContent).toBe('客户取消订舱');
      expect(
        screen.getByText('发起退关').closest('.ant-timeline-item'),
      ).toHaveClass('ant-timeline-item-color-red');
      expect(screen.getByText('-')).toBeVisible();
      expect(screen.queryByText('订单资料最近更新')).not.toBeInTheDocument();
    },
  );

  it('资料更新时间晚于最新流转时追加更新时间，相同时只展示真实流转', () => {
    const order = {
      statusRecords: [{ dimension: 'CLOSURE', status: 'CLOSED', changedAt }],
      updatedAt: changedAt,
    };
    const { rerender } = render(<OrderAuditTimelineContent order={order} />);
    expect(screen.getByText('完结订单')).toBeVisible();
    expect(screen.queryByText('订单资料最近更新')).not.toBeInTheDocument();

    rerender(<OrderAuditTimelineContent order={{ ...order, updatedAt }} />);
    expectTimeline(['完结订单', '订单资料最近更新']);
  });
});
