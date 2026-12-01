import { Space } from 'antd';
import React, { useState } from 'react';
import { SectionCard } from '@/components/ui';
import ShippingPresetSection from './ShippingPresetSection';

type PresetsSectionProps = {
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  partnerId: string;
  roleLabel: string;
  canCreate: boolean | undefined;
  canUpdate: boolean | undefined;
  canEditShared: boolean | undefined;
};

/** 常用信息分节：依赖已保存档案与读权限，新建模式不展示 */
export default function PresetsSection({
  collapsed,
  onCollapseChange,
  partnerId,
  roleLabel,
  canCreate,
  canUpdate,
  canEditShared,
}: PresetsSectionProps) {
  const [count, setCount] = useState<number>();

  return (
    <SectionCard
      key="presets"
      id="section-presets"
      sectionKey="presets"
      title={
        <Space size={8} align="center">
          <span>常用信息</span>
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
      collapsible
      collapsed={collapsed}
      onCollapseChange={onCollapseChange}
    >
      <ShippingPresetSection
        partnerId={partnerId}
        roleLabel={roleLabel}
        canCreate={canCreate}
        canUpdate={canUpdate}
        onTotalChange={setCount}
        canEditShared={canEditShared}
      />
    </SectionCard>
  );
}
