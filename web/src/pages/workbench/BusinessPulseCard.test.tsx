import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import BusinessPulseCard from './BusinessPulseCard';
import Workbench from './index';

const requests = vi.hoisted(() => ({
  profit: vi.fn(),
  aging: vi.fn(),
  rates: vi.fn(),
  overview: vi.fn(),
  receivables: vi.fn(),
}));
vi.mock('@/services/roncin/financeReportService', () => ({
  financeReportServiceListProfitReport: requests.profit,
  financeReportServiceListAgingReport: requests.aging,
}));

vi.mock('@/services/roncin/exchangeRateService', () => ({
  exchangeRateServiceListExchangeRateSettings: requests.rates,
}));
vi.mock('@/services/roncin/workbenchService', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/services/roncin/workbenchService')
  >()),
  workbenchServiceGetWorkbenchOverview: requests.overview,
  workbenchServiceListMyReceivables: requests.receivables,
}));

const user: API.CurrentUser = {
  currentOrganization: {
    id: 'company-1',
    kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
  },
};

beforeEach(() => vi.setSystemTime(new Date('2026-01-31T17:00:00Z')));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('公司工作区缺报表权限时不展示或请求', () => {
  renderWithApp(<BusinessPulseCard organizationId="company-1" />, { user });
  expect(screen.queryByText('本月经营概览')).toBeNull();
  expect(requests.profit).not.toHaveBeenCalled();
  expect(requests.aging).not.toHaveBeenCalled();
});

it('按上海业务月请求权威汇总，并在各本位币内计算逾期', async () => {
  requests.profit.mockResolvedValue({
    success: true,
    total: '17',
    orderCount: '12',
    undatedOrderCount: '2',
    totals: [
      {
        baseCurrency: 'CNY',
        receivableAmount: '2600.50',
        payableAmount: '1000',
        profitAmount: '1600.50',
      },
      {
        baseCurrency: 'USD',
        receivableAmount: '30',
        payableAmount: '20',
        profitAmount: '-10',
      },
    ],
  });
  requests.aging.mockResolvedValue({
    success: true,
    baseTotals: [
      {
        currency: 'CNY',
        notDue: '210',
        days130: '30',
        days3160: '10',
        days6190: '0',
        over90: '17.5',
        undated: '85',
      },
      { currency: 'USD', notDue: '10', days130: '1.55' },
    ],
  });
  renderWithApp(<BusinessPulseCard organizationId="company-1" />, {
    user: {
      ...user,
      permissionCapabilities: [
        { key: 'system.finance.report.read', dataScope: 'organization' },
      ],
    },
  });
  expect(await screen.findByText('2,600.50')).toBeVisible();
  expect(
    screen.getByText('已统计 12 票 · 2 票缺少业务日期，未纳入统计'),
  ).toBeVisible();
  const cnyProfit = screen.getByText('2,600.50').closest('dl');
  if (!cnyProfit) throw new Error('缺少本月利润网格');
  expect(within(cnyProfit).getAllByRole('term')).toHaveLength(3);
  expect(within(cnyProfit).getByText('本月应收')).toHaveTextContent(
    '本月应收 CNY',
  );
  expect(within(cnyProfit).getByText('1,000.00')).toBeVisible();
  expect(within(cnyProfit).getByText('1,600.50')).toBeVisible();
  expect(screen.getByText('-10.00')).toHaveClass('workbench-danger');
  expect(await screen.findByText('逾期合计 57.50 CNY')).toHaveClass(
    'workbench-warning',
  );
  expect(screen.getByText('逾期合计 1.55 USD')).toBeVisible();
  const cnyAging = screen.getByText('210.00').closest('dl');
  if (!cnyAging) throw new Error('缺少应收账龄网格');
  expect(within(cnyAging).getAllByRole('term')).toHaveLength(5);
  expect(within(cnyAging).getByText('未到期')).toBeVisible();
  expect(within(cnyAging).getByText('17.50')).toHaveClass('workbench-danger');
  expect(within(cnyAging).getByText('0.00')).not.toHaveClass(
    'workbench-warning',
  );
  expect(requests.profit).toHaveBeenCalledWith({
    organizationId: 'company-1',
    dateFrom: '2026-02-01',
    dateTo: '2026-02-28',
    page: 1,
    pageSize: 1,
  });
  expect(requests.aging).toHaveBeenCalledWith({
    organizationId: 'company-1',
    direction: 'RECEIVABLE',
    page: 1,
    pageSize: 1,
  });
});

it('页头刷新同时重查概览、待回款、汇率及经营报表', async () => {
  requests.overview.mockResolvedValue({
    success: true,
    data: { hasCommissionEligibility: false },
  });
  for (const request of [
    requests.receivables,
    requests.rates,
    requests.profit,
    requests.aging,
  ]) {
    request.mockResolvedValue({ success: true });
  }
  renderWithApp(<Workbench />, {
    user: {
      ...user,
      permissionCapabilities: [
        { key: 'system.finance.report.read', dataScope: 'organization' },
        { key: 'system.finance.exchange_rate.read', dataScope: 'organization' },
      ],
    },
  });
  await screen.findByText('本周尚未配置生效汇率');
  const refresh = screen.getByRole('button', { name: '刷新' });
  await screen.findByText('当前暂无应收账龄数据');
  fireEvent.click(refresh);
  await waitFor(() => {
    for (const request of Object.values(requests)) {
      expect(request).toHaveBeenCalledTimes(2);
    }
  });
});
