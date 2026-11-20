import type { BillDueSettingsValue } from '@/features/finance/bill-creation';

/** 账单页编辑表单的表单值类型；账单业务状态映射位于 features/finance/bill-status。 */
export type BillFormValues = BillDueSettingsValue & {
  statementTitle: string;
  note?: string;
  settlementAccountId: string;
  estimatedInvoiceCurrency?: string;
  estimatedInvoiceRate?: string;
};
