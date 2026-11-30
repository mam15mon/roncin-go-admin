import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { history } from '@/router/history';
import FinanceFeeDetailPage from './detail';

const api = vi.hoisted(() => ({
  ledger: vi.fn(),
  review: vi.fn(),
  adjust: vi.fn(),
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceGetFeeLedgerOrderDetail: api.ledger,
}));
vi.mock('@/services/roncin/orderFeeService', () => ({
  orderFeeServiceGetOrderFeeReview: api.review,
  orderFeeServiceAdjustOrderFeeFinanceTerms: api.adjust,
}));
vi.mock('@/features/orders/fee-correction', () => ({
  FeeCorrectionSection: () => null,
}));
vi.mock('@/router/history', async (original) => ({
  ...(await original<typeof import('@/router/history')>()),
  history: {
    location: { pathname: '/finance/fees/detail/order-id' },
    push: vi.fn(),
  },
}));
vi.mock('react-router', async (original) => ({
  ...(await original<typeof import('react-router')>()),
  useParams: () => ({ orderId: 'order-id' }),
}));

const exchange = 'system.finance.order_fee.exchange_rate.override';
const tax = 'system.finance.order_fee.tax_rate.edit';
const fee = {
  id: 'fee-1',
  version: '7',
  direction: 1,
  feeName: '海运费',
  currency: 'USD',
  baseCurrency: 'CNY',
  exchangeRate: '7.00000000',
  unitPrice: '100.0000',
  quantity: '1.0000',
  totalAmount: '100.00000000',
  taxRate: '6.00',
  exchangeRateSource: 'MANUAL',
} satisfies API.OrderFee;

function renderDetail(...permissions: string[]) {
  return renderWithApp(<FinanceFeeDetailPage />, {
    motion: false,
    user: {
      id: 'finance-user',
      currentOrganization: { id: 'company', kind: 2 },
      permissionCapabilities: ['system.finance.fee.read', ...permissions].map(
        (key) => ({ key, dataScope: 'organization' }),
      ),
    },
  });
}

async function openEditor() {
  fireEvent.click(
    await screen.findByRole('button', { name: '调整汇率 / 税率' }),
  );
  return within(await screen.findByRole('dialog'));
}

function review(fees = [fee] as API.OrderFee[], orderLocked?: boolean) {
  api.review.mockResolvedValue({
    success: true,
    data: {
      orderId: 'order-id',
      contentVersion: '11',
      fees,
      orderLocked,
    },
  });
}

