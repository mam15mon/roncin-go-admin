import { renderWithClient } from '@root/tests/queryClientTestUtils';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getFormDraftKey,
  getFormDraftScope,
  saveFormDraft,
} from '@/components/layout/formDraft';
import { _clearAllTabCloseGuards } from '@/components/layout/tabCloseGuard';
import {
  ContainerOwnership,
  OrderBusinessType,
  SeaDocumentStructure,
  TradeDirection,
  TradeTerm,
} from '@/enums.generated';
import { history } from '@/router/history';
import { orderServiceCreateOrder } from '@/services/roncin/orderService';
import NewOrderPage from './new';
import { useOrderCreateOptions } from './use-order-create-options';

const routeState = vi.hoisted(() => ({ kind: 'sea-export' }));
vi.mock('@/services/roncin/orderService', () => ({
  orderServiceCreateOrder: vi.fn(),
  orderServiceGetOrder: vi.fn(),
  orderServiceMatchSeaMasterBillCandidate: vi
    .fn()
    .mockResolvedValue({ matched: false }),
}));

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {
    ...actual,
    useParams: () => ({ kind: routeState.kind }),
    Link: ({ to, children, ...rest }: any) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

const accessControl = vi.hoisted(() => ({ canCreate: true }));

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canOrder: (_businessType: number | string, operation: string) =>
      operation === 'create' ? accessControl.canCreate : true,
    canOperateOrganization: () => true,
  }),
}));

vi.mock('@/app/AppProvider', () => {
  const state = {
    initialState: {
      currentUser: {
        id: 'user-1',
        displayName: '张三',
        currentOrganization: { id: 'org-1', name: '总公司' },
      },
    },
  };
  return { useInitialState: () => state };
});

vi.mock('@/router/history', () => ({
  history: {
    get location() {
      return window.location;
    },
    push: vi.fn(),
    replace: vi.fn(),
  },
}));

vi.mock('./use-order-create-options', () => ({
  useOrderCreateOptions: vi.fn(),
}));

// 页面真实表单挂载即读取这些候选；测试只验证新建编排，不访问本地服务。
vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListShippingLines: vi.fn().mockResolvedValue({ data: [] }),
  masterDataServiceSearchOptions: vi.fn().mockResolvedValue({ data: [] }),
}));

vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceListPartners: vi.fn().mockResolvedValue({ data: [] }),
}));

let lastTemplateProps: any = null;

vi.mock(
  '@/components/ui/order-template/OrderFormTemplate',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@/components/ui/order-template/OrderFormTemplate')
      >();
    return {
      ...actual,
      OrderFormTemplate: (props: any) => {
        lastTemplateProps = props;
        return actual.OrderFormTemplate(props);
      },
    };
  },
);

const mockUseOptions = vi.mocked(useOrderCreateOptions);

function renderWithApp(ui: React.ReactElement) {
  return renderWithClient(
    <App>
      <MemoryRouter>{ui}</MemoryRouter>
    </App>,
  );
}

