import { App } from 'antd';
import dayjs from 'dayjs';
import Decimal from 'decimal.js';
import { useMemo, useState } from 'react';
import {
  buildVerificationAllocations,
  isPositiveVerificationAmount,
  sumVerificationAmounts,
  type VerificationAllocationDraft,
} from './verification-allocation';
import {
  SHORTFALL_ID,
  type ShortfallDraft,
  type VerificationWorkbenchInitialContext,
} from './verification-draft';

const exchangeRatePattern = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,4})?$/;

export function useVerificationAllocations({
  initialContext,
  canOperate,
  canCreateShortfall,
  organizationId,
  markDraftDirty,
}: {
  initialContext?: VerificationWorkbenchInitialContext;
  canOperate: boolean;
  canCreateShortfall: boolean;
  organizationId?: string;
  markDraftDirty: () => void;
}) {
  const { message } = App.useApp();
  const [selectedCashflows, setSelectedCashflows] = useState<
    API.FinanceCashflow[]
  >(() => initialContext?.initialCashflows ?? []);
  const [selectedBills, setSelectedBills] = useState<API.FinanceBill[]>(
    () => initialContext?.initialBills ?? [],
  );
  const selectedCashflowIds = selectedCashflows.map(
    (item) => item.id as string,
  );
  const selectedBillIds = selectedBills.map((item) => item.id as string);
  const [allocations, setAllocations] = useState<VerificationAllocationDraft[]>(
    [],
  );
  const [shortfallEnabled, setShortfallEnabled] = useState(false);
  const [shortfall, setShortfall] = useState<ShortfallDraft>({
    amount: '',
    exchangeRate: '',
    transactionDate: dayjs(),
    ourAccount: '',
    counterpartyAccount: '',
    paymentMethod: 'BANK_TRANSFER',
    bankReferenceNo: '',
  });
  const resetScopeSelections = () => {
    setSelectedCashflows([]);
    setSelectedBills([]);
    setAllocations([]);
    setShortfallEnabled(false);
  };
  const autoAllocate = () => {
    if (
      !canOperate ||
      selectedCashflows.some(
        (item) => item.organizationId !== organizationId,
      ) ||
      selectedBills.some((item) => item.organizationId !== organizationId)
    ) {
      message.warning('所选资金或账单不属于当前公司，不能核销');
      return;
    }
    const next = buildVerificationAllocations(
      [
        ...selectedCashflows.map((item) => ({
          id: item.id as string,
          balance: item.unverifiedAmount || '0',
        })),
        ...(shortfallEnabled &&
        canCreateShortfall &&
        isPositiveVerificationAmount(shortfall.amount)
          ? [{ id: SHORTFALL_ID, balance: shortfall.amount }]
          : []),
      ],
      selectedBills.map((item) => ({
        id: item.id as string,
        balance: item.unverifiedAmount || '0',
      })),
    );
    if (next.length || allocations.length) markDraftDirty();
    setAllocations(next);
    if (next.length === 0) message.warning('请先选择资金流水和账单');
  };

  const cashflowById = useMemo(
    () => new Map(selectedCashflows.map((item) => [item.id, item])),
    [selectedCashflows],
  );
  const billById = useMemo(
    () => new Map(selectedBills.map((item) => [item.id, item])),
    [selectedBills],
  );
  const allocationAmount = sumVerificationAmounts(
    allocations.map((item) => item.amount),
  );
  const selectedCashAmount = sumVerificationAmounts(
    selectedCashflows.map((item) => item.unverifiedAmount || '0'),
  );
  const selectedBillAmount = sumVerificationAmounts(
    selectedBills.map((item) => item.unverifiedAmount || '0'),
  );
  const validationMessage = useMemo(() => {
    if (allocations.length === 0) return '请选择资金与账单并生成核销分配';
    if (
      shortfallEnabled &&
      (!canCreateShortfall ||
        !isPositiveVerificationAmount(shortfall.amount) ||
        !shortfall.ourAccount.trim() ||
        !shortfall.paymentMethod.trim())
    )
      return '请填写完整的差额收付款资料';
    if (shortfallEnabled && new Decimal(shortfall.amount).decimalPlaces() > 8)
      return '差额金额最多保留 8 位小数';
    if (shortfallEnabled) {
      const trimmedRate = shortfall.exchangeRate.trim();
      if (
        trimmedRate &&
        (!exchangeRatePattern.test(trimmedRate) ||
          new Decimal(trimmedRate).lte(0))
      ) {
        return '差额结算汇率必须大于 0 且最多 4 位小数';
      }
    }
    const pairs = new Set<string>();
    const cashUsed = new Map<string, Decimal>();
    const billUsed = new Map<string, Decimal>();
    for (const allocation of allocations) {
      if (!isPositiveVerificationAmount(allocation.amount))
        return '核销金额必须大于 0';
      const pair = `${allocation.cashflowId}:${allocation.billId}`;
      if (pairs.has(pair)) return '同一资金与账单组合不能重复';
      pairs.add(pair);
      const amount = new Decimal(allocation.amount);
      if (amount.decimalPlaces() > 8) return '核销金额最多保留 8 位小数';
      cashUsed.set(
        allocation.cashflowId,
        (cashUsed.get(allocation.cashflowId) || new Decimal(0)).plus(amount),
      );
      billUsed.set(
        allocation.billId,
        (billUsed.get(allocation.billId) || new Decimal(0)).plus(amount),
      );
    }
    for (const [id, used] of cashUsed) {
      if (id === SHORTFALL_ID) {
        if (!shortfallEnabled || !used.eq(shortfall.amount || 0))
          return '差额流水金额必须等于本次差额核销分配';
        continue;
      }
      if (used.gt(cashflowById.get(id)?.unverifiedAmount || 0))
        return '核销金额超过资金未核销余额';
    }
    for (const [id, used] of billUsed) {
      if (used.gt(billById.get(id)?.unverifiedAmount || 0))
        return '核销金额超过账单未核销余额';
    }
    if (shortfallEnabled && !cashUsed.has(SHORTFALL_ID))
      return '请重新生成包含差额流水的核销分配';
    return undefined;
  }, [
    allocations,
    billById,
    cashflowById,
    shortfallEnabled,
    shortfall,
    canCreateShortfall,
  ]);

  return {
    allocationAmount,
    allocations,
    autoAllocate,
    billById,
    cashflowById,
    resetScopeSelections,
    selectedBillAmount,
    selectedBillIds,
    selectedCashAmount,
    selectedCashflowIds,
    setAllocations,
    setSelectedBills,
    setSelectedCashflows,
    setShortfall,
    setShortfallEnabled,
    shortfall,
    shortfallEnabled,
    validationMessage,
  };
}
