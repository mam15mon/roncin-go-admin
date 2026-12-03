import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const serviceMocks = vi.hoisted(() => ({
  getOverview: vi.fn(),
  listMyReceivables: vi.fn(),
  listMyRecentOrders: vi.fn(),
  submitApplication: vi.fn(),
  listApplicationCandidates: vi.fn(),
  listMyApplications: vi.fn(),
  getMyApplication: vi.fn(),
}));

const umiState = vi.hoisted(() => ({
  user: {
    id: 'user-1',
    displayName: '张三',
    username: 'zhangsan',
    permissions: [] as string[],
    roleScopes: [] as unknown[],
    currentOrganization: { id: 'org-1', name: '上海公司', code: 'SH01' },
  } as Record<string, unknown>,
  access: {
    canReadSEOrders: true,
    canOperateBusiness: true,
    canAccessPlatform: true,
    canOperateOrganization: () => true,
    canReadFinanceFees: false,
    canReadFinanceBills: false,
    canReadFinanceVerifications: false,
    canReadFinanceCommissions: false,
    canReadPartners: false,
    canReadMasterData: false,
    canOrder: () => true,
  } as Record<string, unknown>,
  historyPush: vi.fn(),
}));

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({ initialState: { currentUser: umiState.user } }),
}));

vi.mock('@/app/access', () => ({
  useAccess: () => umiState.access,
}));

vi.mock('@/router/history', () => ({
  history: { push: umiState.historyPush },
}));

vi.mock('@ant-design/pro-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ant-design/pro-components')>()),
  PageContainer: ({
    title,
    extra,
    children,
  }: {
    title?: React.ReactNode;
    extra?: React.ReactNode;
    children?: React.ReactNode;
  }) => (
    <div>
      <div data-testid="page-title">{title}</div>
      <div data-testid="page-extra">{extra}</div>
      {children}
    </div>
  ),
  ProCard: ({
    title,
    extra,
    children,
    ...rest
  }: {
    title?: React.ReactNode;
    extra?: React.ReactNode;
    children?: React.ReactNode;
  } & Record<string, unknown>) => (
    <div data-testid={rest['data-testid'] as string | undefined}>
      {title ? <div>{title}</div> : null}
      {extra}
      {children}
    </div>
  ),
}));

vi.mock('@/services/roncin/workbenchService', () => ({
  workbenchServicePreviewMyCommissionApplication: vi.fn().mockResolvedValue({
    success: true,
    data: {
      coverageTo: '2026-10-31',
      baseCurrency: 'CNY',
      lines: [{ id: 'line', commissionAmount: '25' }],
      totalCommissionAmount: '25',
    },
  }),
  workbenchServiceGetMyCommissionEstimate: vi.fn().mockResolvedValue({
    success: true,
    data: {
      coverageTo: '2026-11-20',
      baseCurrency: 'CNY',
      totalCommissionAmount: '25',
      lines: [],
    },
  }),
  workbenchServiceGetWorkbenchOverview: (...args: unknown[]) =>
    serviceMocks.getOverview(...args),
  workbenchServiceListMyReceivables: (...args: unknown[]) =>
    serviceMocks.listMyReceivables(...args),
  workbenchServiceListMyRecentOrders: (...args: unknown[]) =>
    serviceMocks.listMyRecentOrders(...args),
  workbenchServiceSubmitMyCommissionApplication: (...args: unknown[]) =>
    serviceMocks.submitApplication(...args),
  workbenchServiceListMyApplicationCandidates: (...args: unknown[]) =>
    serviceMocks.listApplicationCandidates(...args),
  workbenchServiceListMyCommissionApplications: (...args: unknown[]) =>
    serviceMocks.listMyApplications(...args),
  workbenchServiceGetMyCommissionApplication: (...args: unknown[]) =>
    serviceMocks.getMyApplication(...args),
}));

import WorkbenchPage from './index';

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function renderUi() {
  return (
    <App>
      <WorkbenchPage />
    </App>
  );
}

function renderPage() {
  return renderWithClient(renderUi());
}

function overviewResponse(data: API.GetWorkbenchOverviewData) {
  return { success: true, data };
}

