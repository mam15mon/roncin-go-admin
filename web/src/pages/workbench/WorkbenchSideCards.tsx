import { Button } from 'antd';
import { useAccess } from '@/app/access';
import { SectionCard } from '@/components/ui';
import { businessTypeMeta, statusText } from '@/constants/statusMeta';
import { ORDER_BUSINESS_ROUTES } from '@/features/orders/navigation';
import { history } from '@/router/history';

export function QuickEntriesCard() {
  const access = useAccess();
  const groups = [
    {
      name: '订单',
      entries: Object.entries(ORDER_BUSINESS_ROUTES).map(([type, kind]) => ({
        visible: access.canOrder(Number(type), 'read'),
        title: `${statusText(businessTypeMeta, Number(type))}订单`,
        path: `/orders/${kind}`,
      })),
    },
    {
      name: '财务',
      entries: [
        {
          visible: access.canReadFinanceFees,
          title: '费用明细',
          path: '/finance/fees',
        },
        {
          visible: access.canReadFinanceBills,
          title: '账单管理',
          path: '/finance/bills',
        },
        {
          visible: access.canReadFinanceInvoices,
          title: '开票记录',
          path: '/finance/invoices',
        },
        {
          visible: access.canReadFinanceCashflows,
          title: '收付管理',
          path: '/finance/cashflows',
        },
        {
          visible: access.canReadFinanceVerifications,
          title: '核销管理',
          path: '/finance/verifications',
        },
        {
          visible: access.canReadFinanceNettings,
          title: '对冲管理',
          path: '/finance/nettings',
        },
        {
          visible: access.canReadFinanceCommissions,
          title: '提成台账',
          path: '/finance/commissions',
        },
        {
          visible: access.canReadFinanceReports,
          title: '财务报表',
          path: '/finance/reports',
        },
        {
          visible: access.canReadExchangeRates,
          title: '汇率管理',
          path: '/finance/exchange-rates',
        },
      ],
    },
    {
      name: '资料',
      entries: [
        {
          visible: access.canReadPartners,
          title: '客户管理',
          path: '/partners/customers',
        },
        {
          visible: access.canReadMasterData,
          title: '主数据',
          path: '/master-data',
        },
      ],
    },
  ]
    .map(({ name, entries }) => ({
      name,
      entries: entries.filter(({ visible }) => visible),
    }))
    .filter(({ entries }) => entries.length > 0);

  return (
    <div data-testid="quick-entries-card">
      <SectionCard title="常用入口">
        {groups.length === 0 ? (
          <p className="workbench-empty-line">当前账号暂无已授权的业务入口</p>
        ) : (
          <div className="workbench-entry-groups">
            {groups.map(({ name, entries }) => (
              <div key={name} className="workbench-entry-group">
                <span className="workbench-secondary">{name}</span>
                <div className="workbench-entry-buttons">
                  {entries.map(({ path, title }) => (
                    <Button
                      key={path}
                      size="small"
                      onClick={() => history.push(path)}
                    >
                      {title}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