describe('财务费用详情专权调整', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.ledger.mockResolvedValue({
      success: true,
      data: {
        orderId: 'order-id',
        organizationId: 'company',
        businessType: 'SE',
        fees: [
          {
            id: 'fee-1',
            baseCurrency: 'CNY',
            baseCurrencyAmount: '700',
            taxAmount: '5.66',
          },
        ],
      },
    });
    api.adjust.mockResolvedValue({ success: true, feeContentVersion: '12' });
    review();
  });

  it('只有财务读取和汇率专权时联动同方向同币种，刷新折本币数据', async () => {
    review([
      fee,
      { ...fee, id: 'fee-2', feeName: '港杂费', version: '8' },
      { ...fee, id: 'payable', feeName: '应付费用', direction: 2 },
    ]);
    api.ledger.mockResolvedValueOnce({
      success: true,
      data: {
        orderId: 'order-id',
        organizationId: 'company',
        businessType: 'SE',
        fees: [{ id: 'fee-1', baseCurrency: 'CNY', baseCurrencyAmount: '610' }],
      },
    });
    renderDetail(exchange);
    const editor = await openEditor();
    expect(
      screen.queryByRole('button', { name: '前往订单费用' }),
    ).not.toBeInTheDocument();
    fireEvent.change(
      await editor.findByRole('textbox', { name: '海运费汇率' }),
      { target: { value: '7.1234' } },
    );
    expect(editor.getByText('7.1234')).toBeVisible();
    expect(
      editor.queryByRole('textbox', { name: /税率/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(editor.getByRole('button', { name: '保存调整' }));
    await waitFor(() =>
      expect(api.adjust).toHaveBeenCalledWith(
        { orderId: 'order-id' },
        {
          orderId: 'order-id',
          rows: [
            {
              feeId: 'fee-1',
              expectedVersion: '7',
              exchangeRateOverride: '7.1234',
            },
            {
              feeId: 'fee-2',
              expectedVersion: '8',
              exchangeRateOverride: '7.1234',
            },
          ],
        },
        { skipErrorHandler: true },
      ),
    );
    expect(await screen.findByText('700.00 CNY')).toBeVisible();
  });

  it('只有单侧费用时禁止手填汇率，仍可恢复系统周汇率', async () => {
    renderDetail(exchange);
    const editor = await openEditor();
    const rate = await editor.findByRole('textbox', { name: '海运费汇率' });
    expect(rate).toBeDisabled();
    fireEvent.click(editor.getByRole('checkbox', { name: '恢复系统周汇率' }));
    fireEvent.click(editor.getByRole('button', { name: '保存调整' }));
    await waitFor(() =>
      expect(api.adjust).toHaveBeenCalledWith(
        { orderId: 'order-id' },
        {
          orderId: 'order-id',
          rows: [
            {
              feeId: 'fee-1',
              expectedVersion: '7',
              useSystemExchangeRate: true,
            },
          ],
        },
        { skipErrorHandler: true },
      ),
    );
  });

  it('应收和应付币种不一致时提示手填汇率条件，税率仍可保存', async () => {
    review([
      { ...fee, exchangeRateSource: 'SYSTEM' },
      { ...fee, id: 'payable', direction: 2, currency: 'EUR' },
    ]);
    renderDetail(exchange, tax);
    const editor = await openEditor();
    const usdRow = within(await editor.findByRole('row', { name: /USD/ }));
    expect(usdRow.queryByRole('textbox', { name: /汇率/ })).toBeNull();
    fireEvent.mouseEnter(usdRow.getByText(/系统周汇率/));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '订单应收与应付费用币种不一致或尚不完整，不能手工调整汇率',
    );
    fireEvent.change(usdRow.getByRole('textbox', { name: '海运费税率' }), {
      target: { value: '0' },
    });
    fireEvent.click(editor.getByRole('button', { name: '保存调整' }));
    await waitFor(() =>
      expect(api.adjust).toHaveBeenCalledWith(
        { orderId: 'order-id' },
        {
          orderId: 'order-id',
          rows: [{ feeId: 'fee-1', expectedVersion: '7', taxRate: '0' }],
        },
        { skipErrorHandler: true },
      ),
    );
  });

  it('只有税率专权时保存显式零，并保留本币与建账约束', async () => {
    review([
      { ...fee, currency: 'CNY', exchangeRate: '1' },
      { ...fee, id: 'billed', feeName: '已建账费用', hasActiveBill: true },
    ]);
    api.ledger.mockResolvedValueOnce({
      success: true,
      data: {
        orderId: 'order-id',
        organizationId: 'company',
        businessType: 'SE',
        fees: [{ id: 'fee-1', taxAmount: '5.66' }],
      },
    });
    api.ledger.mockResolvedValue({
      success: true,
      data: {
        orderId: 'order-id',
        organizationId: 'company',
        businessType: 'SE',
        fees: [{ id: 'fee-1', taxAmount: '0', taxRate: '0' }],
      },
    });
    renderDetail(tax);
    const editor = await openEditor();
    const taxInput = await editor.findByRole('textbox', { name: '海运费税率' });
    expect(
      editor.queryByRole('textbox', { name: '已建账费用税率' }),
    ).not.toBeInTheDocument();
    const billed = within(editor.getByRole('row', { name: /已建账费用/ }));
    fireEvent.mouseEnter(billed.getByText('6'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '费用已入活动账单',
    );
    expect(
      editor.queryByRole('textbox', { name: /汇率/ }),
    ).not.toBeInTheDocument();
    fireEvent.change(taxInput, { target: { value: '0' } });
    fireEvent.click(editor.getByRole('button', { name: '保存调整' }));
    await waitFor(() =>
      expect(api.adjust).toHaveBeenCalledWith(
        { orderId: 'order-id' },
        {
          orderId: 'order-id',
          rows: [{ feeId: 'fee-1', expectedVersion: '7', taxRate: '0' }],
        },
        { skipErrorHandler: true },
      ),
    );
    expect(await screen.findByText('0.00')).toBeVisible();
  });

  it('已审核锁定的订单不开放费用调整，并显示锁定原因', async () => {
    review([fee], true);
    renderDetail(exchange, tax);
    const editor = await openEditor();
    const row = within(await editor.findByRole('row', { name: /海运费/ }));
    fireEvent.mouseEnter(row.getByText('6'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '订单已审核锁定',
    );
    expect(editor.queryByRole('textbox')).not.toBeInTheDocument();
    expect(editor.getByRole('button', { name: '保存调整' })).toBeDisabled();
    expect(api.adjust).not.toHaveBeenCalled();
  });

  it('409 版本冲突提示刷新并保留输入', async () => {
    api.adjust.mockRejectedValue({
      response: { status: 409, data: { message: '费用已被更新' } },
    });
    renderDetail(tax);
    const editor = await openEditor();
    const input = await editor.findByRole('textbox', { name: '海运费税率' });
    fireEvent.change(input, { target: { value: '8.25' } });
    fireEvent.click(editor.getByRole('button', { name: '保存调整' }));
    expect(
      await editor.findByText('这个订单已经发生变动，请重新刷新。'),
    ).toBeVisible();
    expect(input).toHaveValue('8.25');
    expect(editor.getByRole('button', { name: '保存调整' })).toBeDisabled();
  });

  it('具备对应订单读权与财务专权时可直达订单费用', async () => {
    renderDetail(tax, 'business.order.se.read');
    fireEvent.click(
      await screen.findByRole('button', { name: '前往订单费用' }),
    );
    expect(history.push).toHaveBeenCalledWith(
      '/orders/sea-export/order-id/fees',
    );
  });
});
