import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hasUnrecoverableTabChanges } from '@/components/layout/tabCloseGuard';
import { history } from '@/router/history';
import {
  adminServiceCreateRole,
  adminServiceListPermissions,
  adminServiceListRoles,
  adminServiceUpdateRole,
} from '@/services/roncin/adminService';
import RoleWorkspace from './components/roles/RoleWorkspace';
import {
  catalog,
  makeAdmin,
  workspaceRole,
} from './components/roles/RoleWorkspace.fixtures';

vi.mock('@/router/history', () => ({ history: { replace: vi.fn() } }));
vi.mock('@/services/roncin/adminService', () => ({
  adminServiceListPermissions: vi.fn(),
  adminServiceCreateRole: vi.fn(),
  adminServiceUpdateRole: vi.fn(),
  adminServiceListRoles: vi.fn(),
}));

async function ready() {
  return screen.findByLabelText('角色名称');
}

function saveRole() {
  fireEvent.click(screen.getByRole('button', { name: '保存角色' }));
}

describe('角色工作台提交与授权边界', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminServiceListPermissions).mockResolvedValue({ data: catalog });
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [workspaceRole],
    });
    vi.mocked(adminServiceCreateRole).mockResolvedValue({
      data: { id: 'role-new' },
    });
    vi.mocked(adminServiceUpdateRole).mockResolvedValue({
      data: { id: 'role-existing' },
    });
  });

  it('编辑保留原角色并提交名称、启停状态及修改后的授权', async () => {
    renderWithApp(
      <RoleWorkspace route={{ mode: 'edit', id: 'role-existing' }} />,
      { user: makeAdmin(), motion: false },
    );
    const name = await ready();
    expect(name).toHaveValue('公司财务');
    fireEvent.change(name, { target: { value: '  财务主管  ' } });
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByLabelText('调整单票订单费用税率'));
    expect(screen.getByText('+1 新增')).toBeInTheDocument();
    saveRole();
    await waitFor(() =>
      expect(adminServiceUpdateRole).toHaveBeenCalledWith(
        { id: 'role-existing' },
        {
          id: 'role-existing',
          name: '财务主管',
          enabled: false,
          permissionKeys: [
            'system.platform.access',
            'system.finance.fee.read',
            'system.finance.order_fee.tax_rate.edit',
          ],
        },
      ),
    );
    expect(adminServiceCreateRole).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(history.replace).toHaveBeenCalledWith('/admin?tab=roles'),
    );
  });

  it('清单裁剪后的角色可继续保存，模板只显示四条业务线', async () => {
    const permissionKeys = [
      'business.order.se.read',
      'business.order.si.read',
      'business.order.ae.read',
      'business.order.ai.read',
    ];
    const permissionCatalog = [
      ...catalog,
      ...[
        ['si', '海运进口'],
        ['ai', '空运进口'],
      ].map(([code, label]) => ({
        key: `business.order.${code}.read`,
        name: `${label} 查看订单`,
        group: `订单管理 · ${label} · 订单`,
      })),
    ];
    vi.mocked(adminServiceListPermissions).mockResolvedValue({
      data: permissionCatalog,
    });
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [{ ...workspaceRole, permissionKeys }],
    });
    renderWithApp(
      <RoleWorkspace route={{ mode: 'edit', id: 'role-existing' }} />,
      { user: makeAdmin([], 'company', permissionCatalog), motion: false },
    );
    const name = await ready();
    const lines = within(screen.getByRole('group', { name: '目标业务线' }));
    const orders = within(screen.getByRole('region', { name: '订单管理' }));
    expect(lines.getAllByRole('checkbox')).toHaveLength(4);
    for (const label of ['海出 SE', '海进 SI', '空出 AE', '空进 AI']) {
      expect(lines.getByRole('checkbox', { name: label })).toBeChecked();
    }
    for (const label of ['海运出口', '海运进口', '空运出口', '空运进口']) {
      expect(
        orders.getByRole('checkbox', { name: `${label} 查看订单` }),
      ).toBeChecked();
    }
    expect(screen.queryByText(/陆运|铁运|铁路|\bland\b|\brail\b/i)).toBeNull();
    expect(screen.queryByText(/当前不可授予的权限/)).toBeNull();

    fireEvent.change(name, { target: { value: '海空运操作' } });
    saveRole();
    await waitFor(() =>
      expect(adminServiceUpdateRole).toHaveBeenCalledWith(
        { id: 'role-existing' },
        {
          id: 'role-existing',
          name: '海空运操作',
          enabled: true,
          permissionKeys,
        },
      ),
    );
  });

  it('复制只带可授予权限，使用新建载荷且不继承角色编码和停用状态', async () => {
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [
        {
          ...workspaceRole,
          enabled: false,
          permissionKeys: [
            ...(workspaceRole.permissionKeys ?? []),
            'system.user.reset_password',
          ],
        },
      ],
    });
    renderWithApp(
      <RoleWorkspace route={{ mode: 'copy', id: 'role-existing' }} />,
      { user: makeAdmin(), motion: false },
    );
    const name = await ready();
    expect(name).toHaveValue('公司财务（副本）');
    expect(
      screen.getByText('已跳过 1 项当前不可授予的源角色权限'),
    ).toBeInTheDocument();
    saveRole();
    await waitFor(() =>
      expect(adminServiceCreateRole).toHaveBeenCalledWith({
        code: '',
        name: '公司财务（副本）',
        permissionKeys: workspaceRole.permissionKeys,
      }),
    );
    expect(adminServiceUpdateRole).not.toHaveBeenCalled();
  });

  it('编辑保留不可授予的原始权限并禁止提交，重置也不会将其静默删除', async () => {
    const unavailable = 'system.user.reset_password';
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [
        {
          ...workspaceRole,
          permissionKeys: [
            ...(workspaceRole.permissionKeys ?? []),
            unavailable,
          ],
        },
      ],
    });
    renderWithApp(
      <RoleWorkspace route={{ mode: 'edit', id: 'role-existing' }} />,
      { user: makeAdmin(), motion: false },
    );
    await ready();
    expect(
      screen.getByText('角色包含当前不可授予的权限，暂不能保存'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重置为基础访问' }));
    expect(screen.getByText(unavailable)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存角色' })).toBeDisabled();
    expect(adminServiceUpdateRole).not.toHaveBeenCalled();
  });

  it('字典首屏失败时不显示可提交表单，重试后恢复', async () => {
    vi.mocked(adminServiceListPermissions).mockImplementationOnce(() =>
      Promise.reject(new Error('请求失败')),
    );
    renderWithApp(<RoleWorkspace route={{ mode: 'create' }} />, {
      user: makeAdmin(),
      motion: false,
    });
    expect(
      await screen.findByText('加载角色或可授予权限失败'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存角色' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    await ready();
    expect(screen.getByRole('checkbox', { name: '访问工作台' })).toBeChecked();
  });

  it('展示权限字段或管理员角色称号不能替代有效能力', async () => {
    const user = {
      ...makeAdmin(),
      permissions: catalog.map(({ key }) => key ?? ''),
      permissionCapabilities: undefined,
      roleScopes: [{ roleCode: 'administrator' }],
    };
    renderWithApp(<RoleWorkspace route={{ mode: 'create' }} />, {
      user,
      motion: false,
    });
    expect(
      screen.getByText('当前工作区没有配置此角色的权限'),
    ).toBeInTheDocument();
    expect(adminServiceListPermissions).not.toHaveBeenCalled();
    expect(adminServiceListRoles).not.toHaveBeenCalled();
  });

  it('取消编辑保留输入，确认放弃后才解除工作区离开守卫', async () => {
    renderWithApp(
      <RoleWorkspace route={{ mode: 'edit', id: 'role-existing' }} />,
      { user: makeAdmin(), motion: false },
    );
    const name = await ready();
    expect(hasUnrecoverableTabChanges('/admin')).toBe(false);
    fireEvent.change(name, { target: { value: '未保存的名称' } });
    expect(hasUnrecoverableTabChanges('/admin')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '返回角色列表' }));
    fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
    expect(name).toHaveValue('未保存的名称');
    expect(history.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '返回角色列表' }));
    fireEvent.click(await screen.findByRole('button', { name: '放弃修改' }));
    await waitFor(() =>
      expect(history.replace).toHaveBeenCalledWith('/admin?tab=roles'),
    );
    expect(hasUnrecoverableTabChanges('/admin')).toBe(false);
  });
});
