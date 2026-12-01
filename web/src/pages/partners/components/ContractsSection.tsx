import { PlusOutlined } from '@ant-design/icons';
import { Button, Space } from 'antd';
import React, { useRef, useState } from 'react';
import { SectionCard } from '@/components/ui';
import ContractCardList from './ContractCardList';

type ContractsSectionProps = {
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  partnerId: string;
  roleLabel: string;
  canCreate: boolean | undefined;
  canUpdate: boolean | undefined;
};

/** 合同管理分节：依赖已保存档案与读权限，新建模式不展示 */
export default function ContractsSection({
  collapsed,
  onCollapseChange,
  partnerId,
  roleLabel,
  canCreate,
  canUpdate,
}: ContractsSectionProps) {
  const [count, setCount] = useState<number>();
  const createTriggerRef = useRef<(() => void) | undefined>(undefined);

  return (
    <SectionCard
      key="contracts"
      id="section-contracts"
      sectionKey="contracts"
      title={
        <Space size={8} align="center">
          <span>合同管理</span>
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
            添加合同
          </Button>
        )
      }
      collapsible
      collapsed={collapsed}
      onCollapseChange={onCollapseChange}
    >
      <ContractCardList
        partnerId={partnerId}
        roleLabel={roleLabel}
        canCreate={canCreate}
        canUpdate={canUpdate}
        onTotalChange={setCount}
        createTriggerRef={createTriggerRef}
        hideHeaderAction
      />
    </SectionCard>
  );
}
