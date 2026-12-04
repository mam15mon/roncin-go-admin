import { renderWithDataRouter } from '@root/tests/renderWithApp';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Form, Input } from 'antd';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInitialState } from '@/app/AppProvider';
import { getFormDraftKey, hasFormDraft } from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import {
  _clearAllTabCloseGuards,
  isTabDirty,
} from '@/components/layout/tabCloseGuard';
import { WorkspaceRouteLeavePrompt } from '@/components/layout/useRouteLeaveGuard';
import { AuthOrganizationKind, OrderAllowedAction } from '@/enums.generated';
import { bindRouter } from '@/router/history';
import { orderServiceDeleteOrder } from '@/services/roncin/orderService';
import OrderDetailPage from './detail';
import type { OrderDetailFeaturesProps } from './order-kinds/types';

const { order, lock, loadData } = vi.hoisted(() => ({
  order: {} as API.Order,
  lock: {
    state: { isLocked: false },
    loading: false,
    error: null as Error | null,
    refresh: async () => null,
  },
  loadData: vi.fn(),
}));

vi.mock('@/services/roncin/orderService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/roncin/orderService')>()),
  orderServiceDeleteOrder: vi.fn(),
  orderServiceGetOrder: vi.fn(async () => ({ data: { ...order } })),
}));
vi.mock('./use-order-detail-data', () => ({
  useOrderDetailData: () => {
    const { initialState } = useInitialState();
    return {
      loading: false,
      error: null,
      order: { ...order },
      shippingDocs: [],
      personnel: [],
      cargoCategoryOptions: [],
      locationOptions: [],
      searchLocations: async () => [],
      currencyOptions: [],
      containerSpecOptions: [],
      personnelOptions: [],
      draftScope: `user-1:${initialState?.currentUser?.currentOrganization?.id}`,
      loadData,
    };
  },
}));
vi.mock('./use-order-lock-state', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./use-order-lock-state')>()),
  useOrderLockState: () => lock,
}));
vi.mock('./order-kinds/sea-export/SeaExportDetailFeatures', () => ({
  default: ({ children }: OrderDetailFeaturesProps) => children({}),
}));
vi.mock('./order-kinds/air-export/AirExportDetailFeatures', () => ({
  default: ({ children }: OrderDetailFeaturesProps) => children({}),
}));
vi.mock('./import-handling/ImportHandlingPanel', () => ({
  default: () => null,
}));
vi.mock('./templates', () => ({
  getSeaTemplateSections: () => referenceSections,
  revealSeaFormErrors: vi.fn(),
}));
vi.mock('./templates/air-template', () => ({
  getAirTemplateSections: () => referenceSections,
}));

const referenceSections = [
  {
    key: 'reference',
    title: '订单资料',
    content: (
      <Form.Item name="customerReferenceNo" label="客户业务编号">
        <Input />
      </Form.Item>
    ),
  },
];
const mockDelete = vi.mocked(orderServiceDeleteOrder);
const editAction = OrderAllowedAction.ORDER_ALLOWED_ACTION_EDIT;
const deleteAction = OrderAllowedAction.ORDER_ALLOWED_ACTION_DELETE;

function SwitchCompany() {
  const { initialState, setInitialState } = useInitialState();
  return (
    <button
      type="button"
      onClick={() => {
        const currentUser = initialState?.currentUser;
        if (!currentUser) throw new Error('缺少测试用户');
        setInitialState({
          currentUser: {
            ...currentUser,
            currentOrganization: {
              ...currentUser.currentOrganization,
              id: 'org-2',
              name: '乙公司',
              kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
            },
          },
        });
      }}
    >
      切换公司
    </button>
  );
}

function TestRoutes() {
  return (
    <>
      <WorkspaceRouteLeavePrompt />
      <SwitchCompany />
      <Routes>
        <Route path="/orders/:kind/:id" element={<OrderDetailPage />} />
        <Route path="/orders/:kind" element={<div>订单列表</div>} />
      </Routes>
    </>
  );
}

