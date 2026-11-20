import type { CSSProperties } from 'react';
import { getOrderFlowStatusText } from '@/constants/statusMeta';
import { orderDetailPath } from '@/features/orders/navigation';
import { formatAmount } from '@/utils/format';

export const workbenchPersonnelRoleText = (value?: string) => {
  const meta: Record<string, string> = {
    SALES: '业务人员',
    OPERATOR: '操作人员',
    CUSTOMER_SERVICE: '客服人员',
  };
  return meta[value || ''] || '-';
};

export const workbenchCalculationBasisText = (value?: string) => {
  const meta: Record<string, string> = {
    REALIZED_PROFIT: '已实现毛利（不含税）',
    REALIZED_REVENUE: '已实现收入（不含税）',
  };
  return meta[value || ''] || '-';
};

const ORDER_TERMINATION_STATUS_TEXT: Record<string, string> = {
  ACTIVE: '进行中',
  TERMINATING: '终止中',
  TERMINATED: '已终止',
};

export const orderFlowStatusText = (value?: string, businessType?: string) => {
  if (businessType === 'AE' || businessType === 'AI')
    return getOrderFlowStatusText(value, businessType);
  if (value === 'TRUCKING_ARRANGED') return '已安排拖车';
  if (value === 'CUSTOMS_DECLARATION_ARRANGED') return '已安排报关';
  return getOrderFlowStatusText(value, businessType);
};

export const orderTerminationStatusText = (value?: string) =>
  ORDER_TERMINATION_STATUS_TEXT[value || ''] || value || '-';

/**
 * 金额展示：十进制字符串按既有 formatAmount 惯例格式化；
 * 缺省按 0 处理（工作台桶金额缺省即代表无金额）。
 */
export const workbenchAmount = (value?: string) => formatAmount(value ?? '0');

/** 金额 + 币种展示；不同币种只并列展示，绝不裸相加。 */
export const amountWithCurrency = (value?: string, currency?: string) =>
  `${workbenchAmount(value)} ${currency || '-'}`;

/** 来源单号二选一：核销单号或对冲单号。 */
export const workbenchSourceNo = (record: {
  verificationNo?: string;
  nettingNo?: string;
}) => record.verificationNo || record.nettingNo || '-';

/** 金额数字统一等宽排版（tabular-nums），避免数值变化时列宽跳动。 */
export const amountFont = {
  fontVariantNumeric: 'tabular-nums',
} as const;

/** hero 主数字（如本年已发）：30px / 700 / 等宽数字 / 深墨色。 */
export const heroAmountStyle: CSSProperties = {
  fontSize: 30,
  fontWeight: 700,
  ...amountFont,
  color: '#0f172a',
};

/** 流程 stat 小卡金额（三桶）：20px / 600 / 等宽数字。 */
export const statAmountStyle: CSSProperties = {
  fontSize: 20,
  fontWeight: 600,
  ...amountFont,
};

/** 工作台仅生成本期已开放品类的链接，未知类型保持不可跳转。 */
export function workbenchOrderPath(
  businessType?: string,
  orderId?: string,
  fees = false,
): string | undefined {
  return orderDetailPath(businessType, orderId, fees);
}
