import { App, Button, Space, Tag } from 'antd';
import React, { useMemo, useState } from 'react';
import {
  ColumnSettingsEntry,
  type ColumnSettingsField,
  type ColumnSettingsValue,
} from '@/components/ui';
import { history } from '@/router/history';
import {
  clearFeeColumnPreference,
  defaultFeeColumnPreference,
  effectiveFeeColumnDefs,
  type FeeColumnPreference,
  isDefaultFeeColumnPreference,
  loadFeeColumnPreference,
  resolveFeeColumnPreference,
  saveFeeColumnPreference,
} from './feeColumnPreference';
import type { OrderFeeTableTabsProps } from './orderFeeTableTypes';

export function useOrderFeeColumnSettings({
  orderId,
  columnSettingScope,
  feeBillTracking,
  getTableColumns,
  columnEditing,
}: Pick<
  OrderFeeTableTabsProps,
  'orderId' | 'columnSettingScope' | 'feeBillTracking' | 'getTableColumns'
> & {
  columnEditing: boolean;
}) {
  const { message } = App.useApp();
  // 账单号与关联账单财务进度列仅在页面提供关联投影（财务读取权限）时可用。
  const financeAvailable = Boolean(feeBillTracking);

  const columnPreferenceIdentity = JSON.stringify([
    columnSettingScope?.userId ?? '',
    columnSettingScope?.organizationId ?? '',
    financeAvailable,
  ]);
  const loadedColumnPreference = useMemo(
    () =>
      resolveFeeColumnPreference(
        columnSettingScope ? loadFeeColumnPreference(columnSettingScope) : null,
        financeAvailable,
      ),
    [
      columnSettingScope?.userId,
      columnSettingScope?.organizationId,
      financeAvailable,
    ],
  );
  const [columnPreferenceState, setColumnPreferenceState] = useState<{
    identity: string;
    preference: FeeColumnPreference;
  } | null>(null);
  // 切换用户、组织或财务权限时，本次渲染立即使用对应配置，不闪现旧作用域。
  const feeColumnPref =
    columnPreferenceState?.identity === columnPreferenceIdentity
      ? columnPreferenceState.preference
      : loadedColumnPreference;

  /** 统一列设置变更：应收/应付共享；恢复默认等价偏好时清空本地存储。 */
  const handleColumnSettingsChange = (next: ColumnSettingsValue) => {
    // 字段清单来自 feeColumnPreference 域定义，运行时 key 必然属于该联合类型。
    const preference = resolveFeeColumnPreference(
      {
        order: next.order as FeeColumnPreference['order'],
        hidden: next.hidden as FeeColumnPreference['hidden'],
        freeze: next.freeze,
      },
      financeAvailable,
    );
    setColumnPreferenceState({
      identity: columnPreferenceIdentity,
      preference,
    });
    const scope = columnSettingScope ?? {};
    const persisted = isDefaultFeeColumnPreference(preference, financeAvailable)
      ? clearFeeColumnPreference(scope)
      : saveFeeColumnPreference(scope, preference);
    if (!persisted) {
      // 存储失败：表格已应用本次设置，提示未持久化。
      message.error('列设置保存到本地浏览器失败，本次设置仅当前页面生效');
    }
  };

  /** 订单费用列设置元数据：含权限裁剪与必显标记，供统一弹窗消费。 */
  const feeColumnFields: ColumnSettingsField[] = effectiveFeeColumnDefs(
    financeAvailable,
  ).map(({ key, title, lockVisible }) => ({ key, title, lockVisible }));

  const columnToolbar = (
    <Space size={8}>
      {feeBillTracking?.state === 'error' && (
        <Space size={4}>
          <Tag color="error">账单关联加载失败</Tag>
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            onClick={feeBillTracking.onRetry}
          >
            重试
          </Button>
        </Space>
      )}
      {feeBillTracking && (
        <Button
          type="link"
          size="small"
          style={{ padding: 0 }}
          onClick={() => history.push(`/finance/fees/detail/${orderId}`)}
        >
          财务详情
        </Button>
      )}
      <ColumnSettingsEntry
        fields={feeColumnFields}
        value={feeColumnPref}
        onChange={handleColumnSettingsChange}
        onReset={() =>
          handleColumnSettingsChange(
            defaultFeeColumnPreference(financeAvailable),
          )
        }
        disabled={columnEditing || Boolean(getTableColumns)}
        disabledReason={
          columnEditing
            ? '请先保存正在编辑的费用行'
            : '外部自定义列模式下不支持列设置'
        }
      />
    </Space>
  );
  return { feeColumnPref, columnToolbar };
}
