import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCachedAirports,
  getCachedPorts,
  getMasterDataOptions,
} from '@/features/orders/options';
import { searchPartnerOptions } from '@/features/partners';
import { history } from '@/router/history';
import {
  orderServiceListOrders,
  orderServiceListPersonnelOptions,
} from '@/services/roncin/orderService';
import OrderListPage from './list';

const locationState = vi.hoisted(() => ({
  pathname: '/orders/land',
}));

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {
    ...actual,
    useLocation: () => ({ pathname: locationState.pathname }),
  };
});

const accessControl = vi.hoisted(() => ({
  canCreate: true,
  canUpdate: true,
  canLock: true,
  canReadFees: true,
  canReadPartners: true,
}));

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canOperateOrganization: () => true,
    canOperateBusiness: true,
    canReadPartners: accessControl.canReadPartners,
    canOrder: (_businessType: number | string, operation: string) => {
      if (operation === 'create') return accessControl.canCreate;
      if (operation === 'update') return accessControl.canUpdate;
      if (operation === 'lock') return accessControl.canLock;
      if (operation === 'fee.read') return accessControl.canReadFees;
      return true;
    },
    canCreateEnterpriseResources: true,
  }),
}));

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: {
        id: 'user-1',
        currentOrganization: { id: 'org-1', name: '测试组织' },
      },
    },
  }),
}));

vi.mock('@/router/history', () => ({
  history: {
    get location() {
      return window.location;
    },
    push: vi.fn(),
  },
}));

vi.mock('@/features/orders/options', () => ({
  getMasterDataOptions: vi.fn().mockResolvedValue([]),
  getCachedPorts: vi.fn().mockResolvedValue([]),
  getCachedAirports: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/partners', () => ({
  searchPartnerOptions: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/master-data/shipping-lines', () => ({
  searchShippingLineOptions: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListPorts: vi.fn().mockResolvedValue({ data: [], total: 0 }),
  masterDataServiceListAirports: vi
    .fn()
    .mockResolvedValue({ data: [], total: 0 }),
  masterDataServiceListItems: vi.fn().mockResolvedValue({ data: [], total: 0 }),
  masterDataServiceSearchOptions: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/orderService', () => ({
  orderServiceListPersonnelOptions: vi.fn().mockResolvedValue({ data: [] }),
  orderServiceListOrders: vi
    .fn()
    .mockResolvedValue({ success: true, data: [], total: 0 }),
}));

vi.mock('./components/fees/fee-review/OrderFeeReview', () => ({
  OrderFeeReviewModal: ({ orderId }: { orderId?: string }) =>
    orderId ? <div>锁定订单：{orderId}</div> : null,
}));

const mockGetMasterDataOptions = vi.mocked(getMasterDataOptions);
const mockGetPorts = vi.mocked(getCachedPorts);
const mockGetAirports = vi.mocked(getCachedAirports);
const mockSearchPartners = vi.mocked(searchPartnerOptions);
const mockListPersonnelOptions = vi.mocked(orderServiceListPersonnelOptions);
const mockListOrders = vi.mocked(orderServiceListOrders);

describe('订单列表页未知业务类型 fail-closed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    locationState.pathname = '/orders/land';
  });

  it('未知 kind 展示 404 且不发起任何主数据或人员请求', () => {
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );

    expect(screen.getByText('未知的业务类型')).toBeInTheDocument();
    expect(mockGetMasterDataOptions).not.toHaveBeenCalled();
    expect(mockGetPorts).not.toHaveBeenCalled();
    expect(mockGetAirports).not.toHaveBeenCalled();
    expect(mockSearchPartners).not.toHaveBeenCalled();
    expect(mockListPersonnelOptions).not.toHaveBeenCalled();
  });
});

describe('订单列表新建入口权限收口', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    locationState.pathname = '/orders/sea-export';
    accessControl.canCreate = true;
    accessControl.canUpdate = true;
    accessControl.canReadPartners = true;
    mockListOrders.mockResolvedValue({ success: true, data: [], total: 0 });
  });

  it('有 create 权限时渲染新增订单按钮', () => {
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );

    expect(screen.getByText('新增海运出口订单')).toBeInTheDocument();
  });

  it('无 create 权限时不渲染新增订单按钮（如系统管理只读角色）', () => {
    accessControl.canCreate = false;
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );

    expect(screen.queryByText('新增海运出口订单')).not.toBeInTheDocument();
  });

  it('仅有海出读权时保留订单展示且不请求客商和人员候选', async () => {
    accessControl.canReadPartners = false;
    accessControl.canCreate = false;
    mockListOrders.mockResolvedValue({
      success: true,
      data: [
        { id: 'order-1', orderNo: 'SE202611300001', customerName: '运单客户' },
      ],
      total: 1,
    });
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );

    expect(await screen.findByText('运单客户')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '委托单位' })).toBeNull();
    expect(mockSearchPartners).not.toHaveBeenCalled();
    expect(mockListPersonnelOptions).not.toHaveBeenCalled();
  });

  it('无 update 权限时不渲染批量维护标签按钮', () => {
    accessControl.canUpdate = false;
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );

    expect(screen.queryByText('批量维护标签')).not.toBeInTheDocument();
  });
});

