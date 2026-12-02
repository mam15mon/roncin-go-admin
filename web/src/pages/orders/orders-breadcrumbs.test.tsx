import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { renderWithDataRouter } from '@root/tests/renderWithApp';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import React, { type ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getFormDraftKey, saveFormDraft } from '@/components/layout/formDraft';
import {
  AuthOrganizationKind,
  OrderAllowedAction,
  OrderBusinessType,
} from '@/enums.generated';
import { orderFeeServiceListFeeOptions } from '@/services/roncin/orderFeeService';
import { orderServiceGetOrder } from '@/services/roncin/orderService';
import { searchPartnersByRole } from './common';
import OrderDetailPage from './detail';
import OrderFeesPage from './fees';

const mockPush = vi.fn();
let mockParams = { kind: 'sea-export', id: 'ord-1' };

vi.mock('@/app/AppProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/AppProvider')>()),
  useInitialState: () => ({
    initialState: {
      currentUser: {
        id: 'user-1',
        displayName: '测试用户',
        currentOrganization: {
          id: 'org-1',
          name: '总公司',
          kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
        },
        permissionCapabilities: [
          { key: 'business.order.se.read', dataScope: 'organization' },
          { key: 'business.order.se.fee.read', dataScope: 'organization' },
          { key: 'business.order.si.read', dataScope: 'organization' },
        ],
      },
    },
  }),
}));

vi.mock('@/router/history', () => ({
  history: {
    get location() {
      return window.location;
    },
    push: (path: string) => mockPush(path),
  },
}));

vi.mock('@/utils/requestClient', () => ({
  request: vi.fn(),
}));

vi.mock('@/services/roncin/seaDocumentService', () => ({
  seaDocumentServiceGetSeaOrderDocuments: vi.fn().mockResolvedValue({
    data: {
      documentStructure: 2,
      linkVersion: '1',
      masterBill: { id: 'mbl-1', version: '1', content: {} },
    },
  }),
}));
vi.mock('@/services/roncin/orderService', () => ({
  orderServiceGetOrder: vi.fn(),
  orderServiceListPersonnelOptions: vi.fn().mockResolvedValue({ data: [] }),
  orderServiceCheckOrderReference: vi.fn(),
  orderServiceCreateOrder: vi.fn(),
  orderServiceUpdateOrder: vi.fn(),
  orderServiceListSameBatchOrders: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/orderFeeService', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/services/roncin/orderFeeService')
  >()),
  orderFeeServiceSubmitOrderFeeReview: vi.fn(),
  orderFeeServiceWithdrawOrderFeeReview: vi.fn(),
  orderFeeServiceApproveOrderFeeReview: vi.fn(),
  orderFeeServiceRejectOrderFeeReview: vi.fn(),
  orderFeeServiceRevokeOrderFeeReview: vi.fn(),
  orderFeeServicePreviewOrderFeeReview: vi.fn().mockResolvedValue({
    data: {
      status: 'UNSUBMITTED',
      canEdit: true,
      canSubmit: true,
      fees: [],
      history: [],
    },
  }),
  orderFeeServiceListFeeOptions: vi.fn(),
  orderFeeServiceAddFee: vi.fn(),
  orderFeeServiceRemoveFee: vi.fn(),
  orderFeeServiceUpdateFee: vi.fn(),
  orderFeeServiceListFees: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/orderShippingDocumentService', () => ({
  orderShippingDocumentServiceListShippingDocuments: vi
    .fn()
    .mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/orderContainerService', () => ({
  orderContainerServiceListContainers: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/orderCargoItemService', () => ({
  orderCargoItemServiceListCargoItems: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/orderPersonnelService', () => ({
  orderPersonnelServiceListPersonnel: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('./common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./common')>();
  return {
    ...actual,
    searchPartnersByRole: vi.fn().mockResolvedValue([]),
    fetchOrderMasterData: vi.fn().mockResolvedValue({
      cargoCategoryOptions: [],
      seaLocationOptions: [],
      airLocationOptions: [],
      currencyOptions: [],
      masterOptions: [],
    }),
  };
});

const mockUseOrderLockState = vi.fn((_orderId?: string) => ({
  state: null,
  loading: false,
  error: null,
  refresh: vi.fn(),
}));

