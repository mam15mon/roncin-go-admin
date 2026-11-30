import { describe, expect, it } from 'vitest';
import access from '@/access';
import { enterpriseResourceTabs } from '@/router/workspaceTabs';
import {
  buildWorkspaceMenus,
  resolveWorkspaceMenuKey,
  toMobileWorkspaceMenus,
} from './workspaceMenus';

function menusFor(permissions: string[], isPlatform = false) {
  return buildWorkspaceMenus(
    access({
      currentUser: {
        id: 'u',
        permissionCapabilities: permissions.map((key) => ({
          key,
          dataScope: 'all',
        })),
        roleScopes: [{ roleCode: 'tester' }],
        currentOrganization: { id: 'org', kind: isPlatform ? 1 : 2 },
      },
    }),
  );
}
describe('工作区共享导航菜单', () => {
  it('公司权限精准筛选并映射相同路径、中文名、图标；无权限无空组', () => {
    const none = menusFor([]);
    expect(toMobileWorkspaceMenus(none)).toEqual([]);
    const menus = menusFor([
      'business.partner.read',
      'business.enterprise_resource.read',
      'system.master_data.currency.read',
    ]);
    // 使用真实access函数，权限码必须匹配服务端生成清单。
    expect(menus.enterpriseResourceItems.map((item) => item.key)).toEqual([
      '/partners/customers',
      '/partners/suppliers',
      '/partners/foreign-agents',
      '/enterprise-resources/config',
    ]);
    const mobile = toMobileWorkspaceMenus(menus);
    for (const group of mobile) {
      const originals =
        group.key === 'workspace-enterprise'
          ? menus.enterpriseResourceItems
          : menus.settingsItems;
      expect(group.children).toEqual(
        originals.map((item) => ({
          key: item.key,
          path: item.key,
          name: item.label,
          icon: item.icon,
        })),
      );
    }
  });
  it('系统工作区权限与query高亮同一来源，不选另一个设置tab', () => {
    const menus = menusFor(
      ['system.platform.access', 'system.user.read'],
      true,
    );
    expect(menus.settingsItems.map(({ key }) => key)).toEqual([
      '/admin?tab=users',
    ]);
    expect(menusFor(['system.platform.access'], true).settingsItems).toEqual(
      [],
    );
    expect(
      menusFor(['system.platform.access', 'system.user.update'], true)
        .settingsItems,
    ).toEqual([]);
    expect(menusFor(['system.permission.read'], true).settingsItems).toEqual(
      [],
    );
    expect(
      menusFor([
        'system.platform.access',
        'system.permission.read',
      ]).settingsItems.map(({ key }) => key),
    ).toEqual(['/admin?tab=permissions']);
    expect(resolveWorkspaceMenuKey('/admin', '?tab=users&extra=1', menus)).toBe(
      '/admin?tab=users',
    );
    expect(resolveWorkspaceMenuKey('/admin', '', menus)).toBeUndefined();
    expect(
      resolveWorkspaceMenuKey('/admin', '?tab=unknown', menus),
    ).toBeUndefined();
    expect(
      resolveWorkspaceMenuKey('/partners/customers/detail', '', menus),
    ).toBeUndefined();
    const onlyUsers = menusFor(['system.user.update'], true);
    expect(resolveWorkspaceMenuKey('/admin', '', onlyUsers)).toBeUndefined();
  });
  it('汇率与费用设置遵循各自工作区权限，移动菜单可直达', () => {
    const keys = [
      'system.finance.exchange_rate.read',
      'system.finance.fee_setting.read',
    ];
    const company = menusFor(keys);
    expect(company.settingsItems).toMatchObject([
      { key: '/finance/exchange-rates', label: '汇率管理' },
      { key: '/finance/fee-settings', label: '费用设置' },
    ]);
    expect(toMobileWorkspaceMenus(company)).toMatchObject([
      {
        name: '设置中心',
        children: [
          { path: '/finance/exchange-rates' },
          { path: '/finance/fee-settings' },
        ],
      },
    ]);
    expect(menusFor(keys, true).settingsItems).toMatchObject([
      { key: '/finance/fee-settings' },
    ]);
    expect(menusFor(keys.slice(0, 1)).settingsItems).toMatchObject([
      { key: '/finance/exchange-rates' },
    ]);
  });
  it('企业资源导航共享清单不含退役标签且存续类型不重编号', () => {
    expect(enterpriseResourceTabs.map(({ key, type }) => [key, type])).toEqual([
      ['addresses', 1],
      ['remarks', 2],
      ['images', 3],
      ['consignees', 6],
      ['shippers', 5],
      ['notify-parties', 7],
    ]);
    const menus = menusFor(['business.enterprise_resource.read']);
    expect(JSON.stringify(menus)).not.toContain('标签管理');
    expect(JSON.stringify(toMobileWorkspaceMenus(menus))).not.toContain(
      '标签管理',
    );
  });
});
