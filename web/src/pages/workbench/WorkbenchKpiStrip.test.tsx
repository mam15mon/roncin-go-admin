import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import NewOrderAction from './NewOrderAction';
import WorkbenchKpiStrip from './WorkbenchKpiStrip';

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
  it('等待概览时展示占位，成功后只合计有权待办并提供相应操作', () => {
    const props = {
      canReadOrders: true,
      todoAccess: { fees: false, abnormal: true },
      onOrders: vi.fn(),
      onTodos: vi.fn(),
      onReceivables: vi.fn(),
    };
    const { rerender } = render(<WorkbenchKpiStrip {...props} />);
    expect(screen.getByText('未锁定 - 票')).toBeInTheDocument();
    expect(screen.getByText('异常 - 件')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '我的作业待办' })).toBeNull();
    rerender(
      <WorkbenchKpiStrip
        {...props}
        overview={{
          hasCommissionEligibility: true,
          orderOverview: {
            activeOrderCount: 12,
            unlockedOrderCount: 7,
            upcomingScheduleCount: 2,
          },
          todos: { unbilledFeeCount: 99, openAbnormalCount: 3 },
          finance: {
            pendingCorrectionApprovalCount: 4,
            pendingCommissionApplicationCount: 99,
          },
        }}
        receivables={{
          total: 24,
          data: [{ billId: 'a', overdueDays: 7 }],
        }}
      />,
    );
    expect(screen.getByText('未锁定 7 票')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('异常 3 件')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('24')).toBeInTheDocument();
    expect(screen.getByText('本页逾期 1 笔')).toBeInTheDocument();
    expect(screen.queryByText(/未建账|提成待审|99/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '进行中协作订单' }));
    fireEvent.click(screen.getByRole('button', { name: '我的作业待办' }));
    fireEvent.click(screen.getByRole('button', { name: '我的待回款账单' }));
    expect(props.onOrders).toHaveBeenCalledOnce();
    expect(props.onTodos).toHaveBeenCalledWith('abnormal');
    expect(props.onReceivables).toHaveBeenCalledOnce();
  });
});