vi.mock('./use-order-lock-state', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('./use-order-lock-state')>();
  return {
    ...actual,
    useOrderLockState: (orderId?: string) => mockUseOrderLockState(orderId),
  };
});

vi.mock('./use-fee-exchange-preview', () => ({
  useFeeExchangePreview: () => ({
    totalPreview: null,
    exchangeRatePreview: null,
    exchangeRateStatus: 'ok',
    manualExchangeRate: false,
    setManualExchangeRate: vi.fn(),
    resetPreview: vi.fn(),
    seedFromFee: vi.fn(),
    handleValuesChange: vi.fn(),
  }),
}));

const mockGetOrder = vi.mocked(orderServiceGetOrder);
const mockListFeeOptions = vi.mocked(orderFeeServiceListFeeOptions);

function renderOrderPage(page: ReactElement, suffix = '') {
  return renderWithClient(
    <MemoryRouter
      initialEntries={[`/orders/${mockParams.kind}/${mockParams.id}${suffix}`]}
    >
      <Routes>
        <Route path="/orders/:kind/:id/*" element={<App>{page}</App>} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderOrderDetail() {
  return renderWithDataRouter(
    <Routes>
      <Route
        path="/orders/:kind/:id/*"
        element={
          <App>
            <OrderDetailPage />
          </App>
        }
      />
    </Routes>,
    {
      routerProps: {
        initialEntries: [`/orders/${mockParams.kind}/${mockParams.id}`],
      },
    },
  );
}

describe('订单模块面包屑与异常路由校验', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOrder.mockResolvedValue({ data: undefined } as any);
    mockListFeeOptions.mockResolvedValue({
      currencies: [],
      settlementParties: [],
      feeSettings: [],
      billingUnits: [],
      financeLocked: false,
    } as any);
  });

  afterEach(() => {
    cleanup();
  });

  it('详情页遇到未知 kind 时显示 404 且不调用订单与锁状态接口', () => {
    mockParams = { kind: 'unknown-freight', id: 'ord-1' };

    renderOrderDetail();

    expect(screen.getByText('业务类型不存在')).toBeInTheDocument();
    expect(
      screen.getByText(
        '未知的业务类型路径 "unknown-freight"，请选择有效业务入口。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('返回海运出口订单')).toBeInTheDocument();

    // 严禁发送数据请求
    expect(mockGetOrder).not.toHaveBeenCalled();
    expect(mockUseOrderLockState).toHaveBeenCalledWith(undefined);
  });

  it('费用页遇到未知 kind 时显示 404 且不调用订单与费用接口', () => {
    mockParams = { kind: 'invalid-air', id: 'ord-1' };

    renderOrderPage(<OrderFeesPage />, '/fees');

    expect(screen.getByText('业务类型不存在')).toBeInTheDocument();
    expect(
      screen.getByText(
        '未知的业务类型路径 "invalid-air"，请选择有效业务入口。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('返回海运出口订单')).toBeInTheDocument();

    // 严禁发送数据请求
    expect(mockGetOrder).not.toHaveBeenCalled();
    expect(mockListFeeOptions).not.toHaveBeenCalled();
    expect(mockUseOrderLockState).toHaveBeenCalledWith(undefined);
  });

  it.each([
    ['sea-export', '海运出口', '订舱与运输'],
    ['sea-import', '海运进口', '承运与运输'],
  ])(
    '%s 详情页在加载中与读取失败时均正确渲染公共页头',
    async (kind, title, transportTitle) => {
      let resolveOrder!: (value: any) => void;
      mockGetOrder.mockImplementation(
        () =>
          new Promise((res) => {
            resolveOrder = res;
          }),
      );

      mockParams = { kind, id: 'ord-loading' };

      renderOrderDetail();

      // 1. 加载中状态：分节骨架占位，页头不暴露原始订单 ID
      expect(screen.getByText('业务与客户')).toBeInTheDocument();
      expect(screen.getByText(transportTitle)).toBeInTheDocument();
      expect(screen.getByText('订单详情')).toBeInTheDocument();
      expect(screen.queryByText('ord-loading')).not.toBeInTheDocument();
      expect(screen.queryByText('订单管理')).not.toBeInTheDocument();
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /返回列表/ }),
      ).toBeInTheDocument();

      // 2. 详情失败由请求层消费后返回 undefined，不能构造无身份的成功订单。
      resolveOrder(undefined);
      await waitFor(() => {
        expect(screen.getByText('加载订单详情失败')).toBeInTheDocument();
        expect(
          screen.getByText('订单详情加载失败，请稍后重试'),
        ).toBeInTheDocument();
      });

      // 验证：OrderPageHeader 的“返回列表”存在，但卡片内部无重复的“返回订单列表”按钮
      expect(
        screen.getByRole('button', { name: /返回列表/ }),
      ).toBeInTheDocument();
      expect(screen.queryByText('返回订单列表')).not.toBeInTheDocument();
    },
  );

  it('在已有缓存的详情间切换时，只显示当前订单的未保存状态', async () => {
    mockParams = { kind: 'sea-export', id: 'ord-clean' };
    const cleanPath = '/orders/sea-export/ord-clean';
    const draftPath = '/orders/sea-export/ord-draft';
    const draftKey = getFormDraftKey(draftPath, draftPath, 'user-1:org-1');
    saveFormDraft(draftKey, { customerReferenceNo: '已恢复的业务编号' });
    mockGetOrder.mockImplementation(async ({ id }) => ({
      data: {
        id,
        businessType: OrderBusinessType.BUSINESS_TYPE_SE,
        organizationId: 'org-1',
        orderNo: id === 'ord-clean' ? 'SE-CLEAN' : 'SE-DRAFT',
        version: '1',
        allowedActions: [OrderAllowedAction.ORDER_ALLOWED_ACTION_EDIT],
      },
    }));

    try {
      const { router } = renderOrderDetail();
      await screen.findByRole('button', { name: /保存/ });
      expect(screen.queryByText('未保存')).not.toBeInTheDocument();

      await act(async () => router?.navigate(draftPath));
      expect(await screen.findByText('未保存')).toBeVisible();
      await act(async () => router?.navigate(cleanPath));
      expect(screen.queryByText('未保存')).not.toBeInTheDocument();
      await act(async () => router?.navigate(draftPath));
      expect(screen.getByText('未保存')).toBeVisible();
    } finally {
      sessionStorage.removeItem(draftKey);
    }
  });

  it('费用页在加载中与订单不存在状态下均正确渲染公共页头且无多余重复返回按钮', async () => {
    let resolveOrder!: (value: any) => void;
    mockGetOrder.mockImplementation(
      () =>
        new Promise((res) => {
          resolveOrder = res;
        }),
    );

    mockParams = { kind: 'sea-export', id: 'ord-fee-loading' };

    renderOrderPage(<OrderFeesPage />, '/fees');

    // 1. 加载中状态
    expect(screen.getByText('正在加载费用工作台...')).toBeInTheDocument();
    expect(screen.queryByText('订单管理')).not.toBeInTheDocument();
    expect(screen.getByText('海运出口')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /返回订单详情/ }),
    ).toBeInTheDocument();

    // 2. 订单不存在（空结果）
    resolveOrder({ data: undefined });
    await waitFor(() => {
      expect(screen.getByText('未找到对应的订单档案')).toBeInTheDocument();
    });

    // 验证：保留页头返回按钮，卡片内部无重复返回按钮
    expect(
      screen.getByRole('button', { name: /返回订单详情/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('返回订单列表')).not.toBeInTheDocument();
  });

  it('详情页使用公共页头，缺少客商读取权限时直接展示订单客户名称', async () => {
    mockParams = { kind: 'sea-export', id: 'ord-detail-1' };
    mockGetOrder.mockResolvedValue({
      data: {
        id: 'ord-detail-1',
        businessType: OrderBusinessType.BUSINESS_TYPE_SE,
        organizationId: 'org-1',
        orderNo: 'SE20260905001',
        customerId: 'customer-1',
        customerName: '已有订单客户',
        version: '1',
      },
    } as any);

    renderOrderDetail();

    await waitFor(() => {
      expect(screen.getAllByText('SE20260905001').length).toBeGreaterThan(0);
    });
    expect(await screen.findByText('已有订单客户')).toBeInTheDocument();
    expect(searchPartnersByRole).not.toHaveBeenCalled();

    expect(screen.queryByText('订单管理')).not.toBeInTheDocument();
    expect(screen.getByText('海运出口')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /返回列表/ }),
    ).toBeInTheDocument();
  });
});
