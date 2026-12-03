import { useQuery } from '@tanstack/react-query';
import { Button, Space, Typography } from 'antd';
import Decimal from 'decimal.js';
import { useAccess } from '@/app/access';
import { SectionCard } from '@/components/ui';
import { history } from '@/router/history';
import {
  financeReportServiceListAgingReport,
  financeReportServiceListProfitReport,
} from '@/services/roncin/financeReportService';
import { ensureListResponse } from '@/utils/api';
import { formatAmount } from '@/utils/format';

const { Text } = Typography;
const AGING_BUCKETS = [
  ['notDue', '未到期'],
  ['days130', '1–30天'],
  ['days3160', '31–60天'],
  ['days6190', '61–90天'],
  ['over90', '90天以上'],
] as const;
const REPORT_LINKS = [
  ['profit-analysis', '利润分析图'],
  ['profit', '利润报表'],
  ['aging', '账龄表'],
] as const;

function businessMonth() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const lastDay = new Date(
    Date.UTC(Number(year), Number(month), 0),
  ).getUTCDate();
  return {
    dateFrom: `${year}-${month}-01`,
    dateTo: `${year}-${month}-${lastDay}`,
  };
}

function ProfitSummary({ report }: { report: API.ListProfitReportResponse }) {
  return (
    <Space orientation="vertical" size={6}>
      <Text>
        本月已统计订单 <Text strong>{report.orderCount ?? '0'}</Text> 票
      </Text>
      {report.totals?.map((amount) => (
        <div className="workbench-amounts" key={amount.baseCurrency}>
          <Text strong>{amount.baseCurrency}</Text>
          <Text>应收 {formatAmount(amount.receivableAmount ?? '0')}</Text>
          <Text>应付 {formatAmount(amount.payableAmount ?? '0')}</Text>
          <Text strong>毛利 {formatAmount(amount.profitAmount ?? '0')}</Text>
        </div>
      ))}
      {Number(report.undatedOrderCount ?? 0) > 0 && (
        <Text type="secondary">
          另有 {report.undatedOrderCount} 票缺少业务日期，未纳入本月统计。
        </Text>
      )}
    </Space>
  );
}

function AgingSummary({ totals }: { totals?: API.AgingReportBucketAmount[] }) {
  if (!totals?.length)
    return <Text type="secondary">当前暂无应收账龄数据</Text>;
  return totals.map((amount) => {
    const overdue = Decimal.sum(
      ...AGING_BUCKETS.slice(1).map(([key]) => amount[key] ?? '0'),
    );
    return (
      <div className="workbench-amounts" key={amount.currency}>
        <Text strong>{amount.currency}</Text>
        {AGING_BUCKETS.map(([key, label]) => (
          <Text key={key}>
            {label} {formatAmount(amount[key] ?? '0')}
          </Text>
        ))}
        <Text
          strong
          className={overdue.gt(0) ? 'workbench-warning' : undefined}
        >
          逾期合计 {formatAmount(overdue.toFixed())}
        </Text>
      </div>
    );
  });
}

export default function BusinessPulseCard({
  organizationId,
}: {
  organizationId?: string;
}) {
  const access = useAccess();
  const enabled =
    access.canOperateBusiness &&
    access.canReadFinanceReports &&
    Boolean(organizationId);
  const { dateFrom, dateTo } = businessMonth();
  const profit = useQuery({
    queryKey: ['workbench', organizationId, 'profit-report', dateFrom],
    enabled,
    queryFn: async () =>
      ensureListResponse(
        await financeReportServiceListProfitReport({
          organizationId,
          dateFrom,
          dateTo,
          page: 1,
          pageSize: 1,
        }),
        '本月利润加载失败',
      ),
    meta: { errorMessage: '本月利润加载失败' },
  });
  const aging = useQuery({
    queryKey: ['workbench', organizationId, 'aging-report'],
    enabled,
    queryFn: async () =>
      ensureListResponse(
        await financeReportServiceListAgingReport({
          organizationId,
          direction: 'RECEIVABLE',
          page: 1,
          pageSize: 1,
        }),
        '应收账龄加载失败',
      ),
    meta: { errorMessage: '应收账龄加载失败' },
  });
  if (!enabled) return null;
  return (
    <SectionCard
      title="管理层经营脉搏"
      extra={
        <Space wrap size={[4, 3]}>
          {REPORT_LINKS.map(([route, label]) => (
            <Button
              key={route}
              size="small"
              type="link"
              onClick={() => history.push(`/finance/reports/${route}`)}
            >
              {label}
            </Button>
          ))}
        </Space>
      }
    >
      <div className="workbench-columns">
        <div className="workbench-report">
          <Text strong>本月利润</Text>
          {profit.isError ? (
            <Text type="danger">本月利润加载失败</Text>
          ) : profit.data ? (
            <ProfitSummary report={profit.data} />
          ) : (
            <Text type="secondary">正在加载本月利润…</Text>
          )}
        </div>
        <div className="workbench-report">
          <Text strong>当前应收账龄</Text>
          {aging.isError ? (
            <Text type="danger">应收账龄加载失败</Text>
          ) : aging.data ? (
            <AgingSummary totals={aging.data.baseTotals} />
          ) : (
            <Text type="secondary">正在加载应收账龄…</Text>
          )}
        </div>
      </div>
    </SectionCard>
  );
}
