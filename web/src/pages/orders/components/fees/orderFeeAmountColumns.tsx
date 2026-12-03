import type { ProColumns } from '@ant-design/pro-components';
import React from 'react';
import { quantityOrPricePattern } from '@/utils/decimal';
import { formatAmount, trimDecimal } from '@/utils/format';
import { inlineFieldError, positiveDecimalRule } from './orderFeeTableHelpers';
import type { OrderFeePreviews } from './useOrderFeePreviews';

export function buildFeeUnitPriceColumn(
  refreshAmountPreview: OrderFeePreviews['refreshAmountPreview'],
): ProColumns<API.OrderFee> {
  return {
    title: '单价',
    dataIndex: 'unitPrice',
    width: 120,
    align: 'right',
    formItemProps: {
      ...inlineFieldError,
      rules: [
        { required: true, message: '请输入单价' },
        {
          validator: positiveDecimalRule(
            quantityOrPricePattern,
            '单价必须大于 0',
          ),
        },
      ],
    },
    render: (_, record) => trimDecimal(record.unitPrice),
    fieldProps: (form, { rowKey }) => ({
      placeholder: '0.00',
      allowClear: false,
      onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
      },
      style: { textAlign: 'right' },
      styles: { input: { textAlign: 'right' } },
      onChange: () => {
        refreshAmountPreview(rowKey, form);
      },
    }),
  };
}

export function buildFeeTotalColumn(
  isReceivable: boolean,
  rowPreviews: OrderFeePreviews['rowPreviews'],
): ProColumns<API.OrderFee> {
  return {
    title: '总金额',
    dataIndex: 'totalAmount',
    width: 120,
    align: 'right',
    editable: false,
    shouldCellUpdate: () => true,
    render: (_, record) => {
      const preview = rowPreviews[String(record.id ?? '')]?.amount;
      if (
        rowPreviews[String(record.id ?? '')]?.unitPrice !== undefined &&
        !preview
      ) {
        return '-';
      }
      if (preview) {
        return (
          <span
            style={{
              fontWeight: 600,
              color: isReceivable ? '#1677ff' : '#fa8c16',
            }}
          >
            {`${formatAmount(preview.total)} ${preview.currency}`}
          </span>
        );
      }
      const calculated =
        record.unitPrice &&
        record.quantity &&
        !Number.isNaN(Number(record.unitPrice)) &&
        !Number.isNaN(Number(record.quantity))
          ? (Number(record.unitPrice) * Number(record.quantity)).toFixed(2)
          : undefined;
      const displayVal = record.totalAmount || calculated;
      return (
        <span
          style={{
            fontWeight: 600,
            color: isReceivable ? '#1677ff' : '#fa8c16',
          }}
        >
          {displayVal
            ? `${formatAmount(displayVal)} ${record.currency || 'CNY'}`
            : '-'}
        </span>
      );
    },
  };
}