describe('订单列表费用入口', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    accessControl.canCreate = true;
    accessControl.canUpdate = true;
    accessControl.canLock = true;
    accessControl.canReadFees = true;
  });

  it.each(['sea-export', 'air-export'])(
    '%s 费用核算进入对应订单费用页面',
    async (kind) => {
      locationState.pathname = `/orders/${kind}`;
      mockListOrders.mockResolvedValue({
        success: true,
        data: [{ id: 'order-fees-1', orderNo: 'ORDER-FEES-1' }],
        total: 1,
      });
      renderWithClient(
        <App>
          <OrderListPage />
        </App>,
      );

      await screen.findByText('ORDER-FEES-1');
      fireEvent.mouseEnter(screen.getByRole('button', { name: /更多/ }));
      fireEvent.click(await screen.findByText('费用核算'));

      expect(history.push).toHaveBeenCalledWith(
        `/orders/${kind}/order-fees-1/fees`,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );
  it.each([
    [true, false],
    [false, true],
    [false, false],
  ])(
    '有品类费用读权 %s 或审核锁权 %s 时才显示费用核算',
    async (canReadFees, canLock) => {
      locationState.pathname = '/orders/sea-export';
      accessControl.canReadFees = canReadFees;
      accessControl.canLock = canLock;
      mockListOrders.mockResolvedValue({
        success: true,
        data: [{ id: 'one', orderNo: 'SE-LIST-1' }],
        total: 1,
      });
      renderWithClient(
        <App>
          <OrderListPage />
        </App>,
      );
      await screen.findByText('SE-LIST-1');
      fireEvent.mouseEnter(screen.getByRole('button', { name: /更多/ }));
      await screen.findByText('集装箱管理');
      if (canReadFees || canLock)
        expect(screen.getByText('费用核算')).toBeInTheDocument();
      else expect(screen.queryByText('费用核算')).not.toBeInTheDocument();
    },
  );
});

describe('订单列表锁定入口', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    locationState.pathname = '/orders/sea-export';
    accessControl.canLock = true;
    accessControl.canReadFees = true;
    mockListOrders.mockResolvedValue({
      success: true,
      data: [
        {
          id: 'review-order',
          orderNo: 'SE-REVIEW',
          businessType: 1,
          feeReview: { hasPendingCorrection: true },
        },
        {
          id: 'locked-order',
          orderNo: 'SE-LOCKED',
          businessType: 1,
          lockedAt: '2026-11-13T02:00:00Z',
          feeReview: { hasPendingSupplement: true },
        },
      ],
      total: 2,
    });
  });

  it('锁定状态区分已锁定和未锁定，保留补审提示与锁定入口', async () => {
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );
    const orderNumber = await screen.findByText('SE-REVIEW');
    expect(
      screen.getByRole('columnheader', { name: '订单锁定' }),
    ).toBeInTheDocument();
    const row = within(orderNumber.closest('tr') as HTMLTableRowElement);
    expect(row.getByText('待审更正')).toBeInTheDocument();
    const lockedRow = within(
      screen.getByText('SE-LOCKED').closest('tr') as HTMLTableRowElement,
    );
    expect(lockedRow.getByText('已锁定')).toBeInTheDocument();
    expect(lockedRow.getByText('待审补录')).toBeInTheDocument();
    expect(lockedRow.queryByText('待审更正')).not.toBeInTheDocument();
    expect(row.queryByText('待审补录')).not.toBeInTheDocument();
    expect(row.queryByText('详情')).not.toBeInTheDocument();
    fireEvent.click(orderNumber);
    expect(history.push).toHaveBeenCalledWith(
      '/orders/sea-export/review-order',
    );
    expect(row.queryByText('审核')).not.toBeInTheDocument();
    const review = row.getByText('未锁定').closest('button');
    await waitFor(() => expect(review).toBeVisible());
    expect(review).toBeEnabled();
    fireEvent.click(review as HTMLButtonElement);
    expect(await screen.findByText('锁定订单：review-order')).toBeVisible();
  });

  it('无锁定及费用读取权限时，锁定状态入口不可打开锁定面板', async () => {
    accessControl.canLock = false;
    accessControl.canReadFees = false;
    renderWithClient(
      <App>
        <OrderListPage />
      </App>,
    );
    const orderNumber = await screen.findByText('SE-REVIEW');
    const row = within(orderNumber.closest('tr') as HTMLTableRowElement);
    expect(row.queryByText('审核')).not.toBeInTheDocument();
    const button = row.getByText('未锁定').closest('button');
    expect(button).toBeDisabled();
    fireEvent.click(button as HTMLButtonElement);
    expect(
      screen.queryByText('锁定订单：review-order'),
    ).not.toBeInTheDocument();
  });
});
