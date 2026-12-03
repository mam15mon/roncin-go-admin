import type { ProColumns } from '@ant-design/pro-components';
import { Form } from 'antd';
import React from 'react';
import { OrderBusinessType } from '@/enums.generated';
import { quantityOrPricePattern } from '@/utils/decimal';
import FeeQuantityAssist from './FeeQuantityAssist';
import { feeQuantityRuleError } from './feeQuantityRule';
import { FeeQuantitySourceFields, FeeQuantityValue } from './feeQuantitySource';
import {
  inlineFieldError,
  positiveDecimalRule,
  revalidateQuantity,
  trimDecimalInput,
} from './orderFeeTableHelpers';
import type { OrderFeeDrafts } from './useOrderFeeDrafts';
import type { OrderFeePreviews } from './useOrderFeePreviews';

type FeeQuantityColumnOptions = {
  direction: number;
  orderId: string;
  order?: API.Order;
  billingUnits?: API.BillingUnit[];
  feeWritesDisabled: boolean;
  getLatestItems: OrderFeeDrafts['getLatestItems'];
  markDirty: OrderFeeDrafts['markDirty'];
  refreshAmountPreview: OrderFeePreviews['refreshAmountPreview'];
};

export function buildFeeQuantityColumn({
  direction,
  orderId,
  order,
  billingUnits,
  feeWritesDisabled,
  getLatestItems,
  markDirty,
  refreshAmountPreview,
}: FeeQuantityColumnOptions): ProColumns<API.OrderFee> {
  return {
    title: '数量',
    dataIndex: 'quantity',
    width: 190,
    align: 'right',
    formItemProps: (form, { rowKey }) => ({
      ...inlineFieldError,
      // 整数计费单位（箱、票等）不接受小数点：键入的 "." 直接不出现；
      // 粘贴的小数在小数点处截断（1.5 → 1），避免去点后放大成 15。
      normalize: (value?: string) =>
        value &&
        billingUnits?.find(
          (unit) => unit.id === form.getFieldValue([rowKey, 'billingUnitId']),
        )?.quantityMustBeInteger
          ? value.split('.')[0].replace(/\D/g, '')
          : value,
      rules: [
        { required: true, message: '请输入数量' },
        {
          validator: positiveDecimalRule(
            quantityOrPricePattern,
            '数量必须大于 0',
          ),
        },
        {
          // 整数单位（箱、票等）随表单规则校验，避免手写错误被字段校验覆盖。
          validator: (_: unknown, value?: string) => {
            const error = feeQuantityRuleError(
              value,
              form.getFieldValue([rowKey, 'billingUnitId']),
              billingUnits ?? [],
              getLatestItems().find((item) => item.id === String(rowKey)),
            );
            return error ? Promise.reject(new Error(error)) : Promise.resolve();
          },
        },
      ],
      // 无来源说明时不渲染 extra，避免空说明区撑高单元格使输入框偏上。
      extra: form.getFieldValue([
        rowKey,
        'quantitySource',
        'confirmationId',
      ]) ? (
        <Form.Item noStyle shouldUpdate>
          {() => (
            <FeeQuantitySourceFields
              prefix={[rowKey || '']}
              actionTabIndex={-1}
              disabled={
                feeWritesDisabled ||
                getLatestItems().some(
                  (fee) => fee.id === String(rowKey) && fee.canEdit !== true,
                )
              }
              onSourceChange={() => markDirty(direction)}
            />
          )}
        </Form.Item>
      ) : undefined,
    }),
    render: (_, record) => <FeeQuantityValue fee={record} />,
    fieldProps: (form, { rowKey }) => ({
      placeholder: '1',
      allowClear: false,
      onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
      },
      style: { textAlign: 'right' },
      styles: { input: { textAlign: 'right' } },
      suffix: (
        <Form.Item noStyle shouldUpdate>
          {() => (
            <FeeQuantityAssist
              tabIndex={-1}
              allowChargeable={
                order?.businessType === OrderBusinessType.BUSINESS_TYPE_AE ||
                order?.businessType === OrderBusinessType.BUSINESS_TYPE_AI
              }
              orderId={orderId}
              billingUnit={billingUnits?.find(
                (unit) =>
                  unit.id === form.getFieldValue([rowKey, 'billingUnitId']),
              )}
              disabled={
                feeWritesDisabled ||
                getLatestItems().some(
                  (fee) => fee.id === String(rowKey) && fee.canEdit !== true,
                )
              }
              onConfirm={(quantity, selection) => {
                markDirty(direction);
                form.setFieldValue(
                  [rowKey, 'quantity'],
                  trimDecimalInput(quantity),
                );
                form.setFieldValue(
                  [rowKey, 'quantitySource'],
                  selection || { mode: 'MANUAL' },
                );
                refreshAmountPreview(rowKey, form);
                revalidateQuantity(form, rowKey);
              }}
            />
          )}
        </Form.Item>
      ),

      onChange: () => {
        refreshAmountPreview(rowKey, form);
      },
    }),
  };
}
