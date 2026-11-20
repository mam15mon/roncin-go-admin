import { describe, expect, it } from 'vitest';
import {
  FinanceBillFeeLockFact,
  FinanceBillInvoiceProgress,
} from '@/enums.generated';
import {
  billFeeLockFactLabels,
  billInvoiceProgressMeta,
  isBillFieldProtected,
} from './index';

describe('账单费用锁定事实', () => {
  it('已有对冲同时锁定费用和账单字段', () => {
    const bill = {
      feeLockFacts: [FinanceBillFeeLockFact.FINANCE_BILL_FEE_LOCK_FACT_NETTING],
    };
    expect(isBillFieldProtected(bill)).toBe(true);
    expect(billFeeLockFactLabels(bill)).toEqual(['对冲']);
  });

  it('省略锁定事实视为无事实', () => {
    expect(isBillFieldProtected({})).toBe(false);
    expect(billFeeLockFactLabels(undefined)).toEqual([]);
  });

  it('零额无需开票不伪装为已开票', () => {
    expect(
      billInvoiceProgressMeta[
        FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_NOT_REQUIRED
      ].text,
    ).toBe('无需开票');
  });
});
