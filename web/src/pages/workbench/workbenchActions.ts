import type { useWorkbenchTodoAccess } from './useWorkbenchTodoAccess';

export function getWorkbenchActions(
  overview: API.GetWorkbenchOverviewData | undefined,
  todoAccess: ReturnType<typeof useWorkbenchTodoAccess>,
  canReviewCorrections: boolean,
  canReadCommissions: boolean,
) {
  const finance = overview?.finance;
  const fees = todoAccess.fees ? (overview?.todos?.unbilledFeeCount ?? 0) : 0;
  const abnormal = todoAccess.abnormal
    ? (overview?.todos?.openAbnormalCount ?? 0)
    : 0;
  const approvals = finance?.pendingCorrectionApprovals ?? [];
  const corrections = Math.max(
    finance?.pendingCorrectionApprovalCount ?? 0,
    approvals.length,
  );
  const canReadCommission = finance?.canReadCommission === true;
  const commissions = canReadCommission
    ? (finance?.pendingCommissionApplicationCount ?? 0)
    : 0;
  return {
    fees,
    abnormal,
    approvals,
    corrections,
    commissions,
    canReadCommission,
    canManageCommission: finance?.canManageCommission === true,
    correctionsTruncated: finance?.correctionApprovalsTruncated === true,
    showOperations: todoAccess.fees || todoAccess.abnormal,
    showApprovals:
      canReadCommission ||
      canReadCommissions ||
      canReviewCorrections ||
      corrections > 0,
    operationsTotal: fees + abnormal,
    approvalsTotal: corrections + commissions,
  };
}

export type WorkbenchActions = ReturnType<typeof getWorkbenchActions>;