beforeEach(() => {
  serviceMocks.listMyApplications.mockResolvedValue({ success: true });
  serviceMocks.listMyReceivables.mockResolvedValue({ success: true });
  umiState.user.currentOrganization = {
    id: 'org-1',
    name: '上海公司',
    code: 'SH01',
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  umiState.access.canReadFinanceCommissions = false;
});

describe('工作台提成门禁', () => {
  it('未分配方案时显示简短提示，仍显示近期订单与待办', async () => {
    const pending = deferred<API.GetWorkbenchOverviewResponse>();
    serviceMocks.getOverview.mockReturnValue(pending.promise);

    renderPage();

    // 资格加载中只展示提成卡标题和占位。
    expect(screen.getByTestId('workbench-loading')).toBeInTheDocument();
    expect(screen.getByText('我的提成')).toBeInTheDocument();
    expect(screen.queryByText('在途回款')).not.toBeInTheDocument();

    pending.resolve(
      overviewResponse({
        hasCommissionEligibility: false,
        recentOrders: [
          {
            orderId: 'o-1',
            orderNo: 'SE2026090001',
            customerName: '客户甲',
            flowStatus: 'BOOKED',
            terminationStatus: 'ACTIVE',
            orderDate: '2026-09-01',
          },
        ],
        todos: { unbilledFeeCount: 2, openAbnormalCount: 0 },
      }) as never,
    );

    await waitFor(() =>
      expect(screen.getByText('SE2026090001')).toBeInTheDocument(),
    );
    expect(
      within(screen.getByTestId('todos-card')).getByText('我的作业待办'),
    ).toBeInTheDocument();
    expect(screen.getByText('暂未配置岗位提成方案')).toBeInTheDocument();
    expect(serviceMocks.getOverview).toHaveBeenCalledTimes(1);
  });

  it('门禁省略时展示无方案说明与工作台公共卡片', async () => {
    const pending = deferred<API.GetWorkbenchOverviewResponse>();
    serviceMocks.getOverview.mockReturnValue(pending.promise);

    renderPage();

    expect(screen.getByText('我的提成')).toBeInTheDocument();

    pending.resolve(
      overviewResponse({
        hasCommissionEligibility: undefined as unknown as boolean,
      }) as never,
    );

    await waitFor(() =>
      expect(screen.getByText('账号与数据边界')).toBeInTheDocument(),
    );
    expect(screen.queryByText(/上海公司/)).not.toBeInTheDocument();
    expect(screen.getByText('快捷入口')).toBeInTheDocument();
    expect(screen.getByText('我的提成')).toBeInTheDocument();
    expect(screen.queryByText('我负责的近期订单')).not.toBeInTheDocument();
    expect(screen.queryByTestId('todos-card')).not.toBeInTheDocument();
    expect(screen.queryByText('财务与审批待办')).not.toBeInTheDocument();
  });

  it('门禁为 true 时展示月度预估与申请入口', async () => {
    serviceMocks.getOverview.mockResolvedValue(
      overviewResponse({ hasCommissionEligibility: true, baseCurrency: 'CNY' }),
    );
    renderPage();
    expect(await screen.findByText('我的提成')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: '立即申请' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('待财务确认')).not.toBeInTheDocument();
  });
});

describe('工作台回款和财务待办', () => {
  const summaryData: API.GetWorkbenchOverviewData = {
    hasCommissionEligibility: true,
    baseCurrency: 'CNY',
  };

  it('待回款卡片和弹窗：逐票原币余额与逾期状态，分页请求', async () => {
    serviceMocks.getOverview.mockResolvedValue(overviewResponse(summaryData));
    serviceMocks.listMyReceivables.mockResolvedValue({
      success: true,
      total: '2',
      data: [
        {
          billId: 'b-1',
          billNo: 'BILL-001',
          settlementPartyName: '客户甲',
          currency: 'USD',
          totalAmount: '10000.00',
          unverifiedAmount: '4000.00',
          dueDate: '2026-08-01',
          overdueDays: 12,
        },
        {
          billId: 'b-2',
          billNo: 'BILL-002',
          settlementPartyName: '客户乙',
          currency: 'EUR',
          totalAmount: '5000.00',
          unverifiedAmount: '500.00',
          dueDate: '2026-12-01',
          overdueDays: 0,
        },
      ],
    });

    renderPage();

    expect(await screen.findByText('逾期 1 笔')).toBeInTheDocument();
    expect(serviceMocks.listMyReceivables).toHaveBeenCalledWith({
      page: 1,
      pageSize: 5,
    });
    fireEvent.click(screen.getByRole('button', { name: '我的待回款账单' }));
    await waitFor(() =>
      expect(serviceMocks.listMyReceivables).toHaveBeenCalledWith({
        page: 1,
        pageSize: 20,
      }),
    );

    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('BILL-001')).toBeInTheDocument();
    // 原币余额按币种并列展示，不合并。
    expect(dialog.getByText('4,000.00 USD')).toBeInTheDocument();
    expect(dialog.getByText('500.00 EUR')).toBeInTheDocument();
    expect(dialog.getByText('逾期 12 天')).toBeInTheDocument();
    expect(dialog.getByText('未逾期')).toBeInTheDocument();
  });
});

