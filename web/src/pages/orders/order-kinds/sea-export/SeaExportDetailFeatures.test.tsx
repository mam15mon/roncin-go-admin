import { renderWithClient as render } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { App, Menu, type MenuProps } from 'antd';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seaOrderChangeServiceGetSeaOrderChangeActions } from '@/services/roncin/seaOrderChangeService';
import { buildOrderRecordsSection } from '../../components/detail/OrderAuditTimelineSection';
import type { OrderDetailFeaturesContext } from '../types';
import SeaExportDetailFeatures from './SeaExportDetailFeatures';

const mockPush = vi.hoisted(() => vi.fn());

vi.mock('@/router/history', () => ({
  history: {
    get location() {
      return window.location;
    },
    push: mockPush,
  },
}));

vi.mock('@/services/roncin/seaOrderChangeService', () => ({
  seaOrderChangeServiceGetSeaOrderChangeActions: vi.fn(),
}));

const mockListSameBatchOrders = vi.hoisted(() => vi.fn());

vi.mock('@/services/roncin/orderService', () => ({
  orderServiceListSameBatchOrders: mockListSameBatchOrders,
}));

vi.mock('../../components/dialogs/SeaOrderReassignmentModal', () => ({
  default: ({
    open,
    onSuccess,
    onClose,
  }: {
    open: boolean;
    onSuccess?: () => Promise<void>;
    onClose?: () => void;
  }) => (
    <div data-testid="reassign-modal">
      {String(open)}
      <button type="button" onClick={() => void onSuccess?.()}>
        弹窗成功
      </button>
      <button type="button" onClick={onClose}>
        弹窗关闭
      </button>
    </div>
  ),
}));

vi.mock('../../components/dialogs/SeaTransportExecutionUpdateModal', () => ({
  default: ({ open }: { open: boolean }) => (
    <div data-testid="voyage-modal">{String(open)}</div>
  ),
}));

vi.mock('../../components/dialogs/SeaOrderChangeHistoryModal', () => ({
  default: ({ open }: { open: boolean }) => (
    <div data-testid="history-modal">{String(open)}</div>
  ),
  SeaOrderChangeHistorySection: ({
    onTotalChange,
  }: {
    onTotalChange?: (total: number | undefined) => void;
  }) => (
    <div data-testid="history-section">
      拆票与改配记录区块
      <button
        type="button"
        onClick={() => onTotalChange?.(7)}
        data-testid="history-total-trigger"
      >
        上报总数
      </button>
    </div>
  ),
}));

vi.mock('../../components/dialogs/SeaSharedContainerModal', () => ({
  default: ({
    open,
    transportExecutionId,
    orderId,
  }: {
    open: boolean;
    transportExecutionId?: string;
    orderId: string;
  }) => (
    <div data-testid="shared-container-modal">
      {String(open)}|{orderId}|{transportExecutionId ?? ''}
    </div>
  ),
}));

const mockGetChangeActions = vi.mocked(
  seaOrderChangeServiceGetSeaOrderChangeActions,
);

function buildContext(
  overrides?: Partial<OrderDetailFeaturesContext>,
): OrderDetailFeaturesContext {
  return {
    kind: 'sea-export',
    orderId: 'ord-1',
    order: {
      id: 'ord-1',
      orderNo: 'SE-001',
      version: '1',
      seaMasterBill: { transportExecutionId: 'TE-1' },
    } as API.Order,
    orderFormIdentity: 'sea-export:ord-1',
    businessWritesDisabled: false,
    canOrder: () => true,
    searchShippingLines: vi.fn().mockResolvedValue([]),
    searchLocations: vi.fn().mockResolvedValue([]),
    containerSpecOptions: [],
    refreshOrderAndLock: vi.fn().mockResolvedValue(undefined),
    ensureBusinessWriteAllowed: () => true,
    ...overrides,
  };
}

function triggerMenuItem(items: MenuProps['items'] | undefined, key: string) {
  const item = items?.find((entry) => entry?.key === key) as
    | { onClick?: () => void }
    | undefined;
  item?.onClick?.();
}

