import type {
  ManifestPermissionKey,
  OrderPermissionOperation,
} from '@/permissions.generated';
import {
  billCreate,
  feeLedgerRead,
  feeRateOverride,
  feeTaxEdit,
  nettingCreate,
} from '../permissionGrouping';

export const basePermission = 'system.platform.access';

export const businessLines = [
  { code: 'SE', label: '海出', name: '海运出口' },
  { code: 'SI', label: '海进', name: '海运进口' },
  { code: 'AE', label: '空出', name: '空运出口' },
  { code: 'AI', label: '空进', name: '空运进口' },
] as const;

export type BusinessLine = (typeof businessLines)[number]['code'];

export function orderKey(
  line: BusinessLine,
  operation: OrderPermissionOperation,
) {
  return `business.order.${line.toLowerCase()}.${operation}`;
}

const orderEntry = [
  'read',
  'create',
  'update',
  'fee.read',
  'fee.create',
  'fee.update',
] as const;
const operations = [
  ...orderEntry,
  'transition',
  'attachment.read',
  'attachment.register',
  'personnel.read',
  'container.read',
  'container.create',
  'container.update',
  'cargo_item.read',
  'cargo_item.create',
  'cargo_item.update',
  'abnormal_case.read',
  'abnormal_case.create',
  'abnormal_case.resolve',
  'release_pod.read',
  'release_pod.create',
  'release_pod.update',
  'release_pod.transition',
] satisfies OrderPermissionOperation[];

const partnerProfile = [
  'business.partner.read',
  'business.partner.create',
  'business.partner.update',
] as const;

const financialReview = [feeLedgerRead, feeRateOverride, feeTaxEdit] as const;
const accounts = [
  feeLedgerRead,
  'system.finance.bill.read',
  billCreate,
  'system.finance.bill.update',
  'system.finance.invoice.read',
  'system.finance.invoice.create',
  'system.finance.invoice.update',
  'system.finance.invoice.exempt',
  'system.finance.cashflow.read',
  'system.finance.cashflow.create',
  'system.finance.verification.read',
  'system.finance.verification.create',
  'system.finance.netting.read',
  nettingCreate,
] as const;

type RoleTemplate = {
  label: string;
  description: string;
  keys: readonly ManifestPermissionKey[];
  orderOperations?: readonly OrderPermissionOperation[];
  lines?: readonly BusinessLine[];
};

export const roleTemplates = {
  sales: {
    label: '业务员',
    description: '订单与费用录改、往来单位维护',
    orderOperations: orderEntry,
    keys: partnerProfile,
  },
  sea: {
    label: '海运操作',
    description: '海运订单执行、货物与费用录改',
    orderOperations: operations,
    lines: ['SE', 'SI'],
    keys: [],
  },
  air: {
    label: '空运操作',
    description: '空运订单执行、货物与费用录改',
    orderOperations: operations,
    lines: ['AE', 'AI'],
    keys: [],
  },
  companyManagement: {
    label: '公司管理',
    description:
      '维护企业资源与客商资料，按业务线锁单和补审，查看公司台账与报表',
    orderOperations: ['read', 'fee.read', 'lock'],
    keys: [
      'business.enterprise_resource.read',
      'business.enterprise_resource.create',
      'business.enterprise_resource.update',
      'business.enterprise_resource.delete',
      ...partnerProfile,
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
      feeLedgerRead,
      'system.finance.report.read',
    ],
  },
  review: {
    label: '财务审核',
    description: '费用查看、专权调汇率税率、锁单与补审',
    orderOperations: ['lock'],
    keys: financialReview,
  },
  accounts: {
    label: '应收应付财务',
    description: '建账、开票和红冲、收付与核销对冲',
    keys: accounts,
  },
  financeLead: {
    label: '财务主管',
    description: '全流程财务办理、周汇率、报表及公司提成',
    orderOperations: ['lock'],
    keys: [
      ...accounts,
      ...financialReview,
      'system.finance.bill.configure',
      'system.finance.cashflow.update',
      'system.finance.verification.delete',
      'system.finance.netting.delete',
      'system.finance.exchange_rate.read',
      'system.finance.exchange_rate.create',
      'system.finance.exchange_rate.update',
      'system.finance.exchange_rate.disable',
      'system.finance.report.read',
      'system.finance.commission.read',
      'system.finance.commission.configure',
      'system.finance.commission.manage',
      'system.finance.commission.export',
    ],
  },
} as const satisfies Record<string, RoleTemplate>;

