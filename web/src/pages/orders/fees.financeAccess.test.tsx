import { renderWithApp } from '@root/tests/renderWithApp';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OrderFeesPage from './fees';

const api = vi.hoisted(() => ({
  getOrder: vi.fn(),
  getLock: vi.fn(),
  review: vi.fn(),
  feeOptions: vi.fn(),
  listFees: vi.fn(),
  adjust: vi.fn(),
  ledger: vi.fn(),
}));
vi.mock('@/services/roncin/orderService', async (original) => ({
  ...(await original<typeof import('@/services/roncin/orderService')>()),
  orderServiceGetOrder: api.getOrder,
}));
vi.mock('@/services/roncin/orderLockService', async (original) => ({
  ...(await original<typeof import('@/services/roncin/orderLockService')>()),
  orderLockServiceGetOrderLockState: api.getLock,
}));
vi.mock('@/services/roncin/orderFeeService', async (original) => ({
  ...(await original<typeof import('@/services/roncin/orderFeeService')>()),
  orderFeeServiceGetOrderFeeReview: api.review,
  orderFeeServiceListFeeOptions: api.feeOptions,
  orderFeeServiceListFees: api.listFees,
  orderFeeServiceAdjustOrderFeeFinanceTerms: api.adjust,
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceGetFeeLedgerOrderDetail: api.ledger,
}));
vi.mock('@/features/orders/fee-correction', () => ({
  FeeCorrectionSection: () => null,
}));
vi.mock('react-router', async (original) => ({
  ...(await original<typeof import('react-router')>()),
  useParams: () => ({ kind: 'sea-export', id: 'order-1' }),
}));

const financePermissions = [
  'system.finance.fee.read',
  'system.finance.order_fee.tax_rate.edit',
];

function renderPage(...permissions: string[]) {
  return renderWithApp(<OrderFeesPage />, {
    user: {
      id: 'finance-user',
      currentOrganization: { id: 'company', kind: 2 },
      permissionCapabilities: [...financePermissions, ...permissions].map(
        (key) => ({ key, dataScope: 'organization' }),
      ),
    },
    motion: false,
    routerProps: { initialEntries: ['/orders/sea-export/order-1/fees'] },
  });
}

describe('订单费用页的独立财务权限', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.getOrder.mockResolvedValue({
      success: true,
      data: {
        id: 'order-1',
        orderNo: 'SE-001',
        organizationId: 'company',
        businessType: 1,
      },
    });
    api.getLock.mockResolvedValue({
      success: true,
      data: { orderId: 'order-1', feeContentVersion: '3' },
    });
    api.ledger.mockResolvedValue({
      success: true,
      data: { orderId: 'order-1', organizationId: 'company' },
    });
    api.review.mockResolvedValue({
      success: true,
      data: {
        orderId: 'order-1',
        fees: [
          {
            id: 'fee-one',
            direction: 1,
            feeName: '运费',
            version: '2',
            taxRate: '6.00',
            totalAmount: '100.00000000',
            netAmount: '94.34000000',
            baseCurrencyAmount: '100.00000000',
            baseCurrencyNetAmount: '94.34000000',
            currency: 'CNY',
            baseCurrency: 'CNY',
          },
        ],
      },
    });
    api.adjust.mockResolvedValue({ success: true, feeContentVersion: '4' });
  });

  it('有本品类订单读取且只有财务费用读取时，通过审核快照调整税率', async () => {
    renderPage('business.order.se.read');
    const input = await screen.findByRole('textbox', { name: '税率' });
    expect(api.getOrder).toHaveBeenCalledWith({ id: 'order-1' });
    expect(api.feeOptions).not.toHaveBeenCalled();
    expect(api.listFees).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '0' } });
    await act(async () => {
      fireEvent.click(screen.getByText('保存应收费用'));
    });
    await waitFor(() =>
      expect(api.adjust).toHaveBeenCalledWith(
        { orderId: 'order-1' },
        {
          orderId: 'order-1',
          rows: [{ feeId: 'fee-one', expectedVersion: '2', taxRate: '0' }],
        },
        { skipErrorHandler: true },
      ),
    );
  });

  it('缺少本品类订单读取时不请求订单、锁状态或费用审核', async () => {
    renderPage('business.order.si.read');
    expect(await screen.findByText('无权访问此业务类型')).toBeInTheDocument();
    expect(api.getOrder).not.toHaveBeenCalled();
    expect(api.getLock).not.toHaveBeenCalled();
    expect(api.review).not.toHaveBeenCalled();
    expect(api.feeOptions).not.toHaveBeenCalled();
    expect(api.listFees).not.toHaveBeenCalled();
  });
});
