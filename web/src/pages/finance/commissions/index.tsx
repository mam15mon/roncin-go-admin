import { PageContainer } from '@ant-design/pro-components';
import { Button, Space, Tabs } from 'antd';
import { useState } from 'react';
import { useAccess } from '@/app/access';
import CommissionApplicationsPanel from './components/CommissionApplicationsPanel';
import CommissionManualAdjustments from './components/CommissionManualAdjustments';
import CommissionRulesModal from './components/CommissionRulesModal';

/** 月度申请是提成结算单，方案维护保持独立入口。 */
export default function Commissions() {
  const access = useAccess();
  const [rulesOpen, setRulesOpen] = useState(false);
  return (
    <PageContainer
      title="提成管理"
      extra={
        <Space>
          {access.canConfigureFinanceCommissions && (
            <Button onClick={() => setRulesOpen(true)}>提成方案</Button>
          )}
        </Space>
      }
    >
      <Tabs
        items={[
          {
            key: 'applications',
            label: '月度申请',
            children: <CommissionApplicationsPanel />,
          },
          {
            key: 'manual',
            label: '手工奖惩',
            children: <CommissionManualAdjustments />,
          },
        ]}
      />
      <CommissionRulesModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        canManage={access.canConfigureFinanceCommissions}
      />
    </PageContainer>
  );
}