export type RoleTemplateKey = keyof typeof roleTemplates;

export function getTemplateBusinessLines(templateKey: RoleTemplateKey) {
  const template: RoleTemplate = roleTemplates[templateKey];
  if (!template.orderOperations) return [];
  return businessLines.filter(
    ({ code }) => !template.lines || template.lines.includes(code),
  );
}

export function getTemplateKeys(
  templateKey: RoleTemplateKey,
  lines: BusinessLine[],
) {
  const template: RoleTemplate = roleTemplates[templateKey];
  return [
    basePermission,
    ...template.keys,
    ...getTemplateBusinessLines(templateKey)
      .filter(({ code }) => lines.includes(code))
      .flatMap(({ code }) =>
        (template.orderOperations ?? []).map((op) => orderKey(code, op)),
      ),
  ];
}

export function getPermissionSummary(
  keys: string[],
  catalog: API.AdminPermission[],
) {
  const selected = new Set(keys);
  const result: string[] = [];
  const orderLines = businessLines.filter(({ code }) =>
    keys.some((key) => key.startsWith(`business.order.${code.toLowerCase()}.`)),
  );
  if (orderLines.length)
    result.push(`订单·${orderLines.map(({ label }) => label).join(' / ')}`);
  if (selected.has(feeRateOverride) || selected.has(feeTaxEdit)) {
    const actions = [
      selected.has(feeRateOverride) && '调汇率',
      selected.has(feeTaxEdit) && '调税率',
    ].filter(Boolean);
    result.push(`财务·${actions.join('/')}`);
  }
  const financialActions = [
    ['账单', 'bill'],
    ['开票', 'invoice'],
    ['收付', 'cashflow'],
    ['核销', 'verification'],
    ['对冲', 'netting'],
  ].filter(([, type]) =>
    keys.some((key) => key.startsWith(`system.finance.${type}.`)),
  );
  if (financialActions.length)
    result.push(`财务·${financialActions.map(([label]) => label).join('/')}`);
  if (selected.has(feeLedgerRead)) result.push('财务·费用总台账');
  if (selected.has('system.finance.report.read')) result.push('财务·报表');
  if (selected.has('system.finance.commission.read'))
    result.push('财务·公司提成');
  for (const [prefix, label] of [
    ['system.finance.exchange_rate.', '财务·周汇率'],
    ['system.finance.fee_setting.', '财务·费用设置'],
    ['business.partner.', '往来单位'],
    ['business.enterprise_resource.', '企业资源'],
    ['system.master_data.', '主数据'],
  ]) {
    if (keys.some((key) => key.startsWith(prefix))) result.push(label);
  }
  if (
    keys.some(
      (key) =>
        key.startsWith('system.') &&
        !key.startsWith('system.finance.') &&
        !key.startsWith('system.master_data.') &&
        key !== basePermission,
    )
  )
    result.push('系统管理');
  for (const permission of catalog) {
    if (!permission.key || !selected.has(permission.key) || !permission.group)
      continue;
    const module = permission.group.split('·')[0].trim();
    if (
      !['订单管理', '费用管理', '业务资料', '主数据', '系统管理'].includes(
        module,
      ) &&
      !result.includes(module)
    ) {
      result.push(module);
    }
  }
  if (!result.length && selected.has(basePermission)) result.push('工作台');
  return result;
}
