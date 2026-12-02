import Decimal from 'decimal.js';
import { FinanceBillInvoiceProgress } from '@/enums.generated';
import type { VerificationWorkbenchInitialContext } from '@/features/finance/verification-workbench';

export type BillActionGuardResult<T> =
  | ({ ok: true } & T)
  | { ok: false; reason: string };

function hasSameValue(values: (string | undefined)[]): string | undefined {
  const unique = [...new Set(values.filter((v): v is string => Boolean(v)))];
  return unique.length === 1 ? unique[0] : undefined;
}

function isInvoiceReadyForVerification(progress?: number): boolean {
  return (
    progress ===
      FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_PARTIAL ||
    progress ===
      FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_FULL ||
    progress ===
      FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_NOT_REQUIRED
  );
}

/**
 * 校验选中账单是否可合并发起发票登记：
 * 必须同属当前公司、同方向、同结算单位、同币种，且均未开齐/未免票且仍有可登记余额。
 */
export function canRegisterInvoiceForBills(
  bills: API.FinanceBill[],
  currentOrganizationId?: string,
): BillActionGuardResult<{ bills: API.FinanceBill[] }> {
  if (!bills.length) {
    return { ok: false, reason: '请先选择需要登记发票的账单' };
  }
  if (
    !currentOrganizationId ||
    bills.some((bill) => bill.organizationId !== currentOrganizationId)
  ) {
    return { ok: false, reason: '所选账单不属于当前公司，不能登记发票' };
  }
  const direction = hasSameValue(bills.map((bill) => bill.direction));
  if (direction !== 'RECEIVABLE' && direction !== 'PAYABLE') {
    return {
      ok: false,
      reason: '批量登记发票只能选择同一方向（同为应收或同为应付）的账单',
    };
  }
  if (!hasSameValue(bills.map((bill) => bill.settlementPartyId))) {
    return { ok: false, reason: '批量登记发票只能选择同一结算单位的账单' };
  }
  if (!hasSameValue(bills.map((bill) => bill.currency))) {
    return { ok: false, reason: '批量登记发票只能选择同一币种的账单' };
  }
  if (
    bills.some(
      (bill) =>
        bill.invoiceProgress ===
        FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_NOT_REQUIRED,
    )
  ) {
    return {
      ok: false,
      reason: '所选账单包含已标记无需发票的账单，不能登记发票',
    };
  }
  if (
    bills.some((bill) => {
      if (
        bill.invoiceProgress ===
        FinanceBillInvoiceProgress.FINANCE_BILL_INVOICE_PROGRESS_FULL
      ) {
        return true;
      }
      if (bill.invoiceableAmount !== undefined) {
        return new Decimal(bill.invoiceableAmount || 0).lte(0);
      }
      return false;
    })
  ) {
    return {
      ok: false,
      reason: '所选账单已开齐或无可登记余额，请勿重复登记',
    };
  }
  return { ok: true, bills };
}

/**
 * 校验选中账单是否可合并发起核销，并构造核销工作台预填上下文。
 */
export function canVerifyBills(
  bills: API.FinanceBill[],
  currentOrganizationId?: string,
): BillActionGuardResult<{ context: VerificationWorkbenchInitialContext }> {
  if (!bills.length) {
    return { ok: false, reason: '请先选择需要核销的账单' };
  }
  if (
    !currentOrganizationId ||
    bills.some((bill) => bill.organizationId !== currentOrganizationId)
  ) {
    return { ok: false, reason: '所选账单不属于当前公司，不能发起核销' };
  }
  const direction = hasSameValue(bills.map((bill) => bill.direction));
  if (direction !== 'RECEIVABLE' && direction !== 'PAYABLE') {
    return {
      ok: false,
      reason: '批量核销只能选择同一方向（同为应收或同为应付）的账单',
    };
  }
  const settlementPartyId = hasSameValue(
    bills.map((bill) => bill.settlementPartyId),
  );
  if (!settlementPartyId) {
    return { ok: false, reason: '批量核销只能选择同一结算单位的账单' };
  }
  const currency = hasSameValue(bills.map((bill) => bill.currency));
  if (!currency) {
    return { ok: false, reason: '批量核销只能选择同一币种的账单' };
  }
  if (bills.some((bill) => new Decimal(bill.unverifiedAmount || 0).lte(0))) {
    return { ok: false, reason: '所选账单已无待结算余额' };
  }
  if (
    bills.some((bill) => !isInvoiceReadyForVerification(bill.invoiceProgress))
  ) {
    return {
      ok: false,
      reason: '所选账单尚未登记发票或免票，请先开票或标记无需发票后再核销',
    };
  }
  return {
    ok: true,
    context: {
      direction,
      settlementPartyId,
      settlementPartyName: bills[0]?.settlementPartyName,
      currency,
      initialBills: bills,
    },
  };
}

export function canVerifySingleBill(
  bill: API.FinanceBill | undefined,
  currentOrganizationId?: string,
): BillActionGuardResult<{ context: VerificationWorkbenchInitialContext }> {
  if (!bill) {
    return { ok: false, reason: '账单信息尚未加载' };
  }
  return canVerifyBills([bill], currentOrganizationId);
}
