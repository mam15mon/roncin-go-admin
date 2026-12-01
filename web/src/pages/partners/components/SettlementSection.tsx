import { Alert, Form } from 'antd';
import { SectionCard } from '@/components/ui';
import PaymentTermsFields from './PaymentTermsFields';

type SettlementSectionProps = {
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  baseCurrency?: string;
  requireCreditLimit?: boolean;
  disabled?: boolean;
};

export function CasualSettlementNotice() {
  return (
    <Alert
      type="info"
      showIcon
      style={{ marginBottom: 12 }}
      title="当前客户为散客：应收建账默认按现结（0 天）处理且不启用信用额度管控；以下收款约定将在转为正式客户后生效。"
    />
  );
}

export default function SettlementSection({
  collapsed,
  onCollapseChange,
  ...fieldProps
}: SettlementSectionProps) {
  const isCasual = Form.useWatch('isCasual');

  return (
    <SectionCard
      id="section-settlement"
      sectionKey="settlement"
      title="收款约定"
      collapsible
      collapsed={collapsed}
      onCollapseChange={onCollapseChange}
    >
      {Boolean(isCasual) && <CasualSettlementNotice />}
      <PaymentTermsFields {...fieldProps} layout="inline" />
    </SectionCard>
  );
}
