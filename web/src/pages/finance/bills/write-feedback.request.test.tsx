import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AxiosAdapter } from 'axios';
import { beforeEach, expect, it, vi } from 'vitest';
import FinanceBillsPage from './index';

const { transport, notify, reload } = vi.hoisted(() => ({
  transport: vi.fn<AxiosAdapter>(),
  notify: vi.fn(),
  reload: vi.fn(),
}));
vi.mock('axios', async (original) => {
  const actual = await original<typeof import('axios')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: (config: Parameters<typeof actual.default.create>[0]) =>
        actual.default.create({ ...config, adapter: transport }),
    },
  };
});
vi.mock('@sentry/react', () => ({ captureException: vi.fn() }));
vi.mock('@/utils/appFeedback', () => ({
  showErrorMessage: notify,
  showErrorNotification: notify,
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({ canOperateOrganization: () => true }),
}));
vi.mock('@/features/master-data/currencies', () => ({
  currencyOptionsQueryOptions: () => ({
    queryKey: ['master-data', 'currency-options'],
    queryFn: async () => [
      { label: 'CNY - 人民币', value: 'CNY' },
      { label: 'USD - 美元', value: 'USD' },
    ],
  }),
  getCurrencyOptions: vi.fn().mockResolvedValue([]),
  fetchCurrencyOptions: vi.fn().mockResolvedValue([]),
}));
vi.mock('./components/billColumns', () => ({
  getFinanceBillColumns: (props: {
    onDeleteBill: (bill: API.FinanceBill) => void;
  }) => [
    {
      valueType: 'option',
      render: () => (
        <button
          type="button"
          onClick={() => props.onDeleteBill({ id: 'n-1', version: '2' })}
        >
          删除
        </button>
      ),
    },
  ],
}));
vi.mock('@/components/ui', async (original) => {
  const actual = await original<typeof import('@/components/ui')>();
  return {
    ...actual,
    SearchFilterTemplate: () => null,
    FinanceLedgerTemplate: (props: {
      actionRef: { current: unknown };
      columns: { valueType?: string; render?: () => React.ReactNode }[];
    }) => {
      props.actionRef.current = { reload };
      return (
        <>
          {props.columns
            .find((item) => item.valueType === 'option')
            ?.render?.()}
        </>
      );
    },
  };
});
beforeEach(() => vi.clearAllMocks());
it('账单删除真实409后保持确认框且不刷新，重试成功才关闭', async () => {
  let attempts = 0;
  transport.mockImplementation(async (config) => {
    if (config.method !== 'get') {
      attempts++;
      if (attempts === 1)
        throw {
          config,
          response: { status: 409, data: { message: '账单版本冲突' } },
        };
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { success: true, releasedFeeCount: 3 },
      };
    }
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: {
        success: true,
        data: config.url?.endsWith('/bills/n-1')
          ? {
              id: 'n-1',
              version: '3',
              billNo: 'B-001',
              organizationName: '公司甲',
              lines: [
                { orderId: 'order-a', orderNo: 'SE-A', active: true },
                { orderId: 'order-a', orderNo: 'SE-A', active: true },
                { orderId: 'order-b', orderNo: 'SE-B', active: true },
              ],
            }
          : [],
      },
    };
  });
  renderWithApp(<FinanceBillsPage />);
  fireEvent.click(screen.getByText('删除'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('确认删除账单 B-001？');
  expect(dialog).toHaveTextContent('涉及 2 个订单的 3 笔费用（SE-A、SE-B）');
  const confirmButton = () =>
    within(screen.getByRole('dialog')).getByRole('button', {
      name: /删\s*除/,
    });
  fireEvent.click(confirmButton());
  await waitFor(() => expect(attempts).toBe(1));
  await waitFor(() =>
    expect(confirmButton()).not.toHaveClass('ant-btn-loading'),
  );
  expect(reload).not.toHaveBeenCalled();
  expect(screen.queryByText(/账单已删除/)).not.toBeInTheDocument();
  fireEvent.click(confirmButton());
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(
    await screen.findByText('账单已删除，3 笔费用已释放，可重新建单'),
  ).toBeInTheDocument();
  expect(notify).toHaveBeenCalledOnce();
  const deleteRequests = transport.mock.calls
    .map(([config]) => config)
    .filter((config) => config.method !== 'get');
  expect(deleteRequests).toHaveLength(2);
  expect(
    deleteRequests.every(
      (config) =>
        config.method === 'delete' && config.params?.expectedVersion === '3',
    ),
  ).toBe(true);
});

it('未完整读取账单影响范围时不打开删除确认，也不发起删除', async () => {
  transport.mockImplementation(async (config) => ({
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data: { success: true, data: [] },
  }));
  renderWithApp(<FinanceBillsPage />);
  fireEvent.click(screen.getByText('删除'));
  expect(
    await screen.findByText('账单明细未完整加载，请刷新后重试'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(
    transport.mock.calls.every(([config]) => config.method === 'get'),
  ).toBe(true);
});

it('账单只有历史失效费用时不打开删除确认', async () => {
  transport.mockImplementation(async (config) => ({
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data: {
      success: true,
      data: config.url?.endsWith('/bills/n-1')
        ? {
            id: 'n-1',
            version: '3',
            lines: [{ orderId: 'order-a', active: false }],
          }
        : [],
    },
  }));
  renderWithApp(<FinanceBillsPage />);
  fireEvent.click(screen.getByText('删除'));
  expect(
    await screen.findByText('账单没有可释放的有效费用，请刷新后重试'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(
    transport.mock.calls.every(([config]) => config.method === 'get'),
  ).toBe(true);
});
