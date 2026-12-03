import { Button, Tag } from 'antd';
import { history } from '@/router/history';
import { workbenchOrderPath } from './display';

export function WorkbenchBusinessTag({
  businessType,
}: {
  businessType?: string;
}) {
  const colors: Record<string, string> = {
    SE: 'blue',
    SI: 'cyan',
    AE: 'geekblue',
    AI: 'purple',
  };
  return <Tag color={colors[businessType ?? '']}>{businessType || '-'}</Tag>;
}

export function OrderDetailsButton({
  order,
  onOpen,
}: {
  order: Pick<API.WorkbenchRecentOrder, 'businessType' | 'orderId'>;
  onOpen?: () => void;
}) {
  const path = workbenchOrderPath(order.businessType, order.orderId);
  return (
    <Button
      type="link"
      size="small"
      disabled={!path}
      onClick={() => {
        if (path) {
          onOpen?.();
          history.push(path);
        }
      }}
    >
      订单详情
    </Button>
  );
}
