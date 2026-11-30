import { Tag } from 'antd';
import { WorkbenchCommissionApplicationStatus as Status } from '@/enums.generated';
import { formatAmount } from '@/utils/format';

export const pendingStatus =
  Status.WORKBENCH_COMMISSION_APPLICATION_STATUS_PENDING_REVIEW;
export const rejectedStatus =
  Status.WORKBENCH_COMMISSION_APPLICATION_STATUS_REJECTED;
export const approvedStatus =
  Status.WORKBENCH_COMMISSION_APPLICATION_STATUS_APPROVED;
export const paidStatus = Status.WORKBENCH_COMMISSION_APPLICATION_STATUS_PAID;

const statusMeta = {
  [pendingStatus]: { text: '审批中', color: 'processing' },
  [rejectedStatus]: { text: '已驳回', color: 'error' },
  [approvedStatus]: { text: '已批准', color: 'success' },
  [paidStatus]: { text: '已发放', color: 'blue' },
};

export const applicationStatusOptions = Object.entries(statusMeta).map(
  ([value, { text }]) => ({ value: Number(value), label: text }),
);

export function applicationStatusTag(status?: number) {
  const meta = statusMeta[status as keyof typeof statusMeta];
  return <Tag color={meta?.color}>{meta?.text ?? '-'}</Tag>;
}

export function reasonLabel(status?: number) {
  return status === rejectedStatus ? '驳回原因' : '上次驳回原因';
}

export function amountWithCurrency(value?: string, currency?: string) {
  return currency
    ? `${formatAmount(value ?? '0')} ${currency}`
    : formatAmount(value ?? '0');
}
