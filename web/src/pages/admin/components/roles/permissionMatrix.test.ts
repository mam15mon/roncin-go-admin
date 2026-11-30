import { describe, expect, it } from 'vitest';
import { buildPermissionMatrix } from './permissionMatrix';

describe('角色权限矩阵分层', () => {
  it('按清单分组，并区分查询、常规办理及高危专权', () => {
    const model = buildPermissionMatrix([
      {
        key: 'system.finance.order_fee.tax_rate.edit',
        group: '费用管理 · 税率',
      },
      {
        key: 'business.order.se.fee.read',
        group: '订单管理 · 海运出口 · 费用',
      },
      {
        key: 'business.order.se.fee.update',
        group: '订单管理 · 海运出口 · 费用',
      },
      {
        key: 'business.order.se.fee.delete',
        group: '订单管理 · 海运出口 · 费用',
      },
      { key: 'system.role.update', group: '系统管理 · 角色与权限' },
      { key: 'business.new.read', group: '新增功能 · 子分组' },
    ]);
    expect(model.modules.map(({ name }) => name)).toEqual([
      '订单管理',
      '费用管理',
      '系统管理',
      '新增功能',
    ]);
    const [orders, finance, admin] = model.modules;
    expect(orders.resources[0].fullPath).toBe('订单管理 · 海运出口 · 费用');
    expect(orders.resources[0].allActions.map(({ level }) => level)).toEqual([
      'read',
      'regular',
      'sensitive',
    ]);
    expect(finance.resources[0].allActions[0].level).toBe('sensitive');
    expect(admin.resources[0].allActions[0].level).toBe('sensitive');
  });
});
