import { WarningOutlined } from '@ant-design/icons';
import { Flex, Tag, Tooltip, Typography } from 'antd';
import React, { useMemo } from 'react';
import { formatAmount, trimDecimal } from '@/utils/format';

const { Text } = Typography;

type BillGroupNavigatorProps = {
  groups: API.BillBatchPreviewGroup[];
  splitByTaxRate: boolean;
  splitByOrder: boolean;
  activeGroupKey?: string;
  invalidGroupKeys: Set<string>;
  onSelect: (groupKey: string) => void;
};

type PartySection = {
  key: string;
  name: string;
  groups: API.BillBatchPreviewGroup[];
};

function partyName(group: API.BillBatchPreviewGroup) {
  return (
    group.settlementPartyName || group.settlementPartyId || '未命名结算单位'
  );
}

/** 按结算单位分节的账单列表；分节仅是服务端扁平叶子的导航投影，不参与金额或分组判断。 */
export default function BillGroupNavigator({
  groups,
  splitByTaxRate,
  splitByOrder,
  activeGroupKey,
  invalidGroupKeys,
  onSelect,
}: BillGroupNavigatorProps) {
  const sections = useMemo(() => {
    const byParty = new Map<string, PartySection>();
    for (const group of groups) {
      if (!group.groupKey) continue;
      const name = partyName(group);
      const key = group.settlementPartyId || name;
      let section = byParty.get(key);
      if (!section) {
        section = { key, name, groups: [] };
        byParty.set(key, section);
      }
      section.groups.push(group);
    }
    return [...byParty.values()];
  }, [groups]);

  return (
    <nav
      aria-label="账单列表"
      data-bill-navigator
      style={{
        border: '1px solid #f0f0f0',
        borderRadius: 8,
        background: '#fff',
        maxHeight: '58vh',
        overflowY: 'auto',
        scrollbarGutter: 'stable',
      }}
    >
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid #f0f0f0',
          position: 'sticky',
          top: 0,
          background: '#fff',
          zIndex: 1,
        }}
      >
        <Text strong>账单列表</Text>
        <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
          {groups.length} 张
        </Text>
      </div>
      {sections.map((section) => (
        <section key={section.key} style={{ padding: '8px 8px 4px' }}>
          <Text
            strong
            ellipsis={{ tooltip: section.name }}
            style={{ display: 'block', padding: '0 4px 4px', fontSize: 13 }}
          >
            {section.name}
          </Text>
          {section.groups.map((group) => {
            const groupKey = group.groupKey || '';
            const active = groupKey === activeGroupKey;
            const invalid = invalidGroupKeys.has(groupKey);
            const amount =
              `${formatAmount(group.totalAmount)} ${group.currency || ''}`.trim();
            return (
              <button
                key={groupKey}
                type="button"
                title={`${section.name} · ${amount}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => onSelect(groupKey)}
                style={{
                  display: 'block',
                  width: '100%',
                  marginBottom: 4,
                  padding: '6px 8px',
                  border: 0,
                  borderLeft: `3px solid ${active ? '#1677ff' : 'transparent'}`,
                  borderRadius: 4,
                  background: active ? '#e6f4ff' : 'transparent',
                  font: 'inherit',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <Flex align="center" gap={6} wrap>
                  {invalid && (
                    <Tooltip title="必填资料未补全">
                      <WarningOutlined style={{ color: '#d46b08' }} />
                    </Tooltip>
                  )}
                  {splitByOrder && (
                    <Tag style={{ margin: 0 }}>
                      订单 {group.orderNo || group.orderId || '未配置'}
                    </Tag>
                  )}
                  {splitByTaxRate && (
                    <Tag style={{ margin: 0 }}>
                      税率{' '}
                      {group.taxRate
                        ? `${trimDecimal(group.taxRate)}%`
                        : '未配置'}
                    </Tag>
                  )}
                  {!splitByOrder && !splitByTaxRate && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      全部费用
                    </Text>
                  )}
                  <Text
                    strong={active}
                    style={{
                      marginLeft: 'auto',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {amount}
                  </Text>
                </Flex>
              </button>
            );
          })}
        </section>
      ))}
    </nav>
  );
}
