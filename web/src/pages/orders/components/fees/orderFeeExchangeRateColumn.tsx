import { LockOutlined, UndoOutlined } from '@ant-design/icons';
import type { ProColumns } from '@ant-design/pro-components';
import { Space, Tag, Tooltip } from 'antd';
import React from 'react';
import { normalizeDecimalInput } from '@/utils/decimal';
import { trimDecimal } from '@/utils/format';
import {
  EXCHANGE_RATE_OVERRIDE_MESSAGE,
  isNewFeeRowKey,
  validExchangeRateOverride,
} from './feeSave';
import type { FeeEditingPermissions } from './orderFeeTablePermissions';
import type { OrderFeeDrafts } from './useOrderFeeDrafts';
import type { OrderFeePreviews } from './useOrderFeePreviews';

type FeeExchangeRateColumnOptions = {
  direction: number;
  financeTermsOnly: boolean;
  canOverrideFeeExchangeRate: boolean;
  canUpdateFees: boolean;
  loadFees?: () => Promise<API.OrderFee[]>;
  feeTermsDisabledReason: FeeEditingPermissions['feeTermsDisabledReason'];
  getDirectionItems: OrderFeeDrafts['getDirectionItems'];
  getDraftRow: OrderFeeDrafts['getDraftRow'];
  previews: Pick<
    OrderFeePreviews,
    'rowPreviews' | 'setRowRateReset' | 'setRowRateOverride'
  >;
};

export function buildFeeExchangeRateColumn({
  direction,
  financeTermsOnly,
  canOverrideFeeExchangeRate,
  canUpdateFees,
  loadFees,
  feeTermsDisabledReason,
  getDirectionItems,
  getDraftRow,
  previews: { rowPreviews, setRowRateReset, setRowRateOverride },
}: FeeExchangeRateColumnOptions): ProColumns<API.OrderFee> {
  return {
    title:
      financeTermsOnly && canOverrideFeeExchangeRate ? (
        <Tooltip title="保存时，同方向同币种的有效费用将采用同一汇率">
          <span>汇率</span>
        </Tooltip>
      ) : (
        '汇率'
      ),
    // 有权限时行内输入写入独立字段 exchangeRateOverride（列偏好经别名仍记为 exchangeRate），
    // 默认为空表示不覆盖；可编辑范围与税率列一致（新增行或未建账可编辑行）。
    dataIndex: canOverrideFeeExchangeRate
      ? 'exchangeRateOverride'
      : 'exchangeRate',
    // 宽度不随权限变化，有无改汇率权限的用户看到相同列宽与表格布局。
    width: 130,
    align: 'right',
    editable: (_, record) =>
      !feeTermsDisabledReason(record, 'exchangeRate', canUpdateFees),
    formItemProps: canOverrideFeeExchangeRate
      ? {
          rules: [
            {
              validator: (_: unknown, value?: string) => {
                const text = normalizeDecimalInput(String(value ?? '').trim());
                return text === '' || validExchangeRateOverride(text)
                  ? Promise.resolve()
                  : Promise.reject(new Error(EXCHANGE_RATE_OVERRIDE_MESSAGE));
              },
            },
          ],
        }
      : undefined,
    fieldProps: canOverrideFeeExchangeRate
      ? (form, config) => {
          // 可编辑单元格只传入 rowKey（行字段路径），按行 key 回查基线或新增草稿。
          const key = String([config.rowKey].flat()[0] ?? '');
          const entity =
            getDirectionItems(direction).find(
              (item) => String(item.id) === key,
            ) ?? getDraftRow(direction, key);
          const currency =
            form.getFieldValue([key, 'currency']) ?? entity?.currency;
          const baseCurrency = entity?.baseCurrency || 'CNY';
          const preview = rowPreviews[key]?.rate;
          const resetting = form.getFieldValue([key, 'useSystemExchangeRate']);
          // 仅已存手工汇率且未换币种的行可改回系统汇率。
          const canReset =
            !isNewFeeRowKey(key) &&
            entity?.exchangeRateSource === 'MANUAL' &&
            currency === entity.currency &&
            currency !== baseCurrency;
          const placeholder = preview
            ? preview.status === 'resolved'
              ? `${preview.rate ?? ''} 系统`
              : preview.status === 'loading'
                ? '获取中…'
                : preview.status === 'missing'
                  ? '请先维护汇率'
                  : '汇率解析失败'
            : entity?.exchangeRate
              ? `${trimDecimal(entity.exchangeRate)} ${
                  entity.exchangeRateSource === 'MANUAL' ? '手工' : '系统'
                }`
              : '系统汇率';
          return {
            // 本币汇率固定为 1，不提供手工覆盖。
            'aria-label': '手工汇率',
            disabled: currency === baseCurrency,
            title: currency === baseCurrency ? '本位币汇率固定为 1' : undefined,
            placeholder:
              currency === baseCurrency
                ? '1'
                : resetting && loadFees
                  ? '保存后恢复系统周汇率'
                  : placeholder,
            allowClear: false,
            style: { textAlign: 'right' },
            styles: { input: { textAlign: 'right' } },
            onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
              event.currentTarget.select();
            },
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              // 填写手工汇率即放弃「改回系统汇率」。
              if (resetting && event.target.value.trim() !== '') {
                setRowRateReset(direction, form, key, false);
              }
              setRowRateOverride(key, event.target.value);
            },
            suffix:
              currency === baseCurrency ? (
                <Tooltip title="本位币汇率固定为 1">
                  <LockOutlined aria-label="本位币汇率固定为 1" />
                </Tooltip>
              ) : canReset ? (
                <Tooltip
                  title={resetting ? '撤销改回系统汇率' : '改回系统汇率'}
                >
                  <UndoOutlined
                    role="button"
                    aria-label={resetting ? '撤销改回系统汇率' : '改回系统汇率'}
                    aria-pressed={Boolean(resetting)}
                    style={{
                      color: resetting ? '#1677ff' : '#8c8c8c',
                      cursor: 'pointer',
                    }}
                    onClick={() =>
                      setRowRateReset(
                        direction,
                        form,
                        key,
                        !resetting,
                        currency,
                      )
                    }
                  />
                </Tooltip>
              ) : undefined,
          };
        }
      : undefined,
    shouldCellUpdate: () => true,
    render: (_, record) => {
      const preview = rowPreviews[String(record.id ?? '')]?.rate;
      if (preview) {
        if (preview.status === 'loading') {
          return <span style={{ color: '#8c8c8c' }}>获取中…</span>;
        }
        if (preview.status === 'missing') {
          return <span style={{ color: '#cf1322' }}>请先维护汇率</span>;
        }
        if (preview.status === 'error') {
          return <span style={{ color: '#cf1322' }}>汇率解析失败</span>;
        }
        return (
          <Space size={4}>
            <span>{preview.rate}</span>
            <Tag color="processing">预览</Tag>
          </Space>
        );
      }
      const reason = feeTermsDisabledReason(record, 'exchangeRate');
      const content = (
        <Space size={4}>
          <span>{trimDecimal(record.exchangeRate)}</span>
          {record.exchangeRateSource === 'MANUAL' && (
            <Tag color="gold">手工</Tag>
          )}
          {record.exchangeRateSource === 'SYSTEM' && (
            <Tag color="blue">系统</Tag>
          )}
        </Space>
      );
      return reason ? (
        <Tooltip title={reason}>
          <span>{content}</span>
        </Tooltip>
      ) : (
        content
      );
    },
  };
}
