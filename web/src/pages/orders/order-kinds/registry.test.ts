import { describe, expect, it } from 'vitest';
import { OrderBusinessType, TradeDirection } from '@/enums.generated';
import { airExportDefinition } from './air-export/definition';
import { airImportDefinition } from './air-import/definition';
import {
  getOrderKindDefinition,
  getOrderKindDefinitionByBusinessType,
  ORDER_KIND_REGISTRY,
} from './registry';
import { seaExportDefinition } from './sea-export/definition';
import { seaImportDefinition } from './sea-import/definition';

describe('订单类型注册表', () => {
  it('注册海运和空运的进出口四类订单', () => {
    expect(Object.keys(ORDER_KIND_REGISTRY)).toEqual([
      'sea-export',
      'sea-import',
      'air-export',
      'air-import',
    ]);
  });

  it.each([
    [
      'sea-export',
      '海运出口',
      OrderBusinessType.BUSINESS_TYPE_SE,
      TradeDirection.TRADE_DIRECTION_EXPORT,
      'sea',
      seaExportDefinition,
    ],
    [
      'sea-import',
      '海运进口',
      OrderBusinessType.BUSINESS_TYPE_SI,
      TradeDirection.TRADE_DIRECTION_IMPORT,
      'sea',
      seaImportDefinition,
    ],
    [
      'air-export',
      '空运出口',
      OrderBusinessType.BUSINESS_TYPE_AE,
      TradeDirection.TRADE_DIRECTION_EXPORT,
      'air',
      airExportDefinition,
    ],
    [
      'air-import',
      '空运进口',
      OrderBusinessType.BUSINESS_TYPE_AI,
      TradeDirection.TRADE_DIRECTION_IMPORT,
      'air',
      airImportDefinition,
    ],
  ] as const)(
    '%s 的业务枚举、方向和路径匹配注册定义',
    (kind, navigationTitle, businessType, tradeDirection, transportMode, definition) => {
      const byKind = getOrderKindDefinition(kind);
      const listPath = `/orders/${kind}`;
      expect(byKind).toBe(definition);
      expect(byKind).toMatchObject({
        kind,
        businessType,
        tradeDirection,
        transportMode,
        title: `${navigationTitle}订单`,
        navigationTitle,
      });
      expect(getOrderKindDefinitionByBusinessType(businessType)).toBe(byKind);
      expect(getOrderKindDefinition(listPath)).toBe(byKind);
      expect(getOrderKindDefinition(`${listPath}/new`)).toBe(byKind);
      expect(getOrderKindDefinition(`${listPath}/ord-1`)).toBe(byKind);
      expect(getOrderKindDefinition(`${listPath}/ord-1/fees`)).toBe(byKind);
    },
  );

  it.each([
    ['空字符串', ''],
    ['未知类型', 'unknown-kind'],
    ['未注册的陆运', 'land'],
    ['未注册的铁路', 'rail'],
    ['未注册路径', '/orders/land/ord-1'],
    ['非订单路径', '/partners'],
    ['undefined', undefined],
  ])('%s 返回 undefined，fail-closed 不做默认兜底', (_name, input) => {
    expect(getOrderKindDefinition(input)).toBeUndefined();
  });

  it('不接受原型属性或数值业务枚举反查路由', () => {
    expect(getOrderKindDefinition('constructor')).toBeUndefined();
    expect(getOrderKindDefinition('toString')).toBeUndefined();
    expect(getOrderKindDefinition('1')).toBeUndefined();
    expect(getOrderKindDefinition('/orders/1')).toBeUndefined();
  });

  it('按业务枚举反查未注册类型返回 undefined', () => {
    expect(
      getOrderKindDefinitionByBusinessType(
        OrderBusinessType.BUSINESS_TYPE_LAND,
      ),
    ).toBeUndefined();
    expect(
      getOrderKindDefinitionByBusinessType(
        OrderBusinessType.BUSINESS_TYPE_RAIL,
      ),
    ).toBeUndefined();
    expect(getOrderKindDefinitionByBusinessType(0)).toBeUndefined();
  });
});
