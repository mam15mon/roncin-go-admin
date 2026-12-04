import { describe, expect, it } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import access from './access';

function currentUser(permissions: string[]) {
  return {
    currentUser: {
      currentOrganization: {
        kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
      },
      permissions,
      permissionCapabilities: permissions.map((key) => ({
        key,
        dataScope: 'organization',
      })),
      roleScopes: [{ roleCode: 'role' }],
    } as API.CurrentUser,
  };
}

function currentUserWithSelfScope(permissions: string[]) {
  return {
    currentUser: {
      currentOrganization: {
        kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
      },
      permissions,
      permissionCapabilities: permissions.map((key) => ({
        key,
        dataScope: 'self',
      })),
      roleScopes: [{ roleCode: 'role' }],
    } as API.CurrentUser,
  };
}

function currentUserWithAllScope(permissions: string[]) {
  return {
    currentUser: {
      currentOrganization: {
        kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
      },
      permissions,
      permissionCapabilities: permissions.map((key) => ({
        key,
        dataScope: 'all',
      })),
      roleScopes: [{ roleCode: 'role' }],
    } as API.CurrentUser,
  };
}

function currentUserWithOrganizationKind(
  permissions: string[],
  kind: API.Organization['kind'],
) {
  return {
    currentUser: {
      permissions,
      permissionCapabilities: permissions.map((key) => ({
        key,
        dataScope: 'organization',
      })),
      roleScopes: [{ roleCode: 'role' }],
      currentOrganization: { kind },
    } as API.CurrentUser,
  };
}

describe('组织身份判定（auth/me kind 契约）', () => {
  it('系统管理工作台判定为系统管理组织', () => {
    const result = access(
      currentUserWithOrganizationKind([], 1), // ORGANIZATION_KIND_SYSTEM
    );
    expect(result.isSystemWorkspace).toBe(true);
  });

  it('公司/部门等分支工作台判定为非系统管理组织', () => {
    const company = access(currentUserWithOrganizationKind([], 2)); // ORGANIZATION_KIND_COMPANY
    const department = access(currentUserWithOrganizationKind([], 3)); // ORGANIZATION_KIND_DEPARTMENT
    const anonymous = access(currentUser([]));
    expect(company.isSystemWorkspace).toBe(false);
    expect(department.isSystemWorkspace).toBe(false);
    expect(anonymous.isSystemWorkspace).toBe(false);
  });
});

describe('币种启停权限', () => {
  it.each([
    AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM,
    AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
  ])('工作台 %s 仅凭币种启停权限可维护币种', (kind) => {
    const capabilities = (permissions: string[]) =>
      access(currentUserWithOrganizationKind(permissions, kind));

    expect(
      capabilities(['system.master_data.currency.update'])
        .canUpdateMasterDataCurrencies,
    ).toBe(true);
    expect(
      capabilities(['system.master_data.currency.read'])
        .canUpdateMasterDataCurrencies,
    ).toBe(false);
    expect(
      capabilities([
        'system.finance.fee_setting.update',
        'system.finance.fee_setting.create',
      ]).canUpdateMasterDataCurrencies,
    ).toBe(false);
  });
});

describe('新建订单入口权限（canCreateAnyOrders）', () => {
  it('组织范围且拥有任一业务类型 create 权限时放行新建订单路由', () => {
    const result = access(currentUser(['business.order.se.create']));
    expect(result.canCreateAnyOrders).toBe(true);
  });

  it('只有订单读取权限（如系统管理只读角色）时不得进入新建订单路由', () => {
    const result = access(currentUser(['business.order.se.read']));
    expect(result.canCreateAnyOrders).toBe(false);
  });

  it('无任何订单权限的系统管理用户不得进入新建订单路由', () => {
    const result = access(currentUserWithAllScope([]));
    expect(result.canCreateAnyOrders).toBe(false);
  });

  it('仅有本人数据范围时即使持有 create 权限码也不放行', () => {
    const result = access(
      currentUserWithSelfScope(['business.order.se.create']),
    );
    expect(result.canCreateAnyOrders).toBe(false);
  });
});

describe('删除草稿订单权限（canOrder）', () => {
  it('按当前公司和订单品类判断删除权限', () => {
    const permissions = [
      'business.order.si.delete',
      'business.order.ae.update',
    ];
    const company = access(currentUser(permissions));
    expect(company.canOrder('SI', 'delete')).toBe(true);
    expect(company.canOrder('SE', 'delete')).toBe(false);
    expect(company.canOrder('AE', 'delete')).toBe(false);
    const system = access(
      currentUserWithOrganizationKind(
        permissions,
        AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM,
      ),
    );
    expect(system.canOrder('SI', 'delete')).toBe(false);
  });
});

