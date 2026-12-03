import type { ProColumns } from '@ant-design/pro-components';
import { Tag, Typography } from 'antd';
import { workbenchServiceListMyRecentOrders } from '@/services/roncin/workbenchService';
import { ensureListResponse, unwrapPage } from '@/utils/api';
import { formatDate } from '@/utils/format';
import { orderFlowStatusText, orderTerminationStatusText } from './display';
import { OrderDetailsButton, WorkbenchBusinessTag } from './OrderReference';
import WorkbenchListModal from './WorkbenchListModal';

export default function MyRecentOrdersModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const columns: ProColumns<API.WorkbenchRecentOrder>[] = [
    {
      title: '类型',
      width: 74,
      render: (_, order) => (
        <WorkbenchBusinessTag businessType={order.businessType} />
      ),
    },
    {
      title: '订单号',
      dataIndex: 'orderNo',
      width: 170,
      render: (_, order) => (
        <Typography.Text copyable={Boolean(order.orderNo)}>
          {order.orderNo || '-'}
        </Typography.Text>
      ),
    },
    { title: '客户名称', dataIndex: 'customerName', width: 170 },
    {
      title: '流转状态',
      width: 170,
      render: (_, order) => (
        <>
          <Tag>{orderFlowStatusText(order.flowStatus, order.businessType)}</Tag>
          {order.terminationStatus && order.terminationStatus !== 'ACTIVE' && (
            <Tag color="red">
              {orderTerminationStatusText(order.terminationStatus)}
            </Tag>
          )}
        </>
      ),
    },
    {
      title: '下单日期',
      width: 112,
      render: (_, order) =>
        formatDate(order.orderDate || order.createdAt, 'date'),
    },
    {
      title: '操作',
      width: 100,
      align: 'right',
      render: (_, order) => (
        <OrderDetailsButton order={order} onOpen={onClose} />
      ),
    },
  ];
  return (
    <WorkbenchListModal
      title="我的全部协作订单"
      rowKey="orderId"
      columns={columns}
      onClose={onClose}
      request={async (params) =>
        unwrapPage(
          ensureListResponse(
            await workbenchServiceListMyRecentOrders(params),
            '协作订单加载失败',
          ),
        )
      }
    />
  );
}
