import { DownOutlined, SwapOutlined } from '@ant-design/icons';
import { Button, Dropdown, type MenuProps, Space } from 'antd';
import React from 'react';

export function OrderFeeBatchToolbar({
  selectedCount,
  disabled,
  onEditSettlementParty,
}: {
  selectedCount: number;
  disabled: boolean;
  onEditSettlementParty: () => void;
}) {
  const items: MenuProps['items'] = [
    {
      key: 'settlementParty',
      icon: <SwapOutlined />,
      label: '批量改结算单位',
      onClick: onEditSettlementParty,
    },
  ];

  return (
    <Dropdown menu={{ items }} disabled={disabled} trigger={['click']}>
      <Button disabled={disabled}>
        <Space size={4}>
          <span>批量操作</span>
          {selectedCount > 0 && <span>({selectedCount})</span>}
          <DownOutlined style={{ fontSize: 10 }} />
        </Space>
      </Button>
    </Dropdown>
  );
}
