import { LockOutlined, PlusOutlined } from '@ant-design/icons';
import type { ProColumns } from '@ant-design/pro-components';
import { Space, Tag, Tooltip } from 'antd';
import React from 'react';
import { defaultSelectFilterOption } from '@/components/ui';
import { formatDate } from '@/utils/format';
import { RECEIVABLE } from './feeConstants';
import {
  buildFeeTotalColumn,
  buildFeeUnitPriceColumn,
} from './orderFeeAmountColumns';
import { buildFeeExchangeRateColumn } from './orderFeeExchangeRateColumn';
import { buildOptionalFeeColumns } from './orderFeeOptionalColumns';
import { buildFeeQuantityColumn } from './orderFeeQuantityColumn';
import { revalidateQuantity } from './orderFeeTableHelpers';
import type { FeeEditingPermissions } from './orderFeeTablePermissions';
import type { ResolvedOrderFeeTableTabsProps } from './orderFeeTableTypes';
import type { OrderFeeDrafts } from './useOrderFeeDrafts';

type OrderFeeColumnOptions = Pick<
  ResolvedOrderFeeTableTabsProps,
  | 'getTableColumns'
  | 'orderId'
  | 'order'
  | 'billingUnits'
  | 'feeWritesDisabled'
  | 'canUpdateFees'
  | 'canOverrideFeeExchangeRate'
  | 'loadFees'
  | 'feeBillTracking'
  | 'feeSettings'
  | 'settlementParties'
  | 'currencies'
  | 'onOpenQuickAddFee'
  | 'onOpenQuickAddPartner'
> & {
  drafts: Pick<
    OrderFeeDrafts,
    | 'receivableEditable'
    | 'payableEditable'
    | 'getLatestItems'
    | 'getDirectionItems'
    | 'getDraftRow'
    | 'markDirty'
    | 'previews'
  >;
  permissions: Pick<
    FeeEditingPermissions,
    'financeTermsOnly' | 'feeTermsDisabledReason'
  >;
};

