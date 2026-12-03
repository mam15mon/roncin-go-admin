import { App, Button, Space } from 'antd';
import Decimal from 'decimal.js';
import { useLayoutEffect, useRef, useState } from 'react';
import { settlementServiceCreateVerification } from '@/services/roncin/settlementService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount } from '@/utils/format';
import { generateUUID } from '@/utils/uuid';
import type { useVerificationAllocations } from './useVerificationAllocations';
import { SHORTFALL_ID, type VerificationScope } from './verification-draft';

export function useVerificationSubmission({
  open,
  canOperate,
  organizationId,
  scope,
  resetDirty,
  onClose,
  onCreated,
}: {
  open: boolean;
  canOperate: boolean;
  organizationId?: string;
  scope: VerificationScope;
  resetDirty: () => void;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { message } = App.useApp();
  const [submitting, setSubmitting] = useState(false);
  const intentKeys = useRef(new Map<string, string>());
  const submitSession = useRef(0);
  useLayoutEffect(() => {
    submitSession.current += 1;
    setSubmitting(false);
    return () => {
      submitSession.current += 1;
    };
  }, [
    open,
    organizationId,
    scope.direction,
    scope.settlementPartyId,
    scope.currency,
  ]);
  const invalidateSubmitSession = () => {
    submitSession.current += 1;
    setSubmitting(false);
  };

  const submit = async ({
    allocations,
    billById,
    cashflowById,
    shortfall,
    shortfallEnabled,
    validationMessage,
  }: Pick<
    ReturnType<typeof useVerificationAllocations>,
    | 'allocations'
    | 'billById'
    | 'cashflowById'
    | 'shortfall'
    | 'shortfallEnabled'
    | 'validationMessage'
  >): Promise<false | undefined> => {
    if (
      !canOperate ||
      !organizationId ||
      !scope.settlementPartyId ||
      validationMessage
    ) {
      message.warning(validationMessage || '请在当前公司工作区选择结算单位');
      return;
    }
    if (
      allocations.some(
        (item) =>
          (item.cashflowId !== SHORTFALL_ID &&
            cashflowById.get(item.cashflowId)?.organizationId !==
              organizationId) ||
          billById.get(item.billId)?.organizationId !== organizationId,
      )
    ) {
      message.warning('所选资金或账单不属于当前公司，不能核销');
      return;
    }
    const payload: Omit<API.CreateVerificationRequest, 'idempotencyKey'> = {
      allocations: allocations.map((item) => ({
        ...item,
        cashflowId: item.cashflowId === SHORTFALL_ID ? '' : item.cashflowId,
        amount: new Decimal(item.amount).toFixed(8),
      })),
      verificationDate: scope.verificationDate.format('YYYY-MM-DD'),
      note: scope.note?.trim() || undefined,
      shortfallCashflow: shortfallEnabled
        ? {
            organizationId,
            direction: scope.direction,
            settlementPartyId: scope.settlementPartyId,
            currency: scope.currency,
            amount: new Decimal(shortfall.amount).toFixed(),
            exchangeRate: shortfall.exchangeRate.trim() || undefined,
            transactionDate: shortfall.transactionDate.format('YYYY-MM-DD'),
            ourAccount: shortfall.ourAccount.trim(),
            counterpartyAccount:
              shortfall.counterpartyAccount.trim() || undefined,
            paymentMethod: shortfall.paymentMethod.trim(),
            bankReferenceNo: shortfall.bankReferenceNo.trim() || undefined,
          }
        : undefined,
    };
    // 服务端按资金＋账单组合比较意图，分配顺序不代表新的核销。
    const fingerprint = JSON.stringify({
      ...payload,
      allocations: [...(payload.allocations ?? [])].sort((left, right) =>
        `${left.cashflowId}:${left.billId}`.localeCompare(
          `${right.cashflowId}:${right.billId}`,
        ),
      ),
    });
    const idempotencyKey =
      intentKeys.current.get(fingerprint) ?? generateUUID();
    intentKeys.current.set(fingerprint, idempotencyKey);
    const session = submitSession.current;
    setSubmitting(true);
    try {
      const writeResponse1 = await settlementServiceCreateVerification({
        ...payload,
        idempotencyKey,
      });
      if (
        !isWriteResponse(writeResponse1, true) ||
        session !== submitSession.current
      )
        return false;
      intentKeys.current.delete(fingerprint);
      resetDirty();
      message.success('核销成功，资金与账单余额已同步更新');
      onCreated();
      onClose();
    } catch (error) {
      if (session === submitSession.current)
        message.error(getErrorMessage(error, '核销失败'));
    } finally {
      if (session === submitSession.current) setSubmitting(false);
    }

    return undefined;
  };

  return { invalidateSubmitSession, submit, submitting };
}

export function VerificationSubmitActions({
  onClose,
  onSubmit,
  submitting,
  allocationAmount,
  validationMessage,
}: {
  onClose: () => void;
  onSubmit: () => void;
  submitting: boolean;
  allocationAmount: Decimal;
  validationMessage?: string;
}) {
  return (
    <Space>
      <Button onClick={onClose}>取消</Button>
      <Button
        type="primary"
        loading={submitting}
        disabled={Boolean(validationMessage)}
        onClick={onSubmit}
      >
        提交核销{' '}
        {allocationAmount.isPositive()
          ? formatAmount(allocationAmount.toFixed(2))
          : ''}
      </Button>
    </Space>
  );
}