// 挂载期 request 型下拉会发起异步选项查询；在 act 内冲刷微任务，
// 确保用例结束前已触发的异步流全部落地，避免迟到 setState 触发 act 警告。
async function flushMountRequests() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('NewOrderPage', () => {
  const defaultRetry = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    _clearAllTabCloseGuards();
    lastTemplateProps = null;
    accessControl.canCreate = true;
    routeState.kind = 'sea-export';
    mockUseOptions.mockReturnValue({
      loading: false,
      error: null,
      retry: defaultRetry,
      cargoCategoryOptions: [
        { label: '化工品', value: 'cat-chem', code: 'CHEM' },
        { label: '普通货物', value: 'cat-gen-id', code: 'GENERAL' },
      ],
      locationOptions: [],
      searchLocations: vi.fn().mockResolvedValue([]),
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
    });
  });

  afterEach(() => {
    sessionStorage.clear();
    _clearAllTabCloseGuards();
    cleanup();
  });

  it('SI新建使用独立草稿身份与SI/IMPORT请求，成功进入进口详情', async () => {
    routeState.kind = 'sea-import';
    vi.mocked(orderServiceCreateOrder).mockResolvedValueOnce({
      success: true,
      data: { id: 'si-created' },
    });
    renderWithApp(<NewOrderPage />);
    await flushMountRequests();
    act(() =>
      lastTemplateProps.actionsRef.current.applyValues({ contractNo: 'TEST' }),
    );
    expect(screen.getByText('未保存')).toBeInTheDocument();
    expect(lastTemplateProps.draftPathname).toBe('/orders/sea-import/new');
    expect(
      lastTemplateProps.initialValues.seaHouseBill?.issuerSource,
    ).toBeUndefined();
    await act(async () => {
      await lastTemplateProps.onFinish({
        customerId: 'import-customer',
        paymentTerm: 2,
        seaDocumentStructure:
          SeaDocumentStructure.SEA_DOCUMENT_STRUCTURE_DIRECT,
        seaMasterBillMasterNo: 'IMPORT-MBL',
        shippingLineId: 'carrier',
      });
    });
    expect(orderServiceCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        businessType: OrderBusinessType.BUSINESS_TYPE_SI,
        tradeDirection: TradeDirection.TRADE_DIRECTION_IMPORT,
        seaMasterBill: expect.objectContaining({ masterNo: 'IMPORT-MBL' }),
        idempotencyKey: expect.any(String),
      }),
      { skipErrorHandler: true },
    );
    expect(history.push).toHaveBeenCalledWith('/orders/sea-import/si-created');
    expect(screen.queryByText('未保存')).not.toBeInTheDocument();
  });

  it('无 create 权限时渲染 403 兜底，并以 canCreate=false 门控候选项加载', async () => {
    accessControl.canCreate = false;
    renderWithApp(<NewOrderPage />);
    await flushMountRequests();

    expect(screen.getByText('无权新建此类订单')).toBeInTheDocument();
    expect(mockUseOptions).toHaveBeenCalledWith(expect.anything(), false);
  });

  it('loading 为 true 时展示分节骨架屏与 loadingTip，不挂载表单', () => {
    mockUseOptions.mockReturnValue({
      loading: true,
      error: null,
      retry: defaultRetry,
      cargoCategoryOptions: [],
      locationOptions: [],
      searchLocations: vi.fn(),
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
    });

    renderWithApp(<NewOrderPage />);

    expect(screen.getByText('正在加载业务模板与主数据...')).toBeInTheDocument();
    expect(screen.getByText('业务与客户')).toBeInTheDocument();
    expect(screen.getByText('订舱与运输')).toBeInTheDocument();
    expect(screen.queryByText('创建订单')).not.toBeInTheDocument();
  });

  it('主数据加载失败时渲染错误提示卡片与重新加载按钮，严防展示空表单', () => {
    mockUseOptions.mockReturnValue({
      loading: false,
      error: new Error('后端主数据服务不可用'),
      retry: defaultRetry,
      cargoCategoryOptions: [],
      locationOptions: [],
      searchLocations: vi.fn(),
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
    });

    renderWithApp(<NewOrderPage />);

    expect(screen.getByText('主数据加载失败')).toBeInTheDocument();
    expect(screen.getByText('后端主数据服务不可用')).toBeInTheDocument();
    expect(screen.getByText('重新加载')).toBeInTheDocument();
    expect(screen.queryByText('创建订单')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('重新加载'));
    expect(defaultRetry).toHaveBeenCalledTimes(1);
  });

  it('优先按 GENERAL 业务码识别默认货物类别，无论名称是否为普货', async () => {
    const { container } = renderWithApp(<NewOrderPage />);

    expect(screen.getAllByText('创建订单')).toHaveLength(1);
    expect(container.querySelector('form')).toBeInTheDocument();
    expect(lastTemplateProps?.initialValues?.cargoCategoryIds).toEqual([
      'cat-gen-id',
    ]);
    await flushMountRequests();
  });

  it('当 code=GENERAL 与 label=普货 分属不同选项冲突时，优先采用 code=GENERAL 的选项', async () => {
    mockUseOptions.mockReturnValue({
      loading: false,
      error: null,
      retry: defaultRetry,
      cargoCategoryOptions: [
        { label: '普货', value: 'cat-pu-wrong', code: 'OTHER' },
        { label: '集装箱普通货', value: 'cat-gen-correct', code: 'GENERAL' },
      ],
      locationOptions: [],
      searchLocations: vi.fn().mockResolvedValue([]),
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
    });

    renderWithApp(<NewOrderPage />);

    expect(lastTemplateProps?.initialValues?.cargoCategoryIds).toEqual([
      'cat-gen-correct',
    ]);
    await flushMountRequests();
  });

  it('当无 code=GENERAL 时，优雅回退采用 label=普货 的选项', async () => {
    mockUseOptions.mockReturnValue({
      loading: false,
      error: null,
      retry: defaultRetry,
      cargoCategoryOptions: [
        { label: '危险品', value: 'cat-dg', code: 'DG' },
        { label: '普货', value: 'cat-pu-fallback' },
      ],
      locationOptions: [],
      searchLocations: vi.fn().mockResolvedValue([]),
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
    });

    renderWithApp(<NewOrderPage />);

    expect(lastTemplateProps?.initialValues?.cargoCategoryIds).toEqual([
      'cat-pu-fallback',
    ]);
    await flushMountRequests();
  });

  it('当既无 code=GENERAL 也无 label=普货 时，cargoCategoryIds 为 undefined', async () => {
    mockUseOptions.mockReturnValue({
      loading: false,
      error: null,
      retry: defaultRetry,
      cargoCategoryOptions: [
        { label: '危险品', value: 'cat-dg', code: 'DG' },
        { label: '化工品', value: 'cat-chem', code: 'CHEM' },
      ],
      locationOptions: [],
      searchLocations: vi.fn().mockResolvedValue([]),
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
    });

    renderWithApp(<NewOrderPage />);

    expect(lastTemplateProps?.initialValues?.cargoCategoryIds).toBeUndefined();
    await flushMountRequests();
  });

  it('海运出口订单默认贸易条款为 CIF、货主箱标记为船东箱 COC', async () => {
    renderWithApp(<NewOrderPage />);

    expect(lastTemplateProps?.initialValues?.tradeTerm).toBe(
      TradeTerm.TRADE_TERM_CIF,
    );
    expect(lastTemplateProps?.initialValues?.containerOwnership).toBe(
      ContainerOwnership.CONTAINER_OWNERSHIP_COC,
    );
    await flushMountRequests();
  });

  it('从规范路径恢复草稿并展示提示，确认取消后清除草稿与提示', async () => {
    const draftScope = getFormDraftScope('user-1', 'org-1');
    const draftKey = getFormDraftKey(
      '/orders/sea-export/new',
      '/orders/sea-export/new',
      draftScope,
    );
    saveFormDraft(draftKey, { customerReferenceNo: 'NEW-PAGE-DRAFT' });

    renderWithApp(<NewOrderPage />);

    expect(lastTemplateProps?.tabKey).toBe('/orders/sea-export/new');
    expect(lastTemplateProps?.draftPathname).toBe('/orders/sea-export/new');
    expect(lastTemplateProps?.draftScope).toBe('user-1:org-1');

    const label = await screen.findByText('客户业务编号');
    const input = label.closest('.ant-form-item')?.querySelector('input');
    expect(input?.value).toBe('NEW-PAGE-DRAFT');
    expect(screen.getByText('未保存')).toBeInTheDocument();

    fireEvent.click(screen.getByText(/^取\s*消$/));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('取消新建订单');
    expect(history.push).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(draftKey)).not.toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: '放弃并返回' }));
    expect(history.push).toHaveBeenCalledWith('/orders/sea-export');
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    expect(screen.queryByText('未保存')).not.toBeInTheDocument();
  });
});
