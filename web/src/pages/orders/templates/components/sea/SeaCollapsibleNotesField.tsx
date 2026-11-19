import React from 'react';
import { CollapsibleNotesField } from '@/components/ui';
import { onSeaFormErrorReveal } from '../../sea-form-error-reveal';

/**
 * 订单表单备注：复用全站 `CollapsibleNotesField`，并接入订单隐藏区域报错定位链路，
 * 提交校验失败时先展开命中的备注再滚动定位。name 支持嵌套路径，testid 以「.」拼接。
 */
export function SeaCollapsibleNotesField({
  name,
  label,
  placeholder,
  disabled,
  sectionHeading = false,
  maxLength = 1000,
}: {
  name: string | (string | number)[];
  label: string;
  placeholder?: string;
  disabled?: boolean;
  sectionHeading?: boolean;
  maxLength?: number;
}) {
  return (
    <CollapsibleNotesField
      name={name}
      label={label}
      placeholder={placeholder}
      disabled={disabled}
      sectionHeading={sectionHeading}
      maxLength={maxLength}
      testIdPrefix="sea-notes"
      subscribeReveal={onSeaFormErrorReveal}
    />
  );
}
