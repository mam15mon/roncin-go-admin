import { useState } from 'react';
import { OrderFormTemplate } from '@/components/ui/order-template/OrderFormTemplate';
import type { OrderFormTemplateProps } from '@/components/ui/order-template/types';
import type { OrderDetailFormValues } from '../order-kinds/form-values';

/** 首次初值只在当前单据挂载时生效，后续服务端快照统一由显式 resetTo 回填。 */
export function OrderDetailFormTemplate(
  props: OrderFormTemplateProps<OrderDetailFormValues>,
) {
  const [initialValues] = useState(props.initialValues);
  return (
    <OrderFormTemplate<OrderDetailFormValues>
      {...props}
      initialValues={initialValues}
    />
  );
}