describe('工作台财务卡与组织切换', () => {
  it('费用更正补审待办按实时资格出现，读取权限控制冲减与待发摘要', async () => {
    serviceMocks.getOverview.mockResolvedValue(
      overviewResponse({
        hasCommissionEligibility: false,
        finance: {
          canReadCommission: undefined as unknown as boolean,
          canManageCommission: undefined as unknown as boolean,
          pendingCorrectionApprovalCount: 1,
          pendingCorrectionApprovals: [
            {
              requestId: 'req-1',
              businessType: 'SE',
              orderId: 'order-1',
              orderNo: 'SE2026090099',
              feeName: '滞箱费',
              currency: 'CNY',
              amount: '900.00',
              reason: '锁后更正',
              requestedByName: '李四',
              requestedAt: '2026-09-10 10:00:00',
            },
          ],
        },
      }),
    );

    renderPage();

    expect(
      within(await screen.findByTestId('finance-summary-card')).getByText(
        '财务与审批待办',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('1 条待审批')).toBeInTheDocument();
    expect(screen.getByText('SE2026090099')).toBeInTheDocument();
    expect(screen.queryByText('待执行提成冲减')).not.toBeInTheDocument();
    expect(
      screen.queryByText('已确认待发提成（组织范围）'),
    ).not.toBeInTheDocument();

    // 前往处理跳转既有费用录入页，不发明新审批动作。
    fireEvent.click(screen.getByRole('button', { name: '前往处理' }));
    expect(umiState.historyPush).toHaveBeenCalledWith(
      '/orders/sea-export/order-1/fees',
    );
  });

  it('持有提成读取权限时展示待审批申请数量', async () => {
    serviceMocks.getOverview.mockResolvedValue(
      overviewResponse({
        hasCommissionEligibility: false,
        finance: {
          canReadCommission: true,
          canManageCommission: true,
          pendingCommissionApplicationCount: 7,
          pendingCorrectionApprovalCount: 0,
        },
      }),
    );

    renderPage();

    expect(
      within(await screen.findByTestId('finance-summary-card')).getByText(
        '财务与审批待办',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('7 份待审批')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '处理月度提成申请' }));
    expect(umiState.historyPush).toHaveBeenCalledWith('/finance/commissions');
  });

  it('组织切换迟到响应不覆盖当前页面', async () => {
    const org1 = deferred<API.GetWorkbenchOverviewResponse>();
    serviceMocks.getOverview.mockReturnValueOnce(org1.promise);

    const utils = renderPage();
    expect(serviceMocks.getOverview).toHaveBeenCalledTimes(1);

    // 切换组织：旧请求作废，新请求发出。
    const org2 = deferred<API.GetWorkbenchOverviewResponse>();
    serviceMocks.getOverview.mockReturnValueOnce(org2.promise);
    umiState.user.currentOrganization = {
      id: 'org-2',
      name: '成都公司',
      code: 'CD01',
    };
    utils.rerender(
      <QueryClientProvider client={utils.queryClient}>
        {renderUi()}
      </QueryClientProvider>,
    );
    expect(serviceMocks.getOverview).toHaveBeenCalledTimes(2);

    // 旧组织响应迟到：携带提成与月度申请数据，但必须被丢弃。
    org1.resolve(
      overviewResponse({
        hasCommissionEligibility: true,
        baseCurrency: 'USD',
      }) as never,
    );

    // 新组织响应：门禁为假。
    org2.resolve(
      overviewResponse({
        hasCommissionEligibility: false,
        recentOrders: [
          {
            orderId: 'o-2',
            orderNo: 'SE-CD-001',
            customerName: '成都客户',
            flowStatus: 'DRAFT',
            terminationStatus: 'ACTIVE',
          },
        ],
      }) as never,
    );

    await waitFor(() =>
      expect(screen.getByText('SE-CD-001')).toBeInTheDocument(),
    );
    expect(screen.queryByText(/成都公司/)).not.toBeInTheDocument();
    expect(screen.getByText('我的提成')).toBeInTheDocument();
    expect(screen.queryByText('99999.00')).not.toBeInTheDocument();
    expect(screen.queryByText('月度申请')).not.toBeInTheDocument();
    expect(screen.queryByText('88888.00')).not.toBeInTheDocument();
  });
});
