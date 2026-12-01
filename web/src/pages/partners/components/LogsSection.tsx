import { useState } from 'react';
import { SectionCard } from '@/components/ui';
import AuditLogSection from './AuditLogSection';

type LogsSectionProps = {
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  partnerId: string;
  roleLabel: string;
};

/** 操作记录分节：依赖已保存档案与读权限 */
export default function LogsSection({
  collapsed,
  onCollapseChange,
  partnerId,
  roleLabel,
}: LogsSectionProps) {
  const [total, setTotal] = useState<number>();

  return (
    <SectionCard
      key="logs"
      id="section-logs"
      sectionKey="logs"
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          操作记录
          {total !== undefined && (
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
              {total}
            </span>
          )}
        </span>
      }
      collapsible
      collapsed={collapsed}
      onCollapseChange={onCollapseChange}
    >
      <AuditLogSection
        partnerId={partnerId}
        roleLabel={roleLabel}
        onTotalChange={setTotal}
      />
    </SectionCard>
  );
}