function mount(kind = 'sea-export', code = 'se', organizationId = 'org-1') {
  const path = `/orders/${kind}/order-1`;
  const scope = `user-1:${organizationId}`;
  const tabKey = resolveTabKey(path);
  const view = renderWithDataRouter(<TestRoutes />, {
    motion: false,
    routerProps: { initialEntries: [path] },
    user: {
      id: 'user-1',
      username: 'operator',
      displayName: '操作员',
      currentOrganization: {
        id: organizationId,
        name: '当前公司',
        kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
      },
      permissionCapabilities: [
        { key: `business.order.${code}.read`, dataScope: 'organization' },
        { key: `business.order.${code}.delete`, dataScope: 'organization' },
      ],
    },
  });
  if (!view.router) throw new Error('测试必须使用真实数据路由');
  bindRouter(view.router);
  return {
    router: view.router,
    queryClient: view.queryClient,
    path,
    tabKey,
    scope,
    draftKey: getFormDraftKey(tabKey, path, scope),
    refreshView: () => view.rerender(<TestRoutes />),
  };
}

async function openMoreActions() {
  fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
  await screen.findByRole('menuitem', { name: /刷新/ });
}

async function openDeleteDialog() {
  await openMoreActions();
  fireEvent.click(screen.getByRole('menuitem', { name: /删除草稿订单/ }));
  const dialog = within(
    await screen.findByRole('dialog', { name: '删除草稿订单' }),
  );
  return {
    dialog,
    input: dialog.getByRole('textbox', { name: '删除原因' }),
    submit: dialog.getByRole('button', { name: '确认删除' }),
  };
}

function editReference() {
  fireEvent.change(screen.getByRole('textbox', { name: '客户业务编号' }), {
    target: { value: '尚未保存的业务编号' },
  });
}

beforeEach(() => {
  sessionStorage.clear();
  _clearAllTabCloseGuards();
  mockDelete.mockReset().mockResolvedValue({ success: true });
  lock.loading = false;
  lock.error = null;
  Object.assign(order, {
    id: 'order-1',
    orderNo: 'RC0001',
    organizationId: 'org-1',
    version: '4',
    customerReferenceNo: '原业务编号',
    allowedActions: [editAction, deleteAction],
  } satisfies API.Order);
});

afterEach(() => _clearAllTabCloseGuards());