export function buildOrderFeeColumns(
  direction: number,
  options: OrderFeeColumnOptions,
): ProColumns<API.OrderFee>[] {
  const { getTableColumns } = options;
  if (getTableColumns) {
    return getTableColumns(direction);
  }
  const isReceivable = direction === RECEIVABLE;

  const {
    orderId,
    order,
    billingUnits,
    feeWritesDisabled,
    canUpdateFees,
    canOverrideFeeExchangeRate,
    loadFees,
    feeBillTracking,
    feeSettings,
    settlementParties,
    currencies,
    onOpenQuickAddFee,
    onOpenQuickAddPartner,
    drafts: {
      receivableEditable,
      payableEditable,
      getLatestItems,
      getDirectionItems,
      getDraftRow,
      markDirty,
      previews,
    },
    permissions: { financeTermsOnly, feeTermsDisabledReason },
  } = options;
  const {
    rowPreviews,
    refreshAmountPreview,
    setRowFeeOptionPreview,
    resolveRowRatePreview,
    setRowRateOverride,
    clearRowRateReset,
  } = previews;
  const columns: ProColumns<API.OrderFee>[] = [
    {
      title: '费用代码',
      dataIndex: 'feeCode',
      width: 100,
      editable: false,
      // 行内编辑预览依赖外部状态，单元格需随组件重渲染刷新。
      shouldCellUpdate: () => true,
      render: (_, record) => {
        const code =
          rowPreviews[String(record.id ?? '')]?.feeCode ??
          record.feeCode ??
          '-';
        const rowKey = String(record.id ?? '');
        const editingKeys = isReceivable ? receivableEditable : payableEditable;
        if (!rowKey || editingKeys.map(String).includes(rowKey)) return code;
        // 只读行：悬停说明不可编辑原因，优先使用服务端返回的阻断原因。
        const reason =
          record.blockedReasons?.join('；') ||
          (!canUpdateFees ? '没有费用编辑权限' : '当前费用不可编辑');
        return (
          <Tooltip title={reason}>
            <Space size={4} data-testid={`fee-readonly-${rowKey}`}>
              <LockOutlined style={{ color: '#8c8c8c' }} />
              <span>{code}</span>
            </Space>
          </Tooltip>
        );
      },
    },
    {
      title: '费用名称',
      dataIndex: 'feeSettingId',
      width: 200,
      formItemProps: {
        rules: [{ required: true, message: '请选择费用项目' }],
      },
      render: (_, record) => record.feeName || '-',
      valueType: 'select',
      fieldProps: (form, { rowKey }) => ({
        showSearch: true,
        autoFocus: true,
        placeholder: '请选择费用项目',
        options: (feeSettings || []).map((item) => ({
          label: `${item.nameZh || item.nameEn || item.feeCode} (${item.feeCode})`,
          value: item.id ?? '',
          nameZh: item.nameZh,
          nameEn: item.nameEn,
          aliasName: item.aliasName,
          feeCode: item.feeCode,
          taxRate: item.taxRate,
          defaultCurrency: item.defaultCurrency,
          defaultBillingUnitId: item.defaultBillingUnitId,
        })),
        filterOption: defaultSelectFilterOption,
        onChange: (
          _: string,
          option?: {
            nameZh?: string;
            feeCode?: string;
            taxRate?: string;
            defaultCurrency?: string;
            defaultBillingUnitId?: string;
          },
        ) => {
          if (option) {
            form?.setFieldValue([rowKey, 'feeName'], option.nameZh);
            form?.setFieldValue([rowKey, 'feeCode'], option.feeCode);
            setRowFeeOptionPreview(rowKey, option);
            if (option.defaultCurrency) {
              form?.setFieldValue([rowKey, 'currency'], option.defaultCurrency);
              resolveRowRatePreview(rowKey, direction, option.defaultCurrency);
            }
            refreshAmountPreview(rowKey, form);
            if (option.defaultBillingUnitId) {
              const bu = billingUnits?.find(
                (u) => u.id === option.defaultBillingUnitId,
              );
              form?.setFieldValue([rowKey, 'quantitySource'], {
                mode: 'MANUAL',
              });
              form?.setFieldValue(
                [rowKey, 'billingUnitId'],
                option.defaultBillingUnitId,
              );
              if (bu) {
                form?.setFieldValue([rowKey, 'billingUnit'], bu.name);
              }
              revalidateQuantity(form, rowKey);
            }
          }
        },
        popupRender: (menu: React.ReactNode) => (
          <>
            {menu}
            {onOpenQuickAddFee && (
              <div
                style={{
                  padding: '6px 12px',
                  cursor: 'pointer',
                  color: '#1677ff',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  background: '#f6faff',
                  borderTop: '1px solid #f0f0f0',
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenQuickAddFee();
                }}
              >
                <PlusOutlined /> 快捷新增费用科目
              </div>
            )}
          </>
        ),
      }),
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyId',
      width: 200,
      ellipsis: true,
      formItemProps: {
        rules: [{ required: true, message: '请选择结算单位' }],
      },
      render: (_, record) => record.settlementPartyName || '-',
      valueType: 'select',
      fieldProps: (form, { rowKey }) => ({
        showSearch: true,
        placeholder: '请选择结算单位',
        options: (settlementParties || []).map((p) => ({
          label: p.name,
          value: p.id ?? '',
          code: p.code,
        })),
        filterOption: defaultSelectFilterOption,
        onChange: (_: string, option?: { label?: string }) => {
          form?.setFieldValue([rowKey, 'settlementPartyName'], option?.label);
        },
        popupRender: (menu: React.ReactNode) => (
          <>
            {menu}
            {onOpenQuickAddPartner && (
              <div
                style={{
                  padding: '6px 12px',
                  cursor: 'pointer',
                  color: '#1677ff',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  background: '#f6faff',
                  borderTop: '1px solid #f0f0f0',
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenQuickAddPartner(direction);
                }}
              >
                <PlusOutlined /> 快捷新增往来单位
              </div>
            )}
          </>
        ),
      }),
    },
    {
      title: '币种',
      dataIndex: 'currency',
      width: 90,
      formItemProps: {
        rules: [{ required: true, message: '请选择币种' }],
      },
      render: (_, record) => <Tag color="blue">{record.currency}</Tag>,
      valueType: 'select',
      fieldProps: (form, { rowKey }) => ({
        showSearch: true,
        filterOption: defaultSelectFilterOption,
        placeholder: '请选择币种',
        options: (currencies || []).map((c) => ({
          label: c.code,
          value: c.code ?? '',
          code: c.code,
          name: c.name,
        })),
        onChange: (val: string) => {
          // 手工汇率针对原币种填写，换币种后清空，改按新币种系统汇率。
          // 换币种后服务端本就重新解析系统汇率，「改回系统汇率」同时失去意义。
          form.setFieldValue([rowKey, 'exchangeRateOverride'], undefined);
          form.setFieldValue([rowKey, 'useSystemExchangeRate'], undefined);
          setRowRateOverride(rowKey, undefined);
          clearRowRateReset(rowKey);
          resolveRowRatePreview(rowKey, direction, val);
          refreshAmountPreview(rowKey, form);
        },
      }),
    },
    buildFeeUnitPriceColumn(refreshAmountPreview),
    buildFeeQuantityColumn({
      direction,
      orderId,
      order,
      billingUnits,
      feeWritesDisabled,
      getLatestItems,
      markDirty,
      refreshAmountPreview,
    }),
    {
      title: '计费单位',
      dataIndex: 'billingUnitId',
      width: 100,
      formItemProps: {
        rules: [{ required: true, message: '请选择计费单位' }],
      },
      render: (_, record) => record.billingUnit || '-',
      valueType: 'select',
      fieldProps: (form, { rowKey }) => ({
        showSearch: true,
        filterOption: defaultSelectFilterOption,
        placeholder: '计费单位',
        options: (billingUnits || []).map((u) => ({
          label: u.name,
          value: u.id ?? '',
          code: u.code,
        })),
        onChange: (_: string, option?: { label?: string }) => {
          form?.setFieldValue([rowKey, 'billingUnit'], option?.label);
          form?.setFieldValue([rowKey, 'quantitySource'], { mode: 'MANUAL' });
          revalidateQuantity(form, rowKey);
        },
      }),
    },
    buildFeeTotalColumn(isReceivable, rowPreviews),
    buildFeeExchangeRateColumn({
      direction,
      financeTermsOnly,
      canOverrideFeeExchangeRate,
      canUpdateFees,
      loadFees,
      feeTermsDisabledReason,
      getDirectionItems,
      getDraftRow,
      previews,
    }),
    {
      title: '录入日期',
      dataIndex: 'createdAt',
      width: 150,
      editable: false,
      render: (_, record) =>
        record.createdAt ? formatDate(record.createdAt, 'minute') : '-',
    },
    {
      title: '备注',
      dataIndex: 'note',
      width: 160,
      ellipsis: true,
      render: (_, record) => record.note || '-',
      fieldProps: {
        placeholder: '备注（可选）',
      },
    },
    ...buildOptionalFeeColumns(feeBillTracking, rowPreviews, {
      taxRateDisabledReason: (row) => feeTermsDisabledReason(row, 'taxRate'),
      taxRateFieldProps: (form, { rowKey }) => ({
        'aria-label': '税率',
        placeholder: financeTermsOnly ? '保留当前税率' : '默认取目录税率',
        allowClear: false,
        onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
          event.currentTarget.select();
        },
        style: { textAlign: 'right' },
        styles: { input: { textAlign: 'right' } },
        onChange: () => {
          if (!financeTermsOnly) refreshAmountPreview(rowKey, form);
        },
      }),
    }),
  ];
  return financeTermsOnly
    ? columns.map((column) =>
        column.dataIndex === 'exchangeRateOverride' ||
        column.dataIndex === 'taxRate'
          ? column
          : { ...column, editable: false },
      )
    : columns;
}
