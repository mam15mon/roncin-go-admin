import {
  buildFinanceTermsRow,
  type FeeDraftRow,
  feeRowChanged,
  isNewFeeRowKey,
} from './feeSave';
import type { ResolvedOrderFeeTableTabsProps } from './orderFeeTableTypes';

export function resolveFeeEditingPermissions({
  canCreateFees,
  canUpdateFees,
  canDeleteFees,
  canEditFeeTaxRate,
  canOverrideFeeExchangeRate,
  feeWritesDisabled,
  feeRowsLocked,
  feeRowsLockedReason,
}: Pick<
  ResolvedOrderFeeTableTabsProps,
  | 'canCreateFees'
  | 'canUpdateFees'
  | 'canDeleteFees'
  | 'canEditFeeTaxRate'
  | 'canOverrideFeeExchangeRate'
  | 'feeWritesDisabled'
  | 'feeRowsLocked'
  | 'feeRowsLockedReason'
>) {
  const financeTermsOnly =
    !canCreateFees &&
    !canUpdateFees &&
    (canEditFeeTaxRate || canOverrideFeeExchangeRate);
  const canDeleteSavedFees =
    canDeleteFees && !financeTermsOnly && (canUpdateFees || !canCreateFees);
  const canSaveFees = canCreateFees || canUpdateFees || financeTermsOnly;
  const rowWritesLocked = feeWritesDisabled || !canSaveFees;

  const feeTermsDisabledReason = (
    row: API.OrderFee,
    field: 'exchangeRate' | 'taxRate',
    allowCurrencyChange = false,
  ): string | undefined => {
    if (feeRowsLocked) return feeRowsLockedReason ?? '订单费用当前不可修改';
    if (row.hasActiveBill === true) return '费用已入活动账单';
    if (
      field === 'exchangeRate' &&
      !allowCurrencyChange &&
      !isNewFeeRowKey(row.id) &&
      row.currency &&
      row.currency === (row.baseCurrency || 'CNY')
    ) {
      return '本位币汇率固定为 1';
    }
    if (field === 'exchangeRate' && !canOverrideFeeExchangeRate)
      return '需要「调整单票订单费用汇率」权限';
    if (field === 'taxRate' && !canEditFeeTaxRate)
      return '需要「调整单票订单费用税率」权限';
    if (isNewFeeRowKey(row.id))
      return canCreateFees ? undefined : '没有费用录入权限';
    if (
      financeTermsOnly &&
      row.id &&
      row.version &&
      !row.supersededByRequestId &&
      row.economicEffect !== 'DECREASE'
    )
      return undefined;
    if (!canUpdateFees) return '没有费用编辑权限';
    if (row.canEdit !== true)
      return row.blockedReasons?.join('；') || '当前费用不可编辑';
    return undefined;
  };
  const canEditSavedRow = (row: API.OrderFee) =>
    financeTermsOnly
      ? !feeTermsDisabledReason(row, 'exchangeRate') ||
        !feeTermsDisabledReason(row, 'taxRate')
      : canUpdateFees && row.canEdit === true;
  const financeTermsPermissions = {
    exchangeRate: canOverrideFeeExchangeRate,
    taxRate: canEditFeeTaxRate,
  };
  const changedSavedRow = (row: FeeDraftRow, baseline: API.OrderFee) =>
    financeTermsOnly
      ? Boolean(buildFinanceTermsRow(row, baseline, financeTermsPermissions))
      : feeRowChanged(row, baseline);

  return {
    financeTermsOnly,
    canDeleteSavedFees,
    canSaveFees,
    rowWritesLocked,
    feeTermsDisabledReason,
    canEditSavedRow,
    changedSavedRow,
  };
}

export type FeeEditingPermissions = ReturnType<
  typeof resolveFeeEditingPermissions
>;