function renderContribution(
  context: OrderDetailFeaturesContext,
  mountKey: string,
) {
  return (
    <SeaExportDetailFeatures key={mountKey} context={context}>
      {(features) => (
        <div>
          {features.sharedVoyageMaintenance}
          <Menu items={features.actionMenuItems} selectable={false} />
          <Menu items={features.documentMenuItems} selectable={false} />
          <Menu
            items={features.moreMenuItems?.filter(
              (item) => item?.key === 'shared-voyage-update',
            )}
            selectable={false}
          />
          {features.overlays}
          <button
            type="button"
            onClick={() =>
              triggerMenuItem(features.moreMenuItems, 'shared-voyage-update')
            }
          >
            触发共享航次调整
          </button>
          <button
            type="button"
            onClick={() =>
              triggerMenuItem(
                features.moreMenuItems,
                'shared-container-workbench',
              )
            }
          >
            触发共享箱工作台
          </button>
          <button
            type="button"
            onClick={() =>
              triggerMenuItem(features.moreMenuItems, 'change-history')
            }
          >
            触发历史入口
          </button>
        </div>
      )}
    </SeaExportDetailFeatures>
  );
}

type Harness = {
  rerenderWith: (context: OrderDetailFeaturesContext, key?: string) => void;
};

function renderFeatures(
  context: OrderDetailFeaturesContext,
  mountKey = context.orderFormIdentity,
): Harness {
  const view = render(<App>{renderContribution(context, mountKey)}</App>);
  return {
    rerenderWith: (nextContext, key = nextContext.orderFormIdentity) =>
      view.rerender(<App>{renderContribution(nextContext, key)}</App>),
  };
}

