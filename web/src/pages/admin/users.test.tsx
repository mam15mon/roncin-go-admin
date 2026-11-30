import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const accessState = vi.hoisted(() => ({
  value: {
    canReadRoles: true,
    canReadOrganizations: false,
  } as Record<string, boolean>,
}));

const initialStateState = vi.hoisted(() => ({
  model: {
    initialState: {
      currentUser: {
        id: 'user-1',
        currentOrganization: { id: 'org-1', name: '天津分公司', code: 'TJ' },
      },
    },
  },
}));

const serviceMocks = vi.hoisted(() => ({
  listRoles: vi.fn(),
  listOrganizations: vi.fn(),
  listOrganizationRoles: vi.fn(),
  listUsers: vi.fn(),
  terminateUser: vi.fn(),
}));

const locationState = vi.hoisted(() => ({ search: '' }));

const buildUserColumnsState = vi.hoisted(() => ({ calls: [] as any[] }));

const proTableState = vi.hoisted(() => ({
  props: undefined as any,
  // 模拟 ProTable 内部分页状态：页码在页签切换后应回到第一页。
  page: 1,
}));

const userFormModalState = vi.hoisted(() => ({ props: undefined as any }));

vi.mock('@/app/access', () => ({
  useAccess: () => accessState.value,
}));

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => initialStateState.model,
}));

vi.mock('@/router/history', () => ({
  history: {
    replace: vi.fn(),
    location: { pathname: '/admin', search: '', hash: '' },
  },
}));

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {
    ...actual,
    useLocation: () => ({ pathname: '/admin', search: locationState.search }),
  };
});

vi.mock('@ant-design/pro-components', () => ({
  ProTable: (props: any) => {
    proTableState.props = props;
    // 与真实 ProTable 一致：request 沿用当前分页状态，页码重置只能来自
    // 组件经 actionRef.setPageInfo 的显式调用。
    if (props.actionRef) {
      props.actionRef.current = {
        reload: vi.fn(),
        setPageInfo: (info: { current?: number }) => {
          if (info.current !== undefined) {
            proTableState.page = info.current;
          }
        },
      };
    }
    void props.request?.({
      current: proTableState.page,
      pageSize: 20,
      ...props.params,
    });
    return <div />;
  },
}));

vi.mock('@/components/ui', async () => ({
  HintTip: (await import('@/components/ui/hint-tip')).HintTip,
  ReasonButton: (await import('@/components/ui/hint-tip')).ReasonButton,
  ResponsiveProTable: (await import('@ant-design/pro-components')).ProTable,
  SearchFilterTemplate: () => <div />,
}));

vi.mock('antd', async (importOriginal) => {
  const actual = await importOriginal<typeof import('antd')>();
  return {
    ...actual,
    App: { useApp: () => ({ message: { success: vi.fn() } }) },
    Button: ({ children }: { children: React.ReactNode }) => (
      <button type="button">{children}</button>
    ),
    Card: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    Space: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    Typography: { Text: ({ children }: any) => <span>{children}</span> },
    Tabs: ({
      items,
      activeKey,
      onChange,
    }: {
      items: { key: string; label: React.ReactNode }[];
      activeKey?: string;
      onChange?: (key: string) => void;
    }) => (
      <div>
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            data-active={item.key === activeKey}
            onClick={() => onChange?.(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
    ),
  };
});

vi.mock('@/services/roncin/adminService', () => ({
  adminServiceListRoles: serviceMocks.listRoles,
  adminServiceListOrganizations: serviceMocks.listOrganizations,
  adminServiceListOrganizationRoles: serviceMocks.listOrganizationRoles,
  adminServiceListUsers: serviceMocks.listUsers,
  adminServiceTerminateUser: serviceMocks.terminateUser,
}));

vi.mock('./components/users/ResetPasswordModal', () => ({
  default: () => null,
}));

vi.mock('./components/users/UserFormModal', () => ({
  default: (props: any) => {
    userFormModalState.props = props;
    return null;
  },
}));

vi.mock('./components/users/userColumns', () => ({
  buildUserColumns: (deps: any) => {
    buildUserColumnsState.calls.push(deps);
    return [];
  },
}));

import UsersPanel from './users';

describe('UsersPanel 角色与组织数据源按权限分流', () => {
  beforeEach(() => {
    locationState.search = '';
    serviceMocks.listRoles.mockReset();
    serviceMocks.listOrganizations.mockReset();
    serviceMocks.listUsers.mockReset();
    serviceMocks.listUsers.mockResolvedValue({ data: [], total: 0 });
    buildUserColumnsState.calls = [];
    proTableState.page = 1;
    serviceMocks.listRoles.mockResolvedValue({ data: [] });
    serviceMocks.listOrganizations.mockResolvedValue({ data: [] });
  });

  it('普通组织管理员只请求当前组织角色，不发全组织请求', async () => {
    accessState.value = { canReadRoles: true, canReadOrganizations: false };
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    expect(serviceMocks.listRoles).toHaveBeenCalledTimes(1);
    expect(serviceMocks.listOrganizations).not.toHaveBeenCalled();
  });

  it('全局管理员同时请求当前组织角色与全组织列表', async () => {
    accessState.value = { canReadRoles: true, canReadOrganizations: true };
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    expect(serviceMocks.listRoles).toHaveBeenCalledTimes(1);
    expect(serviceMocks.listOrganizations).toHaveBeenCalledTimes(1);
  });

  it('缺少角色读取权限时不请求角色列表', async () => {
    accessState.value = { canReadRoles: false, canReadOrganizations: false };
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    expect(serviceMocks.listRoles).not.toHaveBeenCalled();
    expect(serviceMocks.listOrganizations).not.toHaveBeenCalled();
  });
});

describe('UsersPanel 在职/离职页签数据视图', () => {
  beforeEach(() => {
    locationState.search = '';
    serviceMocks.listRoles.mockReset();
    serviceMocks.listOrganizations.mockReset();
    serviceMocks.listUsers.mockReset();
    serviceMocks.listRoles.mockResolvedValue({ data: [] });
    serviceMocks.listOrganizations.mockResolvedValue({ data: [] });
    serviceMocks.listUsers.mockResolvedValue({ data: [], total: 0 });
    buildUserColumnsState.calls = [];
    proTableState.page = 1;
    userFormModalState.props = undefined;
    accessState.value = { canReadRoles: true, canReadOrganizations: false };
  });

  it('默认展示在职页签，以 enabled=true 请求并保留操作列', async () => {
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    expect(screen.getByRole('button', { name: '已开通' })).toHaveAttribute(
      'data-active',
      'true',
    );
    expect(serviceMocks.listUsers).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      enabled: true,
    });
    expect(buildUserColumnsState.calls.at(-1)?.showActions).toBe(true);
  });

  it('切换离职页签后以 enabled=false 重新请求并隐藏操作列', async () => {
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '离职 / 停用' }));
    });

    expect(screen.getByRole('button', { name: '离职 / 停用' })).toHaveAttribute(
      'data-active',
      'true',
    );
    expect(serviceMocks.listUsers).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      enabled: false,
    });
    expect(buildUserColumnsState.calls.at(-1)?.showActions).toBe(true);
  });

  it('切回在职页签后恢复 enabled=true 请求与操作列', async () => {
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '离职 / 停用' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '已开通' }));
    });

    expect(serviceMocks.listUsers).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: true }),
    );
    expect(buildUserColumnsState.calls.at(-1)?.showActions).toBe(true);
  });

  it('页签切换后回到第一页并以新页签参数请求', async () => {
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });

    // 模拟用户已翻到第 3 页后切换页签
    await act(async () => {
      proTableState.props.actionRef.current.setPageInfo({ current: 3 });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '离职 / 停用' }));
    });

    expect(serviceMocks.listUsers).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      enabled: false,
    });
  });

  it('离职页签下新建用户成功后落回在职页签', async () => {
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '离职 / 停用' }));
    });
    expect(screen.getByRole('button', { name: '离职 / 停用' })).toHaveAttribute(
      'data-active',
      'true',
    );

    // 新建用户（editing 为空）成功后 UserFormModal 触发 onReload
    await act(async () => {
      userFormModalState.props.onReload();
    });

    expect(screen.getByRole('button', { name: '已开通' })).toHaveAttribute(
      'data-active',
      'true',
    );
    expect(serviceMocks.listUsers).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: true, page: 1 }),
    );
  });
});