describe('订单详情删除草稿', () => {
  it('没有服务端删除动作时隐藏入口', async () => {
    order.allowedActions = [editAction];
    mount();

    await openMoreActions();

    expect(screen.queryByRole('menuitem', { name: /删除草稿订单/ })).toBeNull();
  });

  it('其他公司工作台可读详情时隐藏删除入口', async () => {
    mount('sea-export', 'se', 'org-2');

    await openMoreActions();

    expect(screen.queryByRole('menuitem', { name: /删除草稿订单/ })).toBeNull();
  });

  it('锁状态加载中和失败时禁用删除，并提示当前阻断原因', async () => {
    lock.loading = true;
    const { refreshView } = mount();
    await openMoreActions();
    const action = screen.getByRole('menuitem', { name: /删除草稿订单/ });
    expect(action).toHaveAttribute('aria-disabled', 'true');

    lock.loading = false;
    lock.error = new Error('网络异常');
    refreshView();
    expect(action).toHaveAttribute('aria-disabled', 'true');
    fireEvent.mouseEnter(within(action).getByText('删除草稿订单'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '订单锁定状态加载失败，请重试',
    );

    fireEvent.click(action);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('原因去空白后为空或超过 500 字时阻止请求', async () => {
    mount();
    const { dialog, input, submit } = await openDeleteDialog();

    fireEvent.change(input, { target: { value: '   \n\t ' } });
    fireEvent.click(submit);
    expect(
      await dialog.findByText('请输入 1 至 500 字的删除原因'),
    ).toBeVisible();

    fireEvent.change(input, { target: { value: ` ${'字'.repeat(501)} ` } });
    await act(async () => fireEvent.click(submit));
    expect(dialog.getByText('请输入 1 至 500 字的删除原因')).toBeVisible();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it.each([
    ['sea-export', 'se'],
    ['sea-import', 'si'],
    ['air-export', 'ae'],
    ['air-import', 'ai'],
  ])(
    '%s 提交固定版本和规范化原因，清草稿后直接返回品类列表',
    async (kind, code) => {
      const { router, queryClient, tabKey, scope, draftKey, refreshView } =
        mount(kind, code);
      const detailQueryKey = [
        'order-detail',
        'order-1',
        { organizationId: 'org-1' },
      ];
      queryClient.setQueryData(detailQueryKey, { order: { ...order } });
      editReference();
      expect(hasFormDraft(draftKey)).toBe(true);
      expect(isTabDirty(tabKey, scope)).toBe(true);
      const { dialog, input, submit } = await openDeleteDialog();
      expect(dialog.getByRole('alert')).toHaveTextContent(
        '确认永久删除草稿订单 RC0001？',
      );

      fireEvent.change(input, { target: { value: '  重复建单  \n' } });
      order.version = '5';
      refreshView();
      fireEvent.click(submit);

      expect(await screen.findByText('订单列表')).toBeVisible();
      expect(mockDelete).toHaveBeenCalledExactlyOnceWith(
        { id: 'order-1' },
        { id: 'order-1', expectedVersion: '4', reason: '重复建单' },
        { skipErrorHandler: true, signal: expect.any(AbortSignal) },
      );
      expect(router.state.location.pathname).toBe(`/orders/${kind}`);
      expect(hasFormDraft(draftKey)).toBe(false);
      expect(queryClient.getQueryData(detailQueryKey)).toBeUndefined();
      expect(isTabDirty(tabKey, scope)).toBe(false);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await screen.findByText('草稿订单已删除')).toBeInTheDocument();
    },
  );

  it('收到 409 后透出服务端说明并保留弹窗、原因和详情草稿', async () => {
    mockDelete.mockRejectedValueOnce({
      message: 'Request failed with status code 409',
      response: { status: 409, data: { message: '订单已产生费用，无法删除' } },
    });
    const { router, path, tabKey, scope, draftKey } = mount();
    editReference();
    const { input, submit } = await openDeleteDialog();
    fireEvent.change(input, { target: { value: '  主单号填错  ' } });
    fireEvent.click(submit);

    expect(
      await screen.findByText('订单已产生费用，无法删除'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: '删除草稿订单' }),
    ).toContainElement(input);
    expect(input).toHaveValue('  主单号填错  ');
    expect(hasFormDraft(draftKey)).toBe(true);
    expect(isTabDirty(tabKey, scope)).toBe(true);
    expect(router.state.location.pathname).toBe(path);
  });

  it('切换公司时取消请求，并隔离旧会话迟到的成功响应', async () => {
    const pending = Promise.withResolvers<API.DeleteOrderResponse>();
    mockDelete.mockReturnValueOnce(pending.promise);
    const { router, path, draftKey } = mount();
    const switchCompany = screen.getByRole('button', { name: '切换公司' });
    editReference();
    const { input, submit } = await openDeleteDialog();
    fireEvent.change(input, { target: { value: '误建' } });
    fireEvent.click(submit);
    await waitFor(() => expect(mockDelete).toHaveBeenCalledOnce());
    const signal = mockDelete.mock.calls[0][2]?.signal as AbortSignal;

    fireEvent.click(switchCompany);
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve({ success: true }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('草稿订单已删除')).toBeNull();
    expect(hasFormDraft(draftKey)).toBe(true);
    expect(router.state.location.pathname).toBe(path);
  });
});
