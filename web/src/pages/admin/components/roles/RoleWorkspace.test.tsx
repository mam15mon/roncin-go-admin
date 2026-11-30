import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminServiceCreateRole,
  adminServiceListPermissions,
  adminServiceListRoles,
} from '@/services/roncin/adminService';
import RoleWorkspace from './RoleWorkspace';
import { catalog, makeAdmin, workspaceRole } from './RoleWorkspace.fixtures';

vi.mock('@/services/roncin/adminService', () => ({
  adminServiceCreateRole: vi.fn(),
  adminServiceUpdateRole: vi.fn(),
  adminServiceListRoles: vi.fn(),
  adminServiceListPermissions: vi.fn(),
}));

async function open(permissionsToExclude?: string[]) {
  renderWithApp(<RoleWorkspace route={{ mode: 'create' }} />, {
    user: makeAdmin(permissionsToExclude),
    motion: false,
  });
  await screen.findByLabelText('角色名称');
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

function checkbox(name: string) {
  return screen.getByLabelText(name, { selector: 'input[type=checkbox]' });
}

function preview() {
  return within(screen.getByRole('complementary', { name: '角色能力预览' }));
}

describe('角色工作台配置与预览', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminServiceListPermissions).mockResolvedValue({ data: catalog });
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [workspaceRole],
    });
    vi.mocked(adminServiceCreateRole).mockResolvedValue({
      data: { id: 'new-role' },
    });
  });

  it('应用业务员模板时按目标业务线和可授予池勾选，菜单与录改费标记同步更新', async () => {
    await open(['business.partner.update']);
    fireEvent.click(checkbox('空出 AE'));
    fireEvent.click(button('应用模板'));

    expect(checkbox('海运出口 新增单票订单费用')).toBeChecked();
    expect(checkbox('海运出口 编辑单票订单费用')).toBeChecked();
    expect(checkbox('空运出口 编辑单票订单费用')).not.toBeChecked();
    expect(checkbox('海运出口 删除单票订单费用')).not.toBeChecked();
    expect(checkbox('海运出口 审核锁单与费用补审')).not.toBeChecked();
    expect(checkbox('调整单票订单费用汇率')).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: '编辑往来单位' })).toBeNull();

    const nav = within(preview().getByRole('list', { name: '可见导航菜单' }));
    expect(nav.getByText('海运出口')).toBeInTheDocument();
    expect(nav.queryByText('空运出口')).toBeNull();
    expect(nav.getByText('客户')).toBeInTheDocument();
    expect(
      preview().getByLabelText('海运出口录改费：具备'),
    ).toBeInTheDocument();
    expect(
      preview().getByLabelText('空运出口录改费：未具备'),
    ).toBeInTheDocument();
    expect(
      preview().getByText('工作台 · 我的提成：本人自动开放'),
    ).toBeInTheDocument();
  });

  it('财务审核模板覆盖调汇率、调税率和所选业务线锁单补审', async () => {
    await open();
    fireEvent.click(button('财务审核'));
    fireEvent.click(checkbox('海出 SE'));
    fireEvent.click(button('应用模板'));

    expect(checkbox('调整单票订单费用汇率')).toBeChecked();
    expect(checkbox('调整单票订单费用税率')).toBeChecked();
    expect(checkbox('空运出口 审核锁单与费用补审')).toBeChecked();
    expect(checkbox('空运出口 查看单票订单费用')).toBeChecked();
    expect(checkbox('海运出口 审核锁单与费用补审')).not.toBeChecked();
    expect(checkbox('空运出口 编辑订单')).not.toBeChecked();
    expect(checkbox('空运出口 新增单票订单费用')).not.toBeChecked();
    expect(checkbox('空运出口 编辑单票订单费用')).not.toBeChecked();
    expect(checkbox('空运出口 删除单票订单费用')).not.toBeChecked();
    expect(screen.getByText('高危权限 3 项')).toBeInTheDocument();
  });

  it('常规读写全选跳过高危权限，取消前置权限先展示级联并允许保留', async () => {
    await open();
    const module = within(screen.getByRole('region', { name: '订单管理' }));
    fireEvent.click(module.getAllByRole('button', { name: '全选常规读写' })[0]);
    expect(checkbox('海运出口 编辑单票订单费用')).toBeChecked();
    expect(checkbox('海运出口 删除单票订单费用')).not.toBeChecked();
    expect(checkbox('海运出口 审核锁单与费用补审')).not.toBeChecked();

    fireEvent.click(checkbox('海运出口 查看订单'));
    const confirmation = await screen.findByRole('dialog');
    expect(
      within(confirmation).getByText('将同步取消以下 5 项关联权限'),
    ).toBeInTheDocument();
    expect(
      within(confirmation).getByText('海运出口 编辑单票订单费用'),
    ).toBeInTheDocument();
    expect(checkbox('海运出口 查看订单')).toBeChecked();
    fireEvent.click(
      within(confirmation).getByRole('button', { name: '保留勾选' }),
    );
    expect(checkbox('海运出口 编辑单票订单费用')).toBeChecked();
    fireEvent.click(checkbox('海运出口 查看订单'));
    fireEvent.click(await screen.findByText('确认取消权限', { exact: true }));
    expect(checkbox('海运出口 编辑单票订单费用')).not.toBeChecked();
    expect(checkbox('空运出口 编辑单票订单费用')).toBeChecked();
  });

  it('可一键补费用查看与创建账单，补齐后不额外授予订单编辑权', async () => {
    await open();
    fireEvent.click(checkbox('调整单票订单费用汇率'));
    expect(preview().getByText('单票调汇率').parentElement).toHaveTextContent(
      '未具备',
    );
    expect(screen.getByText(/无需勾选订单费用编辑权/)).toBeInTheDocument();
    fireEvent.click(button('补齐费用总台账查看'));

    expect(checkbox('查看公司财务费用总台账')).toBeChecked();
    expect(checkbox('海运出口 编辑单票订单费用')).not.toBeChecked();
    expect(checkbox('海运出口 编辑订单')).not.toBeChecked();
    expect(preview().getByText('单票调汇率').parentElement).toHaveTextContent(
      '具备',
    );
    expect(preview().getByText('费用明细')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '补齐费用总台账查看' }),
    ).toBeNull();

    fireEvent.click(checkbox('办理应收应付对冲'));
    fireEvent.click(button('补齐创建账单'));
    expect(checkbox('汇总费用建立账单')).toBeChecked();
    expect(checkbox('查看公司应收应付账单')).toBeChecked();

    fireEvent.change(screen.getByLabelText('角色名称'), {
      target: { value: '  财务专权  ' },
    });
    fireEvent.click(button('保存角色'));
    await waitFor(() =>
      expect(adminServiceCreateRole).toHaveBeenCalledWith({
        code: '',
        name: '财务专权',
        permissionKeys: [
          'system.platform.access',
          'system.finance.order_fee.exchange_rate.override',
          'system.finance.fee.read',
          'system.finance.netting.create',
          'system.finance.netting.read',
          'system.finance.bill.create',
          'system.finance.bill.read',
        ],
      }),
    );
  });

  it('切换权限筛选只改变可见结果，找回已选项', async () => {
    await open();
    fireEvent.click(checkbox('调整单票订单费用税率'));
    fireEvent.change(screen.getByRole('textbox', { name: '搜索权限' }), {
      target: { value: 'order_fee.tax_rate' },
    });
    expect(
      screen.queryByRole('checkbox', { name: '查看公司财务费用总台账' }),
    ).toBeNull();
    expect(checkbox('调整单票订单费用税率')).toBeChecked();
    fireEvent.change(screen.getByRole('textbox', { name: '搜索权限' }), {
      target: { value: '不存在' },
    });
    expect(screen.getByText('没有匹配的权限')).toBeInTheDocument();
    fireEvent.click(button('清除筛选'));
    expect(checkbox('调整单票订单费用税率')).toBeChecked();
  });
});
