import { DeleteOutlined } from '@ant-design/icons';
import type { ProColumns } from '@ant-design/pro-components';
import { Button, Popconfirm, Tag, Typography } from 'antd';
import React from 'react';
import { formatAmount, formatDate } from '@/utils/format';

const { Text } = Typography;

export const baseFeeColumns: ProColumns<API.FeeLedgerItem>[] = [
  {
    title: '订单编号',
    dataIndex: 'orderNo',
    width: 140,
    copyable: true,
    search: false,
  },
  {
    title: '方向',
    dataIndex: 'direction',
    width: 70,
    valueType: 'select',
    search: false,
    valueEnum: { RECEIVABLE: { text: '应收' }, PAYABLE: { text: '应付' } },
    render: (_, row) => (
      <Tag color={row.direction === 'RECEIVABLE' ? 'green' : 'volcano'}>
        {row.direction === 'RECEIVABLE' ? '应收' : '应付'}
      </Tag>
    ),
  },
  {
    title: '结算单位',
    dataIndex: 'settlementPartyName',
    width: 180,
    ellipsis: true,
    search: false,
  },
  {
    title: '订单审核',
    key: 'orderLocked',
    width: 190,
    search: false,
    render: (_, row) => (
      <Tag color={row.orderLocked ? 'blue' : 'default'}>
        {row.orderLocked ? '已审核' : '未审核'}
      </Tag>
    ),
  },
  {
    title: '建账限制',
    key: 'blockedReasons',
    width: 200,
    search: false,
    render: (_, row) =>
      row.canBill ? '可建账' : row.blockedReasons?.join('；') || '-',
  },
  {
    title: '费用名称',
    dataIndex: 'feeName',
    width: 160,
    search: false,
    render: (_, row) => (
      <>
        {row.feeName}{' '}
        {row.economicEffect === 'DECREASE' && (
          <Tag color="orange">更正冲回</Tag>
        )}
      </>
    ),
  },
  {
    title: '税率',
    dataIndex: 'taxRate',
    width: 75,
    align: 'right',
    search: false,
    renderText: (value) => (value == null ? '-' : `${Number(value)}%`),
  },
  {
    title: '金额',
    dataIndex: 'totalAmount',
    width: 140,
    align: 'right',
    search: false,
    render: (_, row) => (
      <Text strong>
        {formatAmount(row.totalAmount)} {row.currency}
      </Text>
    ),
  },
  {
    title: '录入日期',
    dataIndex: 'createdAt',
    width: 130,
    search: false,
    render: (_, row) => formatDate(row.createdAt, 'minute'),
  },
];

export const selectionFeeColumns: ProColumns<API.FeeLedgerItem>[] = [
  {
    title: '关键词',
    dataIndex: 'keyword',
    hideInTable: true,
    fieldProps: { placeholder: '订单号、费用或结算单位' },
  },
  {
    title: '方向',
    dataIndex: 'direction',
    hideInTable: true,
    valueType: 'select',
    valueEnum: { RECEIVABLE: { text: '应收' }, PAYABLE: { text: '应付' } },
  },
  ...baseFeeColumns,
];

/**
 * 账单卡片标题已展示方向与结算单位；服务端预览拒绝任何不可建账费用，
 * 预览阶段「建账限制」恒为可建账。三列均不在明细表重复。
 */
const hiddenPreviewColumns = new Set([
  'direction',
  'settlementPartyName',
  'blockedReasons',
]);
/** 预览明细只显示单个状态标签，收窄宽度以适配账单卡片，避免横向滚动。 */
const previewColumnWidths: Record<string, number> = {
  orderLocked: 90,
  taxRate: 64,
  totalAmount: 130,
};

export function getPreviewFeeColumns(
  onRemoveFee?: (id?: string) => void,
): ProColumns<API.FeeLedgerItem>[] {
  return [
    ...baseFeeColumns
      .filter(
        (col) => !hiddenPreviewColumns.has(String(col.key ?? col.dataIndex)),
      )
      .map((col) => {
        const width = previewColumnWidths[String(col.key ?? col.dataIndex)];
        return width ? { ...col, width } : col;
      }),
    ...(onRemoveFee
      ? [
          {
            title: '操作',
            width: 75,
            align: 'center' as const,
            search: false,
            render: (_: unknown, row: API.FeeLedgerItem) => (
              <Popconfirm
                title="确认将该笔费用移出本次建单？"
                onConfirm={() => void onRemoveFee(row.id)}
                okText="移出"
                cancelText="取消"
              >
                <Button
                  type="link"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  style={{ padding: 0 }}
                >
                  移出
                </Button>
              </Popconfirm>
            ),
          },
        ]
      : []),
  ];
}
