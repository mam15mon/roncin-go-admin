import { App } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { scrollToFirstTableError } from '@/components/ui';
import {
  describeRateMissing,
  getRequestErrorMessage,
  getRequestErrorStatus,
  type RequestError,
} from '@/requestErrorConfig';
import {
  orderFeeServiceAdjustOrderFeeFinanceTerms,
  orderFeeServiceSaveOrderFees,
} from '@/services/roncin/orderFeeService';
import { isWriteResponse } from '@/utils/api';
import { RECEIVABLE } from './feeConstants';
import {
  buildFinanceTermsRow,
  buildSaveRow,
  EXCHANGE_RATE_OVERRIDE_MESSAGE,
  type FeeDraftRow,
  type FeeSaveRowError,
  isNewFeeRowKey,
  parseFeeSaveError,
  sameDecimalText,
  TAX_RATE_INPUT_MESSAGE,
  validateFeeRow,
  validExchangeRateOverride,
  validTaxRateInput,
} from './feeSave';
import { feeFieldLabels, sideName } from './orderFeeTableHelpers';
import type { FeeEditingPermissions } from './orderFeeTablePermissions';
import type { ResolvedOrderFeeTableTabsProps } from './orderFeeTableTypes';
import type { OrderFeeDrafts } from './useOrderFeeDrafts';

export function useOrderFeeSideWrites(
  onSavingChange: ResolvedOrderFeeTableTabsProps['onSavingChange'],
) {
  const [saving, setSaving] = useState({ receivable: false, payable: false });
  const savingRef = useRef({ receivable: false, payable: false });
  const anySaving = saving.receivable || saving.payable;
  const onSavingChangeRef = useRef(onSavingChange);
  onSavingChangeRef.current = onSavingChange;
  useEffect(() => {
    onSavingChangeRef.current?.(anySaving);
  }, [anySaving]);

  return { saving, savingRef, setSaving };
}

export type OrderFeeSideWrites = ReturnType<typeof useOrderFeeSideWrites>;

type OrderFeeSaveOptions = Pick<
  ResolvedOrderFeeTableTabsProps,
  | 'orderId'
  | 'canCreateFees'
  | 'canEditFeeTaxRate'
  | 'canOverrideFeeExchangeRate'
  | 'billingUnits'
  | 'feeSettings'
  | 'receivableActionRef'
  | 'payableActionRef'
  | 'onFeeSaved'
> & {
  drafts: Pick<
    OrderFeeDrafts,
    | 'formRefOf'
    | 'getDirectionItems'
    | 'receivableEditable'
    | 'payableEditable'
    | 'getDraftRow'
    | 'forgetDraftRow'
    | 'persistenceRef'
    | 'currentOrderIdRef'
    | 'mountedRef'
    | 'clearDirty'
    | 'requestKeyHoldersRef'
    | 'setRowErrors'
    | 'prepareDraftClear'
  >;
  permissions: FeeEditingPermissions;
  writes: Pick<OrderFeeSideWrites, 'savingRef' | 'setSaving'>;
};