describe('SeaExportDetailFeatures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPush.mockReset();
    mockGetChangeActions.mockResolvedValue({
      data: { canSplit: true, canReassign: true },
    } as never);
  });

  it('HBL 制作按读取权限贡献，审核锁定时仍导航到本票制作页', async () => {
    const ensureWrite = vi.fn(() => false);
    const harness = renderFeatures(
      buildContext({
        businessWritesDisabled: true,
        canOrder: (action) => action === 'read',
        ensureBusinessWriteAllowed: ensureWrite,
      }),
    );
    const item = await screen.findByRole('menuitem', { name: /HBL 制作/ });
    expect(item).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item);
    expect(mockPush).toHaveBeenCalledWith('/orders/sea-export/ord-1/hbl');
    expect(ensureWrite).not.toHaveBeenCalled();
    harness.rerenderWith(buildContext({ canOrder: () => false }));
    expect(
      screen.queryByRole('menuitem', { name: /HBL 制作/ }),
    ).not.toBeInTheDocument();
    await act(async () => {
      await Promise.resolve();
    });
  });

  it('拆票与改配按钮按权限渲染，阻断原因进入 Tooltip', async () => {
    mockGetChangeActions.mockResolvedValue({
      data: {
        canSplit: false,
        splitBlockedReasons: ['该订单已拆票'],
        canReassign: true,
        reassignBlockedReasons: [],
      },
    } as never);
    renderFeatures(buildContext());

    const splitButton = await screen.findByRole('menuitem', { name: /拆票/ });
    // 菜单初次渲染早于动作资格请求完成，等待服务端资格落地后核对两项能力。
    await waitFor(() => {
      expect(splitButton).toHaveAttribute('aria-disabled', 'true');
      expect(
        screen.getByRole('menuitem', { name: /改配/ }),
      ).not.toHaveAttribute('aria-disabled', 'true');
    });

    fireEvent.mouseEnter(screen.getByText('拆票', { exact: true }));
    expect(await screen.findByText('该订单已拆票')).toBeInTheDocument();
  });

  it('无对应操作权限时不渲染拆票或改配按钮', async () => {
    renderFeatures(buildContext({ canOrder: () => false }));

    expect(
      screen.queryByRole('menuitem', { name: /拆票/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /改配/ }),
    ).not.toBeInTheDocument();
    // 挂载期动作资格请求在 act 内落地，避免用例结束后迟到更新
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('拆票跳转经锁单写入口校验，锁单关闭时不导航', async () => {
    mockGetChangeActions.mockResolvedValue({
      data: { canSplit: true, canReassign: true },
    } as never);
    const harness = renderFeatures(
      buildContext({
        businessWritesDisabled: true,
        businessWriteBlockedReason: '订单已锁定',
        ensureBusinessWriteAllowed: () => false,
      }),
    );

    const splitButton = await screen.findByRole('menuitem', { name: /拆票/ });
    expect(splitButton).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(splitButton);
    expect(mockPush).not.toHaveBeenCalledWith('/orders/sea-export/ord-1/split');

    harness.rerenderWith(
      buildContext({
        ensureBusinessWriteAllowed: () => true,
        businessWritesDisabled: false,
      }),
    );
    const enabledButton = await screen.findByRole('menuitem', { name: /拆票/ });
    fireEvent.click(enabledButton);
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/orders/sea-export/ord-1/split'),
    );
  });

  it('改配弹窗成功后要求回填详情表单并重载动作资格', async () => {
    let finishRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    const refreshOrderAndLock = vi.fn(() => refresh);
    const harness = renderFeatures(buildContext({ refreshOrderAndLock }));

    await waitFor(() =>
      expect(
        screen.getByRole('menuitem', { name: /改配/ }),
      ).not.toHaveAttribute('aria-disabled', 'true'),
    );
    expect(mockGetChangeActions).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('menuitem', { name: /改配/ }));
    await waitFor(() =>
      expect(screen.getByTestId('reassign-modal')).toHaveTextContent('true'),
    );

    fireEvent.click(screen.getByRole('button', { name: '弹窗成功' }));
    // 写入后的锁状态重查暂时关闭业务入口，不得提前卸载正在同步的改配会话。
    harness.rerenderWith(
      buildContext({ refreshOrderAndLock, businessWritesDisabled: true }),
    );
    expect(screen.getByTestId('reassign-modal')).toHaveTextContent('true');
    harness.rerenderWith(buildContext({ refreshOrderAndLock }));
    await act(async () => finishRefresh());
    await waitFor(() => {
      expect(refreshOrderAndLock).toHaveBeenCalledExactlyOnceWith({
        resetForm: true,
      });
      expect(mockGetChangeActions).toHaveBeenCalledTimes(2);
    });
  });

  it('业务写入关闭时自动关闭已打开的改配弹窗', async () => {
    const harness = renderFeatures(buildContext());

    const reassign = await screen.findByRole('menuitem', { name: /改配/ });
    await waitFor(() =>
      expect(reassign).not.toHaveAttribute('aria-disabled', 'true'),
    );
    fireEvent.click(reassign);
    await waitFor(() =>
      expect(screen.getByTestId('reassign-modal')).toHaveTextContent('true'),
    );

    harness.rerenderWith(buildContext({ businessWritesDisabled: true }));
    await waitFor(() =>
      expect(screen.getByTestId('reassign-modal')).toHaveTextContent('false'),
    );
  });

  it('修改共享航程按 reassign 权限出现，业务锁关闭已打开的弹窗', async () => {
    const harness = renderFeatures(
      buildContext({ canOrder: (operation) => operation !== 'reassign' }),
    );

    await screen.findByRole('menuitem', { name: /拆票/ });
    fireEvent.click(screen.getByRole('button', { name: '触发共享航次调整' }));
    expect(screen.getByTestId('voyage-modal')).toHaveTextContent('false');
    expect(
      screen.queryByRole('menuitem', { name: /修改共享航程/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '维护共同航程' })).toBeDisabled();
    expect(
      screen.getByText('当前账号无共同航程修改权限，请联系有权限的人员补齐。'),
    ).toBeVisible();

    const ensureAllowed = vi.fn(() => true);
    harness.rerenderWith(
      buildContext({ ensureBusinessWriteAllowed: ensureAllowed }),
    );
    await screen.findByRole('menuitem', { name: /改配/ });
    fireEvent.click(screen.getByRole('button', { name: '维护共同航程' }));
    expect(ensureAllowed).toHaveBeenCalledOnce();
    expect(screen.getByTestId('voyage-modal')).toHaveTextContent('true');

    harness.rerenderWith(
      buildContext({
        businessWritesDisabled: true,
        businessWriteBlockedReason: '订单已锁定',
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('voyage-modal')).toHaveTextContent('false'),
    );
    expect(
      screen.queryByRole('menuitem', { name: /修改共享航程/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '维护共同航程' })).toBeDisabled();
    expect(screen.getByText('订单已锁定')).toBeVisible();

    harness.rerenderWith(
      buildContext({ ensureBusinessWriteAllowed: () => false }),
    );
    fireEvent.click(screen.getByRole('button', { name: '维护共同航程' }));
    expect(screen.getByTestId('voyage-modal')).toHaveTextContent('false');
  });

  it('共享箱工作台缺少运输执行时仅提示，存在时以当前运输执行打开', async () => {
    renderFeatures(
      buildContext({
        order: { id: 'ord-1', orderNo: 'SE-001' } as API.Order,
      }),
    );

    await screen.findByRole('menuitem', { name: /拆票/ });
    fireEvent.click(screen.getByRole('button', { name: '触发共享箱工作台' }));
    expect(screen.getByTestId('shared-container-modal')).toHaveTextContent(
      'false|ord-1|',
    );
  });

  it('共享箱以订单当前运输执行打开，订单身份变化重挂载后立即关闭', async () => {
    const harness = renderFeatures(buildContext());

    await screen.findByRole('menuitem', { name: /拆票/ });
    fireEvent.click(screen.getByRole('button', { name: '触发共享箱工作台' }));
    expect(screen.getByTestId('shared-container-modal')).toHaveTextContent(
      'true|ord-1|TE-1',
    );

    harness.rerenderWith(
      buildContext({
        kind: 'sea-export',
        orderId: 'ord-2',
        order: {
          id: 'ord-2',
          orderNo: 'SE-002',
          seaMasterBill: { transportExecutionId: 'TE-2' },
        } as API.Order,
        orderFormIdentity: 'sea-export:ord-2',
      }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('shared-container-modal')).toHaveTextContent(
        'false|ord-2|',
      ),
    );
  });

  it('refreshTypeState 直接触发动作资格刷新', async () => {
    let boundRefresh: (() => Promise<void>) | undefined;
    render(
      <App>
        <SeaExportDetailFeatures context={buildContext()}>
          {(features) => {
            boundRefresh = features.refreshTypeState;
            return null;
          }}
        </SeaExportDetailFeatures>
      </App>,
    );

    expect(mockGetChangeActions).toHaveBeenCalledTimes(1);
    // 挂载期资格请求先在 act 内落地，再触发手动刷新
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(boundRefresh).toBeDefined());
    await act(async () => {
      await boundRefresh?.();
    });
    expect(mockGetChangeActions).toHaveBeenCalledTimes(2);
  });

  it('贡献关联与记录页签，角标只显示数据所有者的准确数量', async () => {
    // 同批两条去重后排除当前订单，仅剩 1 条。
    mockListSameBatchOrders.mockResolvedValue({
      data: [
        { orderId: 'ord-2', orderNo: 'SE-002' },
        { orderId: 'ord-2', orderNo: 'SE-002' },
        { orderId: 'ord-1', orderNo: 'SE-001' },
      ],
    } as never);

    render(
      <App>
        <SeaExportDetailFeatures context={buildContext()}>
          {(features) => (
            <div>
              {
                buildOrderRecordsSection(
                  { id: 'ord-1', createdAt: '2026-09-01T08:00:00Z' },
                  features.appendTabs,
                ).content
              }
            </div>
          )}
        </SeaExportDetailFeatures>
      </App>,
    );

    // 默认操作记录在前台；三页签齐备。
    expect(screen.getByRole('tab', { name: '操作记录' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('初始建单')).toBeVisible();
    expect(screen.getByRole('tab', { name: /同批订单/ })).toBeVisible();
    expect(screen.getByRole('tab', { name: /拆票与改配记录/ })).toBeVisible();

    // 同批订单去重并排除当前订单后的准确数量。
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /同批订单/ })).toHaveTextContent(
        '1',
      ),
    );
    // 拆票与改配总数未知时不显示数字。
    expect(
      screen.getByRole('tab', { name: /拆票与改配记录/ }),
    ).not.toHaveTextContent('7');

    // 服务端 total 到达后才显示数字。
    fireEvent.click(screen.getByTestId('history-total-trigger'));
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /拆票与改配记录/ }),
      ).toHaveTextContent('7'),
    );
  });

  it('同批订单加载失败时页签不显示角标数字', async () => {
    mockListSameBatchOrders.mockRejectedValue(new Error('后端不可用'));

    render(
      <App>
        <SeaExportDetailFeatures context={buildContext()}>
          {(features) => (
            <div>
              {
                buildOrderRecordsSection(
                  { id: 'ord-1' } as API.Order,
                  features.appendTabs,
                ).content
              }
            </div>
          )}
        </SeaExportDetailFeatures>
      </App>,
    );

    // 页签强制渲染：错误态在未激活页签内也应存在，但角标不显示数字。
    await waitFor(() =>
      expect(screen.getByText('后端不可用')).toBeInTheDocument(),
    );
    expect(screen.queryByText('.ant-badge-count')).toBeNull();
  });
});
