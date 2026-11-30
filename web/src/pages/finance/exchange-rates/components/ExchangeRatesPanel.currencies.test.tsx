import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CURRENCY_QUERY_PREFIX } from '@/features/master-data/currencies';
import { ExchangeRatesPanel, rateRule } from './ExchangeRatesPanel';

const api = vi.hoisted(() => ({ currencies: vi.fn(), rates: vi.fn() }));
vi.mock('@/app/access', () => ({ useAccess: () => ({}) }));
vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListCurrencies: api.currencies,
}));
vi.mock('@/services/roncin/exchangeRateService', () => ({
  exchangeRateServiceListExchangeRateSettings: api.rates,
  exchangeRateServiceCreateExchangeRateSetting: vi.fn(),
  exchangeRateServiceDisableExchangeRateSetting: vi.fn(),
  exchangeRateServiceUpdateExchangeRateSetting: vi.fn(),
}));
vi.mock('@/components/ui/column-settings', () => ({
  useColumnSettings: ({ columns }: { columns: unknown[] }) => ({
    columns,
    entry: null,
  }),
}));
vi.mock('./ExchangeRateImportModal', () => ({
  ExchangeRateImportModal: () => null,
}));
vi.mock('./ExchangeRateSyncModal', () => ({
  ExchangeRateSyncModal: () => null,
}));
vi.mock('@/components/ui', () => ({
  GuardedModalForm: () => null,
  ProFormSearchableSelect: () => null,
  AsyncPopconfirm: () => null,
  ResponsiveProTable: ({
    columns,
    request,
  }: {
    columns: Array<{
      dataIndex?: string;
      render?: (value: unknown, row: API.ExchangeRateSetting) => ReactNode;
    }>;
    request: (params: {
      current: number;
      pageSize: number;
    }) => Promise<unknown>;
  }) => (
    <>
      <output aria-label="汇率币种名称">
        {columns
          .find((column) => column.dataIndex === 'fromCurrency')
          ?.render?.(undefined, { fromCurrency: 'USD', toCurrency: 'CNY' })}
      </output>
      <output aria-label="汇率生效周">
        {columns
          .find((column) => column.dataIndex === 'effectiveFrom')
          ?.render?.(undefined, {
            effectiveFrom: '2026-11-29T16:00:00Z',
            effectiveTo: '2026-12-06T15:59:59Z',
          })}
      </output>
      <button
        type="button"
        onClick={() => void request({ current: 2, pageSize: 20 })}
      >
        刷新汇率表
      </button>
    </>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  api.currencies.mockResolvedValue({
    success: true,
    data: [
      { code: 'USD', name: '美元', enabled: true },
      { code: 'CNY', name: '人民币', enabled: true },
    ],
  });
  api.rates.mockResolvedValue({ success: true, baseCurrency: 'CNY' });
});

it('币种缓存失效更新汇率名称，表格刷新不再借用本地货币快照', async () => {
  const { queryClient } = renderWithClient(
    <App>
      <ExchangeRatesPanel />
    </App>,
  );
  expect(screen.getByLabelText('汇率生效周')).toHaveTextContent(
    '2026-11-30 ~ 2026-12-06',
  );
  await waitFor(() =>
    expect(screen.getByLabelText('汇率币种名称')).toHaveTextContent(
      'USD (美元) → CNY (人民币)',
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '刷新汇率表' }));
  await waitFor(() =>
    expect(api.rates).toHaveBeenCalledWith({ page: 2, pageSize: 20 }),
  );
  expect(api.currencies).toHaveBeenCalledOnce();
  api.currencies.mockResolvedValue({
    success: true,
    data: [
      { code: 'USD', name: '美元更新', enabled: true },
      { code: 'CNY', name: '人民币', enabled: true },
    ],
  });
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: CURRENCY_QUERY_PREFIX });
  });
  await waitFor(() =>
    expect(screen.getByLabelText('汇率币种名称')).toHaveTextContent(
      'USD (美元更新) → CNY (人民币)',
    ),
  );
  expect(api.rates).toHaveBeenCalledOnce();
});

it('新建与编辑校验拒绝显式零、负数及过长精度，空基准价仍允许推导', async () => {
  const validate = rateRule('基准汇率', false);
  for (const value of ['0', '0.0000', '-1', '7.12345']) {
    await expect(validate(undefined, value)).rejects.toThrow(
      '基准汇率必须大于 0',
    );
  }
  await expect(validate(undefined, '')).resolves.toBeUndefined();
  await expect(validate(undefined, '7.1234')).resolves.toBeUndefined();
  await expect(rateRule('应收汇率', true)(undefined, '')).rejects.toThrow(
    '请输入应收汇率',
  );
});