export function useOrderFeeSave({
  orderId,
  canCreateFees,
  canEditFeeTaxRate,
  canOverrideFeeExchangeRate,
  billingUnits,
  feeSettings,
  receivableActionRef,
  payableActionRef,
  onFeeSaved,
  drafts,
  permissions,
  writes,
}: OrderFeeSaveOptions) {
  const { message } = App.useApp();
  const {
    rowWritesLocked,
    canEditSavedRow,
    changedSavedRow,
    financeTermsOnly,
    feeTermsDisabledReason,
  } = permissions;
  const { savingRef, setSaving } = writes;
  const {
    formRefOf,
    getDirectionItems,
    receivableEditable,
    payableEditable,
    getDraftRow,
    forgetDraftRow,
    persistenceRef,
    currentOrderIdRef,
    mountedRef,
    clearDirty,
    requestKeyHoldersRef,
    setRowErrors,
    prepareDraftClear,
  } = drafts;

  /** 把行级错误标到对应单元格；无对应列的字段只在错误汇总中展示。 */
  const applyRowErrorsToForm = (
    direction: number,
    errors: FeeSaveRowError[],
  ) => {
    const form = formRefOf(direction).current;
    if (!form) return;
    const fields = errors
      .filter(
        (item) => item.field in feeFieldLabels && item.field !== 'version',
      )
      .map((item) => ({
        name: [item.clientRowId, item.field],
        errors: [item.message],
      }));
    if (fields.length > 0) form.setFields(fields);
  };

  /** 本侧整表保存：只提交新增行与已改动行，未改动行不提交，失败整体保留输入。 */
  const saveSide = async (direction: number) => {
    const side = sideName(direction);
    if (!orderId) return;
    const form = formRefOf(direction).current;
    if (!form) return;
    if (rowWritesLocked) {
      message.warning('费用当前不可修改，请刷新后重试');
      return;
    }
    const requestedOrderId = orderId;
    const baselineById = new Map(
      getDirectionItems(direction).map((item) => [String(item.id), item]),
    );
    const editingKeys = (
      direction === RECEIVABLE ? receivableEditable : payableEditable
    ).map(String);

    // 候选行：本侧所有编辑行，值取表单当前输入并以基线/新增默认值补齐未渲染字段。
    const candidates = editingKeys.flatMap((key) => {
      const isNew = isNewFeeRowKey(key);
      const baseline = isNew ? undefined : baselineById.get(key);
      if (isNew ? !canCreateFees : !baseline || !canEditSavedRow(baseline))
        return [];
      const stored = (form.getFieldValue([key]) ?? {}) as FeeDraftRow;
      const row: FeeDraftRow = {
        ...(baseline ?? getDraftRow(direction, key) ?? {}),
        ...stored,
      };
      if (!canEditFeeTaxRate) row.taxRate = baseline?.taxRate;
      if (!canOverrideFeeExchangeRate) {
        row.exchangeRateOverride = undefined;
        row.useSystemExchangeRate = undefined;
      }
      if (!isNew && baseline && !changedSavedRow(row, baseline)) return [];
      return [{ key, isNew, baseline, row }];
    });
    if (candidates.length === 0) {
      message.info('本侧费用没有需要保存的修改');
      return;
    }
    if (financeTermsOnly) {
      const adjustments = new Map<string, API.OrderFeeFinanceTermsAdjustment>();
      const rateByCurrency = new Map<
        string,
        Pick<
          API.OrderFeeFinanceTermsAdjustment,
          'exchangeRateOverride' | 'useSystemExchangeRate'
        >
      >();
      for (const { row, baseline } of candidates) {
        if (!baseline) continue;
        const adjustment = buildFinanceTermsRow(row, baseline, {
          exchangeRate: !feeTermsDisabledReason(baseline, 'exchangeRate'),
          taxRate: !feeTermsDisabledReason(baseline, 'taxRate'),
        });
        if (!adjustment) continue;
        const { exchangeRateOverride, useSystemExchangeRate, taxRate } =
          adjustment;
        if (taxRate !== undefined && !validTaxRateInput(taxRate)) {
          message.error(TAX_RATE_INPUT_MESSAGE);
          return;
        }
        if (
          exchangeRateOverride &&
          !validExchangeRateOverride(exchangeRateOverride)
        ) {
          message.error(EXCHANGE_RATE_OVERRIDE_MESSAGE);
          return;
        }
        if (
          (exchangeRateOverride || useSystemExchangeRate) &&
          baseline.currency
        ) {
          const previous = rateByCurrency.get(baseline.currency);
          if (
            previous &&
            (previous.useSystemExchangeRate !== useSystemExchangeRate ||
              !sameDecimalText(
                previous.exchangeRateOverride,
                exchangeRateOverride,
              ))
          ) {
            message.error(
              '同方向同币种的费用请填写同一汇率，或一并恢复系统周汇率',
            );
            return;
          }
          rateByCurrency.set(
            baseline.currency,
            exchangeRateOverride
              ? { exchangeRateOverride }
              : { useSystemExchangeRate: true },
          );
        }
        adjustments.set(adjustment.feeId, adjustment);
      }
      // 同侧同币种的其他有效费用同步调整；已建账行保留快照，由后端复核汇率一致性。
      for (const baseline of baselineById.values()) {
        if (
          !baseline.id ||
          !baseline.currency ||
          feeTermsDisabledReason(baseline, 'exchangeRate')
        )
          continue;
        const rate = rateByCurrency.get(baseline.currency);
        const existing = adjustments.get(baseline.id);
        if (
          !rate ||
          existing?.exchangeRateOverride ||
          existing?.useSystemExchangeRate ||
          (rate.exchangeRateOverride &&
            sameDecimalText(rate.exchangeRateOverride, baseline.exchangeRate))
        )
          continue;
        const adjustment = buildFinanceTermsRow(rate, baseline, {
          exchangeRate: true,
          taxRate: false,
        });
        if (adjustment)
          adjustments.set(adjustment.feeId, { ...existing, ...adjustment });
      }
      if (adjustments.size === 0) return;
      if (adjustments.size > 200) {
        message.warning('一次最多调整 200 笔费用，请减少本次调整范围');
        return;
      }

      persistenceRef.current(direction);
      const clearSubmittedDraft = prepareDraftClear(direction);
      try {
        const response = await orderFeeServiceAdjustOrderFeeFinanceTerms(
          { orderId },
          { orderId, rows: [...adjustments.values()] },
          { skipErrorHandler: true },
        );
        if (!isWriteResponse(response))
          throw new Error('未能确认汇率或税率保存结果，请刷新后核对');
        clearSubmittedDraft();
        if (
          !mountedRef.current ||
          currentOrderIdRef.current !== requestedOrderId
        )
          return;
        clearDirty(direction);
        message.success(`已调整 ${adjustments.size} 笔费用`);
        try {
          await (direction === RECEIVABLE
            ? receivableActionRef
            : payableActionRef
          ).current?.reload();
        } catch {
          message.warning('费用已保存，列表刷新失败，请手动刷新');
        }
        onFeeSaved?.(response.feeContentVersion);
      } catch (error) {
        if (
          !mountedRef.current ||
          currentOrderIdRef.current !== requestedOrderId
        )
          return;
        const requestError = (error ?? {}) as RequestError;
        const reason =
          requestError.data?.reason ?? requestError.response?.data?.reason;
        message.error(
          getRequestErrorStatus(requestError) === 409 &&
            reason !== 'ORDER_FEE_FINANCE_RATE_INCONSISTENT'
            ? '这个订单已经发生变动，请重新刷新。'
            : getRequestErrorMessage(requestError, '调整费用失败，输入已保留'),
        );
      }
      return;
    }

    // 校验：先跑单元格规则，再跑提交前业务校验；任一失败不发请求。
    const fieldNames = Object.keys(feeFieldLabels).filter(
      (name) =>
        name !== 'version' &&
        (name !== 'exchangeRateOverride' || canOverrideFeeExchangeRate),
    );
    try {
      await form.validateFields(
        candidates.flatMap((item) =>
          fieldNames.map((name) => [item.key, name]),
        ),
      );
    } catch (error) {
      const first = (error as { errorFields?: { name: (string | number)[] }[] })
        ?.errorFields?.[0];
      message.warning('请先修正标红的费用行');
      scrollToFirstTableError({
        rowKey: first ? String(first.name[0]) : undefined,
      });
      return;
    }
    for (const item of candidates) {
      const issue = validateFeeRow(
        item.row,
        item.baseline,
        billingUnits ?? [],
        canEditFeeTaxRate,
      );
      if (issue) {
        form.setFields([
          { name: [item.key, issue.field], errors: [issue.message] },
        ]);
        message.error(issue.message);
        scrollToFirstTableError({
          rowKey: item.key,
          errorFields: [
            { name: [item.key, issue.field], errors: [issue.message] },
          ],
        });
        return;
      }
    }

    const rows = candidates.map((item) =>
      buildSaveRow({
        clientRowId: item.key,
        row: item.row,
        baseline: item.baseline,
        catalogTaxRate: feeSettings?.find(
          (setting) => setting.id === item.row.feeSettingId,
        )?.taxRate,
      }),
    );
    const requestKey = requestKeyHoldersRef.current[direction].keyFor(rows);
    persistenceRef.current(direction);
    const clearSubmittedDraft = prepareDraftClear(direction);
    setRowErrors((prev) => ({ ...prev, [side]: [], rateDetail: undefined }));
    try {
      const response = await orderFeeServiceSaveOrderFees(
        { orderId },
        { orderId, direction, requestKey, rows },
        { skipErrorHandler: true },
      );
      if (response && response.success !== false) clearSubmittedDraft();
      if (!mountedRef.current || currentOrderIdRef.current !== requestedOrderId)
        return;
      if (!response || response.success === false) {
        message.error('未能确认保存结果，原样重试不会重复新增');
        return;
      }
      requestKeyHoldersRef.current[direction].clear();
      for (const item of candidates) {
        if (item.isNew) forgetDraftRow(direction, item.key);
      }
      clearDirty(direction);
      message.success(
        response.replayed
          ? '这批费用此前已保存，已同步最新数据'
          : `已保存 ${rows.length} 笔${direction === RECEIVABLE ? '应收' : '应付'}费用`,
      );
      // 只刷新本侧：另一侧的草稿与基线完全保留。
      try {
        await (direction === RECEIVABLE
          ? receivableActionRef
          : payableActionRef
        ).current?.reload();
      } catch {
        message.warning('费用已保存，列表刷新失败，请手动刷新');
      }
      onFeeSaved?.(response.feeContentVersion);
    } catch (error) {
      if (!mountedRef.current || currentOrderIdRef.current !== requestedOrderId)
        return;
      const parsed = parseFeeSaveError(error);
      const rateDetail = describeRateMissing({
        reason: parsed.reason,
        metadata: parsed.metadata,
      });
      if (parsed.rowErrors.length > 0) {
        setRowErrors((prev) => ({
          ...prev,
          [side]: parsed.rowErrors,
          rateDetail,
        }));
        applyRowErrorsToForm(direction, parsed.rowErrors);
      } else if (rateDetail) {
        setRowErrors((prev) => ({ ...prev, rateDetail }));
      }
      message.error(
        rateDetail ? `${parsed.message}（${rateDetail}）` : parsed.message,
      );
    }
  };

  // 校验及提交期间冻结本侧输入，避免成功刷新覆盖请求发出后的新编辑；另一侧仍可编辑。
  const handleSaveSide = async (direction: number) => {
    const side = sideName(direction);
    if (savingRef.current[side]) return;
    savingRef.current[side] = true;
    setSaving((prev) => ({ ...prev, [side]: true }));
    try {
      await saveSide(direction);
    } finally {
      savingRef.current[side] = false;
      if (mountedRef.current) setSaving((prev) => ({ ...prev, [side]: false }));
    }
  };

  return handleSaveSide;
}