describe('费用录入工作台权限（canAccessAnyOrderFees）', () => {
  it('持任一业务类型 fee.read 时放行费用录入路由', () => {
    const result = access(
      currentUser(['business.order.se.read', 'business.order.se.fee.read']),
    );
    expect(result.canAccessAnyOrderFees).toBe(true);
  });

  it('仅持 lock 权限的补录审批人同样放行（工作台「前往处理」入口）', () => {
    const result = access(currentUser(['business.order.se.lock']));
    expect(result.canAccessAnyOrderFees).toBe(true);
  });

  it('只有订单读取或创建权限时不得进入费用录入路由', () => {
    const result = access(
      currentUser(['business.order.se.read', 'business.order.se.create']),
    );
    expect(result.canAccessAnyOrderFees).toBe(false);
  });
  it('财务专权需搭配费用读取及同品类订单读取才开放订单费用', () => {
    const finance = [
      'system.finance.fee.read',
      'system.finance.order_fee.tax_rate.edit',
    ];
    expect(access(currentUser(finance)).canAccessAnyOrderFees).toBe(false);
    const result = access(currentUser([...finance, 'business.order.si.read']));
    expect(result.canAccessAnyOrderFees).toBe(true);
    expect(result.canReadOrderFeeWorkbench(2)).toBe(true);
    expect(result.canAccessOrderFees(1)).toBe(false);
    expect(
      access(currentUser([finance[0], 'business.order.si.read']))
        .canAccessAnyOrderFees,
    ).toBe(false);
  });
});

describe('用户页数据源分流权限', () => {
  it('普通组织管理员可读当前组织角色，但无全组织读取与外部成员授权能力', () => {
    const result = access(
      currentUser([
        'system.role.read',
        'system.user.read',
        'system.user.update',
      ]),
    );
    expect(result.canReadRoles).toBe(true);
    expect(result.canReadOrganizations).toBe(false);
    expect(result.canReadUserMemberships).toBe(true);
    expect(result.canManageUserMemberships).toBe(true);
    expect(result.canAuthorizeDingTalkUsers).toBe(false);
  });

  it('全局管理员具备全组织读取、成员关系与外部成员授权能力', () => {
    const result = access(
      currentUserWithAllScope([
        'system.role.read',
        'system.organization.read',
        'system.user.read',
        'system.user.update',
        'system.user.authorize_dingtalk',
      ]),
    );
    expect(result.canReadRoles).toBe(true);
    expect(result.canReadOrganizations).toBe(true);
    expect(result.canReadUserMemberships).toBe(true);
    expect(result.canManageUserMemberships).toBe(true);
    expect(result.canAuthorizeDingTalkUsers).toBe(false);
  });
});

describe('提成导出权限', () => {
  it('组织范围且拥有导出权限时允许显示导出按钮', () => {
    expect(
      access(currentUser(['system.finance.commission.export']))
        .canExportFinanceCommissions,
    ).toBe(true);
  });

  it('只有提成读取权限时不允许显示导出按钮', () => {
    expect(
      access(currentUser(['system.finance.commission.read']))
        .canExportFinanceCommissions,
    ).toBe(false);
  });

  it('已停用的本人范围不能显示组织提成导出按钮', () => {
    expect(
      access(currentUserWithSelfScope(['system.finance.commission.export']))
        .canExportFinanceCommissions,
    ).toBe(false);
  });
});

describe('钉钉通讯录同步权限', () => {
  it('系统工作台且拥有同步权限时可同步人员，并计入用户管理聚合', () => {
    const state = currentUserWithAllScope([
      'system.user.read',
      'system.user.dingtalk_directory.sync',
    ]);
    state.currentUser.currentOrganization = {
      id: 'system',
      name: '系统管理',
      kind: AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM,
    };
    const result = access(state);
    expect(result.canSyncDingTalkDirectory).toBe(true);
    expect(result.canManageUsers).toBe(true);
  });

  it('只有用户读取权限或本人范围时不可管理钉钉邀请', () => {
    expect(
      access(currentUser(['system.user.read'])).canSyncDingTalkDirectory,
    ).toBe(false);
    expect(
      access(currentUserWithSelfScope(['system.user.dingtalk_directory.sync']))
        .canSyncDingTalkDirectory,
    ).toBe(false);
  });
});

describe('角色删除权限', () => {
  it('组织范围且拥有删除权限时允许删除角色，并计入角色管理聚合', () => {
    const result = access(currentUser(['system.role.delete']));
    expect(result.canDeleteRoles).toBe(true);
    expect(result.canManageRoles).toBe(true);
  });

  it('只有删除权限但超出组织范围时不可删除角色', () => {
    expect(
      access(currentUserWithSelfScope(['system.role.delete'])).canDeleteRoles,
    ).toBe(false);
  });
});

describe('权限范围来源一致性', () => {
  it('缺少能力契约时不能使用旧权限与角色范围放行', () => {
    const result = access({
      currentUser: {
        permissions: ['system.user.create'],
        roleScopes: [{ roleCode: 'role' }],
      },
    });
    expect(result.canCreateUsers).toBe(false);
  });
  it('不能借无关权限的 all 范围访问全局用户管理', () => {
    const result = access({
      currentUser: {
        permissionCapabilities: [
          { key: 'system.user.update', dataScope: 'organization' },
          { key: 'system.role.read', dataScope: 'all' },
        ],
        roleScopes: [{ roleCode: 'role' }],
      },
    });
    expect(result.canUpdateUsers).toBe(false);
    expect(result.canManageUserMemberships).toBe(true);
  });
  it('self 能力即使与其他组织能力并存也不允许组织资源', () => {
    const result = access({
      currentUser: {
        permissionCapabilities: [
          { key: 'system.user.create', dataScope: 'self' },
          { key: 'system.finance.bill.read', dataScope: 'self' },
          { key: 'business.order.se.create', dataScope: 'self' },
          { key: 'system.role.read', dataScope: 'all' },
        ],
      },
    });
    expect(result.canCreateUsers).toBe(false);
    expect(result.canReadFinanceBills).toBe(false);
    expect(result.canCreateAnyOrders).toBe(false);
  });
});
