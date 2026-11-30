import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminServiceListPermissions,
  adminServiceListRoles,
  adminServiceListUsers,
} from '@/services/roncin/adminService';
import {
  catalog,
  makeAdmin,
  workspaceRole,
} from './components/roles/RoleWorkspace.fixtures';
import RolesPanel from './roles';

vi.mock('@/services/roncin/adminService', () => ({
  adminServiceDeleteRole: vi.fn(),
  adminServiceListPermissions: vi.fn(),
  adminServiceListRoles: vi.fn(),
  adminServiceListUsers: vi.fn(),
}));

const assigned: API.AdminRole = {
  ...workspaceRole,
  id: 'role-assigned',
  name: '财务审核',
  assignmentsCount: 4,
  assignedUsersCount: 2,
  permissionKeys: [
    'business.order.se.lock',
    'system.finance.order_fee.exchange_rate.override',
  ],
};

function user(canReadUsers = true): API.CurrentUser {
  const admin = makeAdmin();
  return {
    ...admin,
    permissionCapabilities: [
      ...(admin.permissionCapabilities ?? []),
      { key: 'system.role.delete', dataScope: 'organization' },
      ...(canReadUsers
        ? [{ key: 'system.user.read', dataScope: 'organization' }]
        : []),
    ],
  };
}

describe('角色列表和成员反查', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminServiceListPermissions).mockResolvedValue({ data: catalog });
    vi.mocked(adminServiceListRoles).mockResolvedValue({
      data: [
        assigned,
        { ...workspaceRole, id: 'role-empty', name: '空角色' },
        {
          ...workspaceRole,
          id: 'role-protected',
          code: 'administrator',
          name: '系统管理员',
        },
      ],
    });
    vi.mocked(adminServiceListUsers).mockResolvedValue({
      total: 1,
      data: [
        {
          id: 'person-1',
          displayName: '张晓',
          status: 1,
          organizations: [
            { organizationId: 'team', organizationName: '财务部' },
          ],
        },
      ],
    });
  });

  it('使用去重人数、中文能力和高危标记，打开成员并以角色 ID 精确查询', async () => {
    renderWithApp(<RolesPanel />, { user: user(), motion: false });
    const row = within(await screen.findByRole('row', { name: /财务审核/ }));
    expect(row.getByText('订单·海出')).toBeInTheDocument();
    expect(row.getByText('财务·调汇率')).toBeInTheDocument();
    expect(row.getByText('共 2 项')).toBeInTheDocument();
    expect(row.getByText('2 项', { exact: true })).toBeInTheDocument();
    expect(row.getByRole('link', { name: '编辑权限' })).toHaveAttribute(
      'href',
      '/admin?tab=roles&roleAction=edit&roleId=role-assigned',
    );
    expect(row.getByRole('link', { name: '复制角色' })).toHaveAttribute(
      'href',
      '/admin?tab=roles&roleAction=copy&roleId=role-assigned',
    );
    expect(row.getByRole('button', { name: '删除' })).toBeDisabled();

    fireEvent.click(
      row.getByRole('button', { name: '查看财务审核成员，已分配 2 人' }),
    );
    const drawer = within(
      await screen.findByRole('dialog', { name: '角色成员 · 财务审核' }),
    );
    await waitFor(() =>
      expect(adminServiceListUsers).toHaveBeenCalledWith({
        roleId: 'role-assigned',
        page: 1,
        pageSize: 20,
      }),
    );
    expect(await drawer.findByText('张晓')).toBeInTheDocument();
    expect(drawer.getByText('财务部')).toBeInTheDocument();
    expect(drawer.getByText('已开通')).toBeInTheDocument();
    expect(
      drawer.getByRole('link', { name: '在用户管理中筛选查看' }),
    ).toHaveAttribute('href', '/admin?tab=users&roleId=role-assigned');
  });

  it('省略人数时显示零，成员仍受用户读取权限限制，保护管理员角色', async () => {
    renderWithApp(<RolesPanel />, { user: user(false), motion: false });
    const empty = within(await screen.findByRole('row', { name: /空角色/ }));
    expect(empty.getByText('0 人')).toBeInTheDocument();
    expect(empty.getByRole('button', { name: '删除' })).toBeEnabled();
    expect(empty.queryByRole('button', { name: '查看成员' })).toBeNull();
    const protectedRole = within(
      screen.getByRole('row', { name: /系统管理员/ }),
    );
    expect(protectedRole.queryByRole('button', { name: '删除' })).toBeNull();
    expect(adminServiceListUsers).not.toHaveBeenCalled();
  });
});