describe('UsersPanel 待分配人员范围', () => {
  it('系统工作台直接查询无组织待分配人员，切换页签清空选择', async () => {
    accessState.value = {
      isSystemWorkspace: true,
      canReadRoles: false,
      canReadOrganizations: false,
      canAuthorizeDingTalkUsers: true,
    };
    serviceMocks.listUsers.mockResolvedValue({ data: [], total: 0 });
    await act(async () => {
      renderWithClient(<UsersPanel />);
    });
    expect(screen.getByRole('button', { name: '待分配' })).toHaveAttribute(
      'data-active',
      'true',
    );
    expect(serviceMocks.listUsers).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 6 }),
    );
    const selected = {
      id: 'person-1',
      pendingAssignment: true,
      dingtalkLastSyncedAt: '2026-10-09T01:00:00Z',
    };
    await act(async () => {
      proTableState.props.rowSelection.onChange(['person-1'], [selected]);
    });
    expect(proTableState.props.rowSelection.selectedRowKeys).toEqual([
      'person-1',
    ]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '已开通' }));
    });
    expect(proTableState.props.rowSelection).toBeUndefined();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '待分配' }));
    });
    expect(proTableState.props.rowSelection.selectedRowKeys).toEqual([]);
  });
});

describe('按角色查看用户', () => {
  it('从 URL 进入时查询全部角色成员，再按人员状态缩小范围', async () => {
    locationState.search = '?tab=users&roleId=role-1';
    accessState.value = { canReadRoles: true, isSystemWorkspace: true };
    serviceMocks.listRoles.mockResolvedValue({
      data: [{ id: 'role-1', name: '财务审核' }],
    });
    serviceMocks.listUsers.mockClear();
    serviceMocks.listUsers.mockResolvedValue({ data: [], total: 0 });
    renderWithClient(<UsersPanel />);
    expect(
      screen.getByRole('button', { name: '全部角色成员' }),
    ).toHaveAttribute('data-active', 'true');
    expect(serviceMocks.listUsers).toHaveBeenCalledWith({
      roleId: 'role-1',
      page: 1,
      pageSize: 20,
      keyword: undefined,
    });
    expect(screen.queryByRole('button', { name: '待分配' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '离职 / 停用' }));
    expect(serviceMocks.listUsers).toHaveBeenLastCalledWith({
      roleId: 'role-1',
      page: 1,
      pageSize: 20,
      keyword: undefined,
      enabled: false,
    });
    await act(async () => {});
  });

  it('有用户写权限时可通过当前组织角色接口获得筛选候选', async () => {
    locationState.search = '';
    accessState.value = { canReadRoles: false, canCreateUsers: true };
    serviceMocks.listOrganizationRoles.mockResolvedValue({ data: [] });
    renderWithClient(<UsersPanel />);
    await act(async () => {});
    expect(serviceMocks.listOrganizationRoles).toHaveBeenCalledWith({
      organizationId: 'org-1',
    });
  });
});
