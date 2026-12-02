import { describe, expect, it } from 'vitest';
import { FinanceBillInvoiceProgress } from '@/enums.generated';
import {
  canRegisterInvoiceForBills,
  canVerifyBills,
  canVerifySingleBill,
} from './billActionGuards';

const baseBill: API.FinanceBill = {
  id: 'bill-1',
  billNo: 'BILL-1',
  organizationId: 'org-a',
  direction: 'RECEIVABLE',
  settlementPartyId: 'party-1',
  settlementPartyName: '客户 A',
  currency: 'USD',
  invoiceableAmount: '100',
  unverifiedAmount: '100',
  invoiceProgress:
    FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_NONE,
};

describe('billActionGuards', () => {
  it('批量开票校验同公司/同方向/同结算单位/同币种及可登记状态', () => {
    expect(canRegisterInvoiceForBills([], 'org-a').ok).toBe(false);
    expect(
      canRegisterInvoiceForBills(
        [{ ...baseBill, organizationId: 'org-b' }],
        'org-a',
      ),
    ).toEqual({
      ok: false,
      reason: '所选账单不属于当前公司，不能登记发票',
    });
    expect(
      canRegisterInvoiceForBills(
        [baseBill, { ...baseBill, id: 'bill-2', direction: 'PAYABLE' }],
        'org-a',
      ).ok,
    ).toBe(false);
    expect(
      canRegisterInvoiceForBills(
        [baseBill, { ...baseBill, id: 'bill-2', settlementPartyId: 'party-2' }],
        'org-a',
      ).ok,
    ).toBe(false);
    expect(
      canRegisterInvoiceForBills(
        [baseBill, { ...baseBill, id: 'bill-2', currency: 'CNY' }],
        'org-a',
      ).ok,
    ).toBe(false);
    expect(
      canRegisterInvoiceForBills(
        [
          {
            ...baseBill,
            invoiceProgress:
              FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_NOT_REQUIRED,
          },
        ],
        'org-a',
      ).ok,
    ).toBe(false);
    expect(
      canRegisterInvoiceForBills(
        [
          {
            ...baseBill,
            invoiceProgress:
              FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_FULL,
            invoiceableAmount: '0',
          },
        ],
        'org-a',
      ).ok,
    ).toBe(false);
    expect(
      canRegisterInvoiceForBills(
        [baseBill, { ...baseBill, id: 'bill-2', billNo: 'BILL-2' }],
        'org-a',
      ),
    ).toMatchObject({ ok: true });
  });

  it('批量及单张核销校验开票/免票前置条件与未结余额并构建上下文', () => {
    // 未开票拦截
    expect(canVerifySingleBill(baseBill, 'org-a')).toEqual({
      ok: false,
      reason: '所选账单尚未登记发票或免票，请先开票或标记无需发票后再核销',
    });

    // 部分开票/全额开票/无需发票均放行
    for (const progress of [
      FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_PARTIAL,
      FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_FULL,
      FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_NOT_REQUIRED,
    ]) {
      const result = canVerifyBills(
        [{ ...baseBill, invoiceProgress: progress }],
        'org-a',
      );
      expect(result).toEqual({
        ok: true,
        context: {
          direction: 'RECEIVABLE',
          settlementPartyId: 'party-1',
          settlementPartyName: '客户 A',
          currency: 'USD',
          initialBills: [{ ...baseBill, invoiceProgress: progress }],
        },
      });
    }

    // 无余额拦截
    expect(
      canVerifySingleBill(
        {
          ...baseBill,
          invoiceProgress:
            FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_FULL,
          unverifiedAmount: '0.00000000',
        },
        'org-a',
      ),
    ).toEqual({
      ok: false,
      reason: '所选账单已无待结算余额',
    });
  });
});
