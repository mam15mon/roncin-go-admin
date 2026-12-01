import { PlusOutlined } from '@ant-design/icons';
import { Button, Space } from 'antd';
import React, { useRef, useState } from 'react';
import { SectionCard } from '@/components/ui';
import AccountsPanel from './secondary/AccountsPanel';

type AccountsSectionProps = {
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  partner: API.Partner | undefined;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
};

/** 账户信息分节：依赖已保存档案与读权限，新建模式不展示 */
export default function AccountsSection({
  collapsed,
  onCollapseChange,
  partner,
  canRead,
  canCreate,
  canUpdate,
}: AccountsSectionProps) {
  const [count, setCount] = useState<number>();
  const createTriggerRef = useRef<(() => void) | undefined>(undefined);

  return (
    <SectionCard
      key="accounts"
      id="section-accounts"
      sectionKey="accounts"
      title={
        <Space size={8} align="center">
          <span>账户信息</span>
          {count !== undefined && (
            <span
              style={{
                backgroundColor: '#f1f5f9',
                color: '#475569',
                fontSize: 11,
                lineHeight: '18px',
                borderRadius: 10,
                padding: '0 7px',
                fontWeight: 500,
              }}
            >
              {count}
            </span>
          )}
        </Space>
      }
      extra={
        canCreate && (
          <Button
            type="primary"
            size="small"
            icon={<PlusOutlined />}
            onClick={() => createTriggerRef.current?.()}
          >
            新增结算账户
          </Button>
        )
      }
      collapsible
      collapsed={collapsed}
      onCollapseChange={onCollapseChange}
    >
      <AccountsPanel
        partner={partner}
        canRead={canRead}
        canCreate={canCreate}
        canUpdate={canUpdate}
        embedded
        onTotalChange={setCount}
        createTriggerRef={createTriggerRef}
      />
    </SectionCard>
  );
}
