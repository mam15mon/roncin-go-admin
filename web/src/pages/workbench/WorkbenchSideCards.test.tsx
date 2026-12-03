import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AccountInfoModal from './AccountInfoModal';
import ActionCenterCard from './ActionCenterCard';
import { useWorkbenchTodoAccess } from './useWorkbenchTodoAccess';
import { getWorkbenchActions } from './workbenchActions';

const push = vi.hoisted(() => vi.fn());
vi.mock('@/router/history', () => ({ history: { push } }));

describe('工作台账号与角色摘要', () => {
  it('弹窗展示账号、组织编码、角色和授权数', async () => {
    renderWithApp(
      <AccountInfoModal
        open
        onClose={vi.fn()}
        user={{
          username: 'operator',
          displayName: '王五',
          currentOrganization: { name: '上海公司', code: 'SH01' },
          roleScopes: [
            { roleCode: 'operator', roleName: '操作员' },
            { roleCode: 'reviewer' },
          ],
          permissions: ['system.platform.access'],
        }}
      />,
      { motion: false },
    );

    const dialog = within(
      await screen.findByRole('dialog', { name: '账号与数据边界' }),
    );
    for (const label of [
      'operator',
      '王五',
      'SH01',
      '已分配角色',
      '操作员',
      'reviewer',
      '1 项',
    ]) {
      expect(dialog.getByText(label)).toBeInTheDocument();
    }
    expect(dialog.queryByText('上海公司')).toBeNull();
  });

  it('无角色时显示明确空态', async () => {
    renderWithApp(<AccountInfoModal open onClose={vi.fn()} />, {
      motion: false,
    });
    expect(await screen.findByText('暂无已分配角色')).toBeInTheDocument();
  });
});

function TestActionCenter({
  overview,
  onOpen,
}: {
  overview: API.GetWorkbenchOverviewData;
  onOpen: (kind: string) => void;
}) {
  const access = useWorkbenchTodoAccess();
  return (
    <ActionCenterCard
      actions={getWorkbenchActions(overview, access, false, false)}
      onOpen={onOpen}
    />
  );
}

describe('统一待办与审批', () => {
  const user: API.CurrentUser = {
    currentOrganization: { kind: 2 },
    permissionCapabilities: [
      'business.order.se.read',
      'business.order.se.fee.read',
      'business.order.se.abnormal_case.read',
    ].map((key) => ({ key, dataScope: 'organization' })),
  };

  it('分别打开费用和异常明细，笔数与件数保持独立', () => {
    const onOpen = vi.fn();
    renderWithApp(
      <TestActionCenter
        overview={{
          hasCommissionEligibility: false,
          todos: { unbilledFeeCount: 2, openAbnormalCount: 3 },
        }}
        onOpen={onOpen}
      />,
      { user },
    );
    expect(screen.getByText('2 笔')).toBeInTheDocument();
    expect(screen.getByText('3 件')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: '查看明细' });
    fireEvent.click(buttons[0]);
    expect(onOpen).toHaveBeenLastCalledWith('fees');
    fireEvent.click(buttons[1]);
    expect(onOpen).toHaveBeenLastCalledWith('abnormal');
  });

  it('只有审核权限时忽略无权限的费用和异常计数，显示零待办状态', () => {
    renderWithApp(
      <TestActionCenter
        overview={{
          hasCommissionEligibility: false,
          todos: { unbilledFeeCount: 99, openAbnormalCount: 88 },
        }}
        onOpen={vi.fn()}
      />,
      {
        user: {
          ...user,
          permissionCapabilities: [
            'business.order.se.read',
            'business.order.se.lock',
          ].map((key) => ({ key, dataScope: 'organization' })),
        },
      },
    );
    expect(screen.getByTestId('action-center-card')).toBeVisible();
    expect(screen.getByText('当前暂无待处理事项')).toBeVisible();
    expect(screen.queryByText('99 笔')).toBeNull();
    expect(screen.queryByText('88 件')).toBeNull();
    expect(screen.queryByRole('button', { name: '查看明细' })).toBeNull();
  });

  it('提成仅有读取权限且无待审时保留查看入口', () => {
    renderWithApp(
      <TestActionCenter
        overview={{
          hasCommissionEligibility: false,
          finance: { canReadCommission: true },
        }}
        onOpen={vi.fn()}
      />,
      { user },
    );
    expect(screen.getByText('月度提成申请')).toBeVisible();
    expect(screen.getByText('暂无待审')).toBeVisible();
    expect(screen.getByText('当前暂无待处理事项')).toBeVisible();
    expect(screen.queryByText('提成台账读取权限')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看' }));
    expect(push).toHaveBeenLastCalledWith('/finance/commissions');
  });
});
