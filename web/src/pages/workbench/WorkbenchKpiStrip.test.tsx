import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import NewOrderAction from './NewOrderAction';
import WorkbenchKpiStrip from './WorkbenchKpiStrip';
import { getWorkbenchActions } from './workbenchActions';

const push = vi.hoisted(() => vi.fn());
vi.mock('@/router/history', () => ({ history: { push } }));

const user: API.CurrentUser = {
  currentOrganization: {
    id: 'company-1',
    kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
  },
};

function renderNewOrder(permissions: string[]) {
  return renderWithApp(<NewOrderAction />, {
    motion: false,
    user: {
      ...user,
      permissionCapabilities: permissions.map((key) => ({
        key,
        dataScope: 'organization',
      })),
    },
  });
}

describe('新建订单操作', () => {
  it('只有读取权限时不出现新建操作', () => {
    renderNewOrder(['business.order.se.read']);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('仅一个可创建品类时直接跳转', () => {
    renderNewOrder(['business.order.si.create']);
    fireEvent.click(screen.getByRole('button', { name: '新建海运进口订单' }));
    expect(push).toHaveBeenLastCalledWith('/orders/sea-import/new');
  });

  it('多品类菜单只展示有创建权限的品类', async () => {
    renderNewOrder([
      'business.order.se.create',
      'business.order.ai.create',
      'business.order.ae.read',
    ]);
    fireEvent.click(screen.getByRole('button', { name: /新建订单/ }));
    const menu = within(await screen.findByRole('menu'));
    expect(
      menu.getByRole('menuitem', { name: '新建海运出口订单' }),
    ).toBeInTheDocument();
    expect(
      menu.queryByRole('menuitem', { name: '新建空运出口订单' }),
    ).toBeNull();
    fireEvent.click(menu.getByRole('menuitem', { name: '新建空运进口订单' }));
    expect(push).toHaveBeenLastCalledWith('/orders/air-import/new');
  });
});

describe('首屏 KPI', () => {
  const overview: API.GetWorkbenchOverviewData = {
    hasCommissionEligibility: false,
    orderOverview: {
      activeOrderCount: 12,
      unlockedOrderCount: 7,
      upcomingScheduleCount: 2,
    },
    todos: { unbilledFeeCount: 99, openAbnormalCount: 3 },
    finance: {
      pendingCorrectionApprovalCount: 4,
      canReadCommission: true,
      pendingCommissionApplicationCount: 5,
    },
  };
  const todoAccess = { fees: false, abnormal: true };

  it('等待概览时展示占位，四张卡合计有权待办并提供相应操作', () => {
    const props = {
      canReadOrders: true,
      showReceivables: false,
      onOrders: vi.fn(),
      onSchedules: vi.fn(),
      onTodos: vi.fn(),
      onApprovals: vi.fn(),
      onReceivables: vi.fn(),
    };
    const { rerender } = render(
      <WorkbenchKpiStrip
        {...props}
        actions={getWorkbenchActions(undefined, todoAccess, false, false)}
      />,
    );
    expect(screen.getByText('未锁定 - 票')).toBeInTheDocument();
    expect(screen.getByText('作业 -')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '待办与审批' })).toBeNull();

    rerender(
      <WorkbenchKpiStrip
        {...props}
        overview={overview}
        actions={getWorkbenchActions(overview, todoAccess, false, true)}
        showReceivables
        receivables={{ total: 24, data: [{ billId: 'a', overdueDays: 7 }] }}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(4);
    expect(screen.queryByText('99')).toBeNull();
    const orders = screen.getByRole('button', { name: '进行中协作订单' });
    expect(within(orders).getByText('12')).toBeVisible();
    expect(within(orders).getByText('未锁定 7 票')).toBeVisible();
    const schedules = screen.getByRole('button', { name: '7天内临期航次' });
    expect(within(schedules).getByText('2')).toHaveClass('workbench-warning');
    const actions = screen.getByRole('button', { name: '待办与审批' });
    expect(within(actions).getByText('作业 3 · 审批 9')).toBeVisible();
    expect(within(actions).getByText('12')).toBeVisible();
    const receivables = screen.getByRole('button', { name: '我的待回款' });
    expect(within(receivables).getByText('24')).toBeVisible();
    expect(within(receivables).getByText('本页逾期 1 笔')).toHaveClass(
      'workbench-danger',
    );

    for (const metric of [orders, schedules, actions, receivables]) {
      fireEvent.click(metric);
    }
    expect(props.onOrders).toHaveBeenCalledOnce();
    expect(props.onSchedules).toHaveBeenCalledOnce();
    expect(props.onApprovals).toHaveBeenCalledOnce();
    expect(props.onReceivables).toHaveBeenCalledOnce();
    expect(props.onTodos).not.toHaveBeenCalled();
  });

  it('无可见审批待办时直接打开有权作业分类', () => {
    const data = {
      ...overview,
      finance: { pendingCommissionApplicationCount: 99 },
    };
    const onTodos = vi.fn();
    render(
      <WorkbenchKpiStrip
        overview={data}
        canReadOrders={false}
        showReceivables={false}
        actions={getWorkbenchActions(data, todoAccess, false, false)}
        onOrders={vi.fn()}
        onSchedules={vi.fn()}
        onTodos={onTodos}
        onApprovals={vi.fn()}
        onReceivables={vi.fn()}
      />,
    );
    const actions = screen.getByRole('button', { name: '待办与审批' });
    expect(within(actions).getByText('作业 3')).toBeVisible();
    expect(screen.queryByText(/审批 99/)).toBeNull();
    fireEvent.click(actions);
    expect(onTodos).toHaveBeenCalledWith('abnormal');
  });
});
