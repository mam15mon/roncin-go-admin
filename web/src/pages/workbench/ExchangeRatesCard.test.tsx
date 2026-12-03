import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import ExchangeRatesCard from './ExchangeRatesCard';

const { request, push } = vi.hoisted(() => ({
  request: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/services/roncin/exchangeRateService', () => ({
  exchangeRateServiceListExchangeRateSettings: request,
}));
vi.mock('@/router/history', () => ({ history: { push } }));

const user: API.CurrentUser = {
  currentOrganization: {
    id: 'company-1',
    kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
  },
  permissionCapabilities: [
    { key: 'system.finance.exchange_rate.read', dataScope: 'organization' },
  ],
};

beforeEach(() => vi.setSystemTime(new Date('2026-12-03T08:00:00Z')));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('仅显示当前生效汇率，按外币保留最新记录和实际精度', async () => {
  const base = {
    isActive: true,
    fromCurrency: 'USD',
    toCurrency: 'CNY',
    effectiveFrom: '2026-11-30T00:00:00+08:00',
    effectiveTo: '2026-12-06T23:59:59+08:00',
  };
  request.mockResolvedValue({
    success: true,
    data: [
      { ...base, arRate: '6.18', updatedAt: '2026-11-30T01:00:00+08:00' },
      {
        ...base,
        arRate: '6.71830000',
        apRate: '6.73125000',
        updatedAt: '2026-12-01T01:00:00+08:00',
      },
      { ...base, fromCurrency: 'GBP', isActive: false },
      {
        ...base,
        fromCurrency: 'JPY',
        effectiveTo: '2026-11-29T23:59:59+08:00',
      },
      {
        ...base,
        fromCurrency: 'AUD',
        effectiveFrom: '2026-12-04T00:00:00+08:00',
      },
      {
        ...base,
        fromCurrency: 'EUR',
        effectiveTo: '2026-12-03T16:00:00+08:00',
        arRate: '7.2',
      },
    ],
  });
  renderWithApp(<ExchangeRatesCard organizationId="company-1" />, { user });
  expect(await screen.findByText('应收 6.7183')).toBeVisible();
  expect(screen.getByText('应付 6.73125')).toBeVisible();
  expect(screen.getByText('EUR → CNY')).toBeVisible();
  expect(screen.queryByText(/6\.18|GBP|JPY|AUD/)).toBeNull();
  expect(request).toHaveBeenCalledWith({ page: 1, pageSize: 50 });
});

it('没有生效汇率时提示并可跳转汇率管理', async () => {
  request.mockResolvedValue({ success: true });
  renderWithApp(<ExchangeRatesCard organizationId="company-1" />, { user });
  expect(await screen.findByText('本周尚未配置生效汇率')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '汇率管理' }));
  expect(push).toHaveBeenCalledWith('/finance/exchange-rates');
});
