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

function ReportMetric({
  label,
  currency,
  value,
  tone,
}: {
  label: string;
  currency?: string;
  value?: string;
  tone?: 'warning' | 'danger';
}) {
  return (
    <div className="workbench-report-metric">
      <dt>
        {label}
        {currency && (
          <span className="workbench-report-currency"> {currency}</span>
        )}
      </dt>
      <dd className={tone ? `workbench-${tone}` : undefined}>
        {formatAmount(value ?? '0')}
      </dd>
    </div>
  );
}

function ProfitSummary({ report }: { report: API.ListProfitReportResponse }) {
  return (
    <>
      <div className="workbench-report-heading">
        <h3>本月利润</h3>
        <span className="workbench-secondary">
          已统计 {report.orderCount ?? '0'} 票
          {Number(report.undatedOrderCount ?? 0) > 0 && (
            <> · {report.undatedOrderCount} 票缺少业务日期，未纳入统计</>
          )}
        </span>
      </div>
      {report.totals?.length ? (
        report.totals.map((amount) => (
          <dl
            className="workbench-report-grid workbench-profit-grid"
            key={amount.baseCurrency}
          >
            <ReportMetric
              label="本月应收"
              currency={amount.baseCurrency}
              value={amount.receivableAmount}
            />
            <ReportMetric
              label="本月应付"
              currency={amount.baseCurrency}
              value={amount.payableAmount}
            />
            <ReportMetric
              label="本月毛利"
              currency={amount.baseCurrency}
              value={amount.profitAmount}
              tone={
                new Decimal(amount.profitAmount ?? '0').isNegative()
                  ? 'danger'
                  : undefined
              }
            />
          </dl>
        ))
      ) : (
        <p className="workbench-empty-line">本月暂无利润数据</p>
      )}
    </>
  );
}

function AgingSummary({ totals }: { totals?: API.AgingReportBucketAmount[] }) {
  const amounts =
    totals?.map((amount) => ({
      amount,
      overdue: Decimal.sum(
        ...AGING_BUCKETS.slice(1).map(([key]) => amount[key] ?? '0'),
      ),
    })) ?? [];
  return (
    <>
      <div className="workbench-report-heading">
        <h3>当前应收账龄</h3>
        <div className="workbench-aging-overdue">
          {amounts.map(({ amount, overdue }) => (
            <span
              key={amount.currency}
              className={
                overdue.gt(0) ? 'workbench-warning' : 'workbench-secondary'
              }
            >
              逾期合计 {formatAmount(overdue.toFixed())} {amount.currency}
            </span>
          ))}
        </div>
      </div>
      {amounts.length === 0 ? (
        <p className="workbench-empty-line">当前暂无应收账龄数据</p>
      ) : (
        amounts.map(({ amount }) => (
          <dl
            className="workbench-report-grid workbench-aging-grid"
            key={amount.currency}
            aria-label={amount.currency}
          >
            {AGING_BUCKETS.map(([key, label]) => {
              const value = amount[key];
              const isOverdue =
                key !== 'notDue' && !new Decimal(value ?? '0').isZero();
              return (
                <ReportMetric
                  key={key}
                  label={label}
                  value={value}
                  tone={
                    isOverdue
                      ? key === 'over90'
                        ? 'danger'
                        : 'warning'
                      : undefined
                  }
                />
              );
            })}
          </dl>
        ))
      )}
    </>
  );
}

function ReportStatus({
  title,
  error,
  children,
}: {
  title: string;
  error: boolean;
  children: string;
}) {
  return (
    <>
      <div className="workbench-report-heading">
        <h3>{title}</h3>
      </div>
      <Text type={error ? 'danger' : 'secondary'}>{children}</Text>
    </>
  );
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
      title="本月经营概览"
      extra={
        <Space wrap size={[2, 3]}>
          {REPORT_LINKS.map(([route, label]) => (
            <Button
              key={route}
              className="workbench-report-link"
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
      <div className="workbench-report">
        <section className="workbench-report-section">
          {profit.data && !profit.isError ? (
            <ProfitSummary report={profit.data} />
          ) : (
            <ReportStatus title="本月利润" error={profit.isError}>
              {profit.isError ? '本月利润加载失败' : '正在加载本月利润…'}
            </ReportStatus>
          )}
        </section>
        <section className="workbench-report-section">
          {aging.data && !aging.isError ? (
            <AgingSummary totals={aging.data.baseTotals} />
          ) : (
            <ReportStatus title="当前应收账龄" error={aging.isError}>
              {aging.isError ? '应收账龄加载失败' : '正在加载应收账龄…'}
            </ReportStatus>
          )}
        </section>
      </div>
    </SectionCard>
  );
}
