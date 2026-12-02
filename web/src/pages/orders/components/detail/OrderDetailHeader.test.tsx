import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OrderAllowedAction } from '@/enums.generated';
import OrderDetailHeader from './OrderDetailHeader';

vi.mock('@/app/access', () => ({
  useAccess: () => ({ canOperateOrganization: () => true }),
}));
vi.mock('./UnlockRequestHistoryModal', () => ({
  default: ({ open }: { open: boolean }) =>
    open ? (
      <div role="dialog" aria-label="解锁记录">
        解锁历史
      </div>
    ) : null,
}));

function renderHeader(
  canReadAbnormal: boolean,
  overrides: Partial<ComponentProps<typeof OrderDetailHeader>> = {},
) {
  const onOpenAbnormalCase = vi.fn();
  renderWithApp(
    <OrderDetailHeader
      kind="sea-export"
      navigationTitle="海运出口"
      orderId="order-1"
      order={{ id: 'order-1', orderNo: 'SE001', organizationId: 'org-1' }}
      saving={false}
      canManageFee={false}
      canReadAttachments={false}
      canCreatePod={false}
      canReadAbnormal={canReadAbnormal}
      moreMenuItems={[]}
      hasAction={() => false}
      onSave={vi.fn()}
      onOpenReleasePod={vi.fn()}
      onOpenAttachments={vi.fn()}
      onOpenAbnormalCase={onOpenAbnormalCase}
      lockState={{ isLocked: true }}
      lockStateLoading={false}
      lockStateError={null}
      businessWritesDisabled
      businessWriteBlockedReason="订单已锁定"
      onRetryLockState={vi.fn().mockResolvedValue(null)}
      onSynchronizeLockChange={vi.fn().mockResolvedValue(undefined)}
      {...overrides}
    />,
  );
  return onOpenAbnormalCase;
}

describe('订单详情异常查看入口', () => {
  it('仅查看权限且订单锁定时仍可打开面板', () => {
    const open = renderHeader(true);
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    const button = screen.getByRole('menuitem', { name: /异常情况/ });
    expect(button).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('没有查看权限则隐藏入口', () => {
    renderHeader(false);
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    expect(
      screen.queryByRole('menuitem', { name: /异常情况/ }),
    ).not.toBeInTheDocument();
  });
});

describe('订单详情页头操作层级', () => {
  it.each([
    { canEdit: true, dirty: true, visible: true },
    { canEdit: true, dirty: false, visible: false },
    { canEdit: false, dirty: true, visible: false },
  ])(
    '编辑权限为 $canEdit、脏状态为 $dirty 时，未保存提示可见为 $visible',
    ({ canEdit, dirty, visible }) => {
      renderHeader(false, {
        hasAction: (action) =>
          canEdit && action === OrderAllowedAction.ORDER_ALLOWED_ACTION_EDIT,
        dirty,
      });

      const tag = screen.queryByText('未保存');
      if (visible) {
        expect(tag).toHaveClass('ant-tag-warning');
        expect(tag?.nextElementSibling).toContainElement(
          screen.getByRole('button', { name: /保存/ }),
        );
      } else {
        expect(tag).not.toBeInTheDocument();
      }
    },
  );

  it('桌面动作与标题同行，仅保存使用主按钮，低频操作收进分组菜单', () => {
    const onSave = vi.fn();
    const onReset = vi.fn();
    const openPod = vi.fn();
    const openAttachments = vi.fn();
    renderHeader(true, {
      canManageFee: true,
      canReadAttachments: true,
      canCreatePod: true,
      hasAction: () => true,
      lockState: {
        isLocked: false,
        canLock: true,
        orderVersion: '1',
        feeContentVersion: '1',
        feeContentFingerprint: 'snapshot',
      },
      businessWritesDisabled: false,
      businessWriteBlockedReason: undefined,
      onSave,
      onReset,
      onOpenReleasePod: openPod,
      onOpenAttachments: openAttachments,
      businessMenuItems: [{ key: 'split', label: '拆票', disabled: true }],
    });
    const area = document.querySelector(
      '.roncin-page-header-extra',
    ) as HTMLElement;
    expect(
      within(area)
        .getAllByRole('button')
        .map((button) => button.textContent?.trim()),
    ).toEqual(['费用录入', '附件', '锁定订单', '保存', '更多操作']);
    expect(area.querySelectorAll('.ant-btn-primary')).toHaveLength(1);
    expect(
      document.querySelector('.roncin-page-header-actions-row'),
    ).toBeNull();
    expect(screen.getByText(/未锁定/).closest('.ant-tag')).not.toHaveClass(
      'ant-tag-success',
    );
    fireEvent.click(screen.getByRole('button', { name: /保存/ }));
    expect(onSave).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /附件/ }));
    expect(openAttachments).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    expect(screen.getByRole('menuitem', { name: '拆票' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(
      document.querySelectorAll('.ant-dropdown-menu-item-divider'),
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole('menuitem', { name: /放货凭证/ }));
    expect(openPod).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /重置修改/ }));
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('锁定时保存、导出和重置保持禁用，异常查看及解锁记录可用', () => {
    const openAttachments = vi.fn();
    renderHeader(true, {
      hasAction: () => true,
      canCreatePod: true,
      canReadAttachments: true,
      onOpenAttachments: openAttachments,
      onReset: vi.fn(),
    });
    expect(screen.getByRole('button', { name: /保存/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /附件/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /附件/ }));
    expect(openAttachments).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    expect(screen.getByRole('menuitem', { name: /放货凭证/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: /重置修改/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /解锁记录/ }));
    expect(
      screen.getByRole('dialog', { name: '解锁记录' }),
    ).toBeInTheDocument();
  });

  it('没有附件读取权限时隐藏附件入口', () => {
    renderHeader(false);
    expect(
      screen.queryByRole('button', { name: /附件/ }),
    ).not.toBeInTheDocument();
  });

  it('类型扩展贡献的读取入口在审核锁定时仍可使用', () => {
    const open = vi.fn();
    renderHeader(false, {
      businessMenuItems: [
        { key: 'hbl-production', label: 'HBL 制作', onClick: open },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    const item = screen.getByRole('menuitem', { name: 'HBL 制作' });
    expect(item).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item);
    expect(open).toHaveBeenCalledOnce();
  });

  it('单证制作直接展示在页头，锁定时仍能进入只读制作页且不混入更多菜单', () => {
    const openMaster = vi.fn();
    const openHouse = vi.fn();
    renderHeader(false, {
      documentMenuItems: [
        { key: 'mawb', label: 'MAWB 制作归档', onClick: openMaster },
        { key: 'hawb', label: 'HAWB 制作', onClick: openHouse },
      ],
    });
    const button = screen.getByRole('button', { name: /单证制作/ });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('menuitem', { name: 'MAWB 制作归档' }));
    expect(openMaster).toHaveBeenCalledOnce();
    expect(openHouse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /更多操作/ }));
    const moreMenu = screen
      .getByRole('menuitem', { name: /解锁记录/ })
      .closest('[role="menu"]') as HTMLElement;
    expect(
      within(moreMenu).queryByRole('menuitem', { name: 'HAWB 制作' }),
    ).not.toBeInTheDocument();
  });

  it('未贡献有权限的单证目标时不展示空的单证制作菜单', () => {
    renderHeader(false, { documentMenuItems: [] });
    expect(screen.queryByRole('button', { name: /单证制作/ })).toBeNull();
  });
});
