import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminServiceCreateRole,
  adminServiceListPermissions,
  adminServiceListRoles,
} from '@/services/roncin/adminService';
import RoleWorkspace from './RoleWorkspace';
import {
  catalog,
  companyManagementCatalog,
  makeAdmin,
  workspaceRole,
} from './RoleWorkspace.fixtures';
import { getTemplateKeys } from './roleTemplates';

vi.mock('@/services/roncin/adminService', () => ({
  adminServiceCreateRole: vi.fn(),
  adminServiceUpdateRole: vi.fn(),
  adminServiceListRoles: vi.fn(),
  adminServiceListPermissions: vi.fn(),
}));

async function open(
  permissionsToExclude?: string[],
  permissionCatalog = catalog,
) {
  vi.mocked(adminServiceListPermissions).mockResolvedValue({
    data: permissionCatalog,
  });
  renderWithApp(<RoleWorkspace route={{ mode: 'create' }} />, {
    user: makeAdmin(permissionsToExclude, 'company', permissionCatalog),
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
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [workspaceRole],
    });
    vi.mocked(adminServiceCreateRole).mockResolvedValue({
      data: { id: 'new-role' },
    });
  });

  it.each(['sales', 'sea', 'air'] as const)(
    '%s 模板不授予企业资源写权限和各品类订单锁权限',
    (template) => {
      const keys = getTemplateKeys(template, ['SE', 'SI', 'AE', 'AI']);
      expect(
        keys.filter((key) =>
          /^business\.(enterprise_resource\.(create|update|delete)|order\.[^.]+\.lock)$/.test(
            key,
          ),
        ),
      ).toEqual([]);
    },
  );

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
    expect(preview().getByText('无权限').parentElement).toHaveTextContent(
      '企业资源',
    );
    for (const line of ['海运出口', '海运进口', '空运出口', '空运进口']) {
      expect(
        preview().getByLabelText(`${line}订单锁单与补审：未具备`),
      ).toBeInTheDocument();
    }
  });

  it('公司管理模板保存企业资源和所选业务线锁单权限并在预览中分别显示', async () => {
    await open([], companyManagementCatalog);
    fireEvent.click(checkbox('查看资源备忘'));
    expect(preview().getByText('仅查看').parentElement).toHaveTextContent(
      '企业资源',
    );
    fireEvent.click(button('公司管理'));
    fireEvent.click(checkbox('海进 SI'));
    fireEvent.click(checkbox('空进 AI'));
    fireEvent.click(button('应用模板'));

    expect(preview().getByText('可维护').parentElement).toHaveTextContent(
      '企业资源',
    );
    expect(preview().getByText('订单锁单与补审')).toBeInTheDocument();
    for (const line of ['海运出口', '空运出口']) {
      expect(checkbox(`${line} 查看订单`)).toBeChecked();
      expect(checkbox(`${line} 查看单票订单费用`)).toBeChecked();
      expect(checkbox(`${line} 审核锁单与费用补审`)).toBeChecked();
      expect(checkbox(`${line} 编辑订单`)).not.toBeChecked();
      expect(
        preview().getByLabelText(`${line}订单锁单与补审：具备`),
      ).toBeInTheDocument();
    }
    for (const line of ['海运进口', '空运进口']) {
      expect(checkbox(`${line} 审核锁单与费用补审`)).not.toBeChecked();
      expect(
        preview().getByLabelText(`${line}订单锁单与补审：未具备`),
      ).toBeInTheDocument();
    }
    for (const name of [
      '查看资源备忘',
      '新建资源备忘',
      '编辑资源备忘',
      '删除资源备忘',
    ]) {
      expect(checkbox(name)).toBeChecked();
    }

    fireEvent.change(screen.getByLabelText('角色名称'), {
      target: { value: '公司管理' },
    });
    fireEvent.click(button('保存角色'));
    await waitFor(() => expect(adminServiceCreateRole).toHaveBeenCalledOnce());
    expect(
      vi
        .mocked(adminServiceCreateRole)
        .mock.calls[0][0].permissionKeys?.toSorted(),
    ).toEqual(
      [
        'system.platform.access',
        'business.enterprise_resource.read',
        'business.enterprise_resource.create',
        'business.enterprise_resource.update',
        'business.enterprise_resource.delete',
        'business.partner.read',
        'business.partner.create',
        'business.partner.update',
        'business.partner.assignment_option.read',
        'system.master_data.currency.read',
        'system.master_data.administrative_region.read',
        'system.master_data.option.read',
        'system.master_data.item.read',
        'system.master_data.port.read',
        'system.master_data.airport.read',
        'system.master_data.airline.read',
        'system.master_data.shipping_line.read',
        'system.master_data.number_rule.read',
        'system.master_data.number_rule.create',
        'system.master_data.number_rule.update',
        'system.finance.fee.read',
        'system.finance.report.read',
        'business.order.se.read',
        'business.order.se.fee.read',
        'business.order.se.lock',
        'business.order.ae.read',
        'business.order.ae.fee.read',
        'business.order.ae.lock',
      ].toSorted(),
    );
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
});
