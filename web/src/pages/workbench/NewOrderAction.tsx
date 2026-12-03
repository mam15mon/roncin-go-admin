import { DownOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Dropdown } from 'antd';
import { useAccess } from '@/app/access';
import { businessTypeMeta, statusText } from '@/constants/statusMeta';
import { ORDER_BUSINESS_ROUTES } from '@/features/orders/navigation';
import { history } from '@/router/history';

export default function NewOrderAction() {
  const access = useAccess();
  const items = Object.entries(ORDER_BUSINESS_ROUTES)
    .filter(([type]) => access.canOrder(Number(type), 'create'))
    .map(([type, kind]) => ({
      key: `/orders/${kind}/new`,
      label: `新建${statusText(businessTypeMeta, Number(type))}订单`,
    }));
  if (items.length === 0) return null;
  if (items.length === 1) {
    const [item] = items;
    return (
      <Button
        type="primary"
        icon={<PlusOutlined aria-hidden="true" />}
        onClick={() => history.push(item.key)}
      >
        {item.label}
      </Button>
    );
  }
  return (
    <Dropdown
      trigger={['click']}
      menu={{ items, onClick: ({ key }) => history.push(key) }}
    >
      <Button type="primary" icon={<PlusOutlined aria-hidden="true" />}>
        新建订单 <DownOutlined aria-hidden="true" />
      </Button>
    </Dropdown>
  );
}
