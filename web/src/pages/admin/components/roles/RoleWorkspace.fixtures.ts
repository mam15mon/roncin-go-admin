import { AuthOrganizationKind } from '@/enums.generated';

type FixtureItem = [string, string, string, string[]?];

const orders = (
  line: 'se' | 'si' | 'ae' | 'ai',
  label: string,
): FixtureItem[] => {
  const key = (op: string) => `business.order.${line}.${op}`;
  const orderGroup = `订单管理 · ${label} · 订单`;
  const feeGroup = `订单管理 · ${label} · 费用`;
  return [
    [key('read'), `${label} 查看订单`, orderGroup],
    [key('create'), `${label} 新建订单`, orderGroup, [key('read')]],
    [key('update'), `${label} 编辑订单`, orderGroup, [key('read')]],
    [key('fee.read'), `${label} 查看单票订单费用`, feeGroup, [key('read')]],
    [
      key('fee.create'),
      `${label} 新增单票订单费用`,
      feeGroup,
      [key('read'), key('fee.read')],
    ],
    [
      key('fee.update'),
      `${label} 编辑单票订单费用`,
      feeGroup,
      [key('read'), key('fee.read')],
    ],
    [
      key('fee.delete'),
      `${label} 删除单票订单费用`,
      feeGroup,
      [key('read'), key('fee.read')],
    ],
    [
      key('lock'),
      `${label} 审核锁单与费用补审`,
      orderGroup,
      [key('read'), key('fee.read')],
    ],
  ];
};

const business: FixtureItem[] = [
  ...orders('se', '海运出口'),
  ...orders('ae', '空运出口'),
  ['business.partner.read', '查看往来单位', '业务资料 · 往来单位'],
  [
    'business.partner.create',
    '新建往来单位',
    '业务资料 · 往来单位',
    ['business.partner.read'],
  ],
  [
    'business.partner.update',
    '编辑往来单位',
    '业务资料 · 往来单位',
    ['business.partner.read'],
  ],
  [
    'system.finance.fee.read',
    '查看公司财务费用总台账',
    '费用管理 · 费用总台账',
  ],
  [
    'system.finance.order_fee.exchange_rate.override',
    '调整单票订单费用汇率',
    '费用管理 · 汇率',
  ],
  [
    'system.finance.order_fee.tax_rate.edit',
    '调整单票订单费用税率',
    '费用管理 · 税率',
  ],
  ['system.finance.bill.read', '查看公司应收应付账单', '费用管理 · 账单'],
  [
    'system.finance.bill.create',
    '汇总费用建立账单',
    '费用管理 · 账单',
    ['system.finance.bill.read'],
  ],
  ['system.finance.netting.read', '查看公司对冲记录', '费用管理 · 对冲'],
  [
    'system.finance.netting.create',
    '办理应收应付对冲',
    '费用管理 · 对冲',
    ['system.finance.netting.read'],
  ],
];

const companyManagementPermissions: FixtureItem[] = [
  ...orders('si', '海运进口'),
  ...orders('ai', '空运进口'),
  [
    'business.enterprise_resource.read',
    '查看资源备忘',
    '业务资料 · 企业资源 · 资源备忘',
  ],
  [
    'business.enterprise_resource.create',
    '新建资源备忘',
    '业务资料 · 企业资源 · 资源备忘',
    ['business.enterprise_resource.read'],
  ],
  [
    'business.enterprise_resource.update',
    '编辑资源备忘',
    '业务资料 · 企业资源 · 资源备忘',
    ['business.enterprise_resource.read'],
  ],
  [
    'business.enterprise_resource.delete',
    '删除资源备忘',
    '业务资料 · 企业资源 · 资源备忘',
    ['business.enterprise_resource.read'],
  ],
  [
    'business.partner.assignment_option.read',
    '查看责任人选项',
    '业务资料 · 往来单位 · 责任人',
  ],
  [
    'system.finance.report.read',
    '查看和导出公司财务报表',
    '费用管理 · 财务报表',
  ],
  ['system.master_data.currency.read', '查看币种', '主数据 · 公共字典'],
  [
    'system.master_data.administrative_region.read',
    '查看行政区划',
    '主数据 · 公共字典',
  ],
  ['system.master_data.option.read', '查看订单选项', '主数据 · 公共字典'],
  ['system.master_data.item.read', '查看目录项', '主数据 · 基础目录'],
  ['system.master_data.port.read', '查看港口', '主数据 · 港口'],
  ['system.master_data.airport.read', '查看机场', '主数据 · 机场'],
  ['system.master_data.airline.read', '查看航空公司', '主数据 · 航空公司'],
  ['system.master_data.shipping_line.read', '查看船公司', '主数据 · 船公司'],
  ['system.master_data.number_rule.read', '查看编号规则', '主数据 · 编号规则'],
  [
    'system.master_data.number_rule.create',
    '新建编号规则',
    '主数据 · 编号规则',
    ['system.master_data.number_rule.read'],
  ],
  [
    'system.master_data.number_rule.update',
    '编辑编号规则',
    '主数据 · 编号规则',
    ['system.master_data.number_rule.read'],
  ],
];

const governance: FixtureItem[] = [
  ['system.platform.access', '访问工作台', '系统管理 · 工作台'],
  ['system.organization.read', '查看组织', '系统管理 · 组织'],
  ['system.permission.read', '查看功能权限目录', '系统管理 · 角色与权限'],
  [
    'system.role.read',
    '查看角色与授权',
    '系统管理 · 角色与权限',
    ['system.organization.read', 'system.permission.read'],
  ],
  [
    'system.role.create',
    '新建角色并配置权限',
    '系统管理 · 角色与权限',
    ['system.role.read'],
  ],
  [
    'system.role.update',
    '维护角色与授权',
    '系统管理 · 角色与权限',
    ['system.role.read'],
  ],
];

export const catalog: API.AdminPermission[] = [...governance, ...business].map(
  ([key, name, group, requires]) => ({ key, name, group, requires }),
);
export const companyManagementCatalog: API.AdminPermission[] = [
  ...catalog,
  ...companyManagementPermissions.map(([key, name, group, requires]) => ({
    key,
    name,
    group,
    requires,
  })),
];
export const workspaceRole: API.AdminRole = {
  id: 'role-existing',
  name: '公司财务',
  code: 'finance',
  enabled: true,
  permissionKeys: ['system.platform.access', 'system.finance.fee.read'],
};

export function makeAdmin(
  excluded: string[] = [],
  workspace: 'company' | 'system' = 'company',
  permissionCatalog = catalog,
): API.CurrentUser {
  return {
    id: 'user-1',
    username: 'admin',
    currentOrganization: {
      id: workspace,
      name: workspace === 'system' ? '系统管理' : '上海公司',
      kind:
        workspace === 'system'
          ? AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM
          : AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
    },
    permissionCapabilities: permissionCatalog.flatMap(({ key }) =>
      key &&
      !excluded.includes(key) &&
      (workspace === 'company' ||
        (!key.startsWith('business.') &&
          !key.startsWith('system.finance.') &&
          !key.startsWith('system.master_data.number_rule.')))
        ? [{ key, dataScope: workspace === 'system' ? 'all' : 'organization' }]
        : [],
    ),
  };
}
