import type { ManifestPermissionKey } from '@/permissions.generated';

/** 后端分组路径是权限模块、业务线和功能归属的唯一来源。 */
export function getPermissionGroupSegments(group?: string): string[] {
  const segments = (group || '其他功能')
    .split('·')
    .map((segment) => segment.trim())
    .filter(Boolean);
  return segments.length ? segments : ['其他功能'];
}

export const feeLedgerRead = 'system.finance.fee.read';
export const feeRateOverride =
  'system.finance.order_fee.exchange_rate.override';
export const feeTaxEdit = 'system.finance.order_fee.tax_rate.edit';
export const billCreate = 'system.finance.bill.create';
export const nettingCreate = 'system.finance.netting.create';

const sensitiveKeys = new Set<string>([
  feeRateOverride,
  feeTaxEdit,
  'system.finance.exchange_rate.create',
  'system.finance.exchange_rate.update',
  'system.finance.exchange_rate.disable',
  'system.finance.fee_setting.update',
  'system.finance.bill.configure',
  'system.finance.bill.update',
  'system.finance.invoice.update',
  'system.finance.invoice.exempt',
  'system.finance.cashflow.update',
  'system.finance.commission.configure',
  'system.finance.commission.manage',
  'system.organization.update',
  'system.user.create',
  'system.user.update',
  'system.user.authorize_dingtalk',
  'system.user.reset_password',
  'business.partner.blacklist',
] satisfies ManifestPermissionKey[]);

export function isSensitivePermission(key = '', name = '') {
  return (
    sensitiveKeys.has(key) ||
    /\.(delete|void|lock)$/.test(key) ||
    /^system\.role\.(create|update)$/.test(key) ||
    /删除|作废|红冲|撤销|锁单|解锁|办理离职|重置密码/.test(name)
  );
}

export const permissionWorkspaceLabels = {
  company: '公司',
  system: '系统',
  shared: '共用',
};

export type PermissionWorkspace = keyof typeof permissionWorkspaceLabels;

const systemOnlyKeys = new Set<string>([
  'system.user.delete',
  'system.user.authorize_dingtalk',
  'system.user.dingtalk_directory.sync',
  'system.user.reset_password',
  'system.notification.preview',
  'system.notification.test_send',
] satisfies ManifestPermissionKey[]);

/** 字典展示口径同步 access.PermissionAllowedInWorkspace，角色候选仍以有效授权为准。 */
export function getPermissionWorkspace(key = ''): PermissionWorkspace {
  if (
    key.startsWith('business.') ||
    (key.startsWith('system.finance.') &&
      !key.startsWith('system.finance.fee_setting.')) ||
    key.startsWith('system.master_data.number_rule.')
  ) {
    return 'company';
  }
  if (
    systemOnlyKeys.has(key) ||
    (key.startsWith('system.master_data.') && !key.endsWith('.read'))
  ) {
    return 'system';
  }
  return 'shared';
}
