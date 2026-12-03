import { App } from 'antd';
import { useState } from 'react';
import {
  orderFeeServiceBulkRemoveOrderFees,
  orderFeeServiceBulkUpdateOrderFees,
} from '@/services/roncin/orderFeeService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { RECEIVABLE } from './feeConstants';
import { sideName } from './orderFeeTableHelpers';
import type { OrderFeeTableTabsProps } from './orderFeeTableTypes';
import type { OrderFeeDrafts } from './useOrderFeeDrafts';
import type { OrderFeeSideWrites } from './useOrderFeeSave';

export type BulkActionType = 'settlementParty' | 'remove';

/** 构造批量契约目标：费用 ID + 勾选时的版本快照，按 ID 排序保持固定顺序。 */
const buildBulkTargets = (rows: API.OrderFee[]): API.BulkOrderFeeTarget[] =>
  [...rows]
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .map((row) => ({
      feeId: String(row.id),
      expectedVersion: String(row.version),
    }));

type OrderFeeBulkOptions = Pick<
  OrderFeeTableTabsProps,
  | 'orderId'
  | 'receivableActionRef'
  | 'payableActionRef'
  | 'selectedReceivableFeeIds'
  | 'selectedPayableFeeIds'
  | 'setSelectedReceivableFeeIds'
  | 'setSelectedPayableFeeIds'
  | 'onOpenBillWorkbench'
  | 'onFeeSaved'
  | 'feeWritesDisabled'
  | 'canUpdateFees'
> & {
  canDeleteSavedFees: boolean;
  drafts: Pick<
    OrderFeeDrafts,
    | 'getDirectionItems'
    | 'removeDeletedDrafts'
    | 'acceptDeletedRows'
    | 'hasDraftRow'
    | 'currentOrderIdRef'
    | 'mountedRef'
  >;
  writes: Pick<OrderFeeSideWrites, 'savingRef' | 'setSaving'>;
};

export function useOrderFeeBulkActions({
  orderId,
  receivableActionRef,
  payableActionRef,
  selectedReceivableFeeIds,
  selectedPayableFeeIds,
  setSelectedReceivableFeeIds,
  setSelectedPayableFeeIds,
  onOpenBillWorkbench,
  onFeeSaved,
  feeWritesDisabled,
  canUpdateFees,
  canDeleteSavedFees,
  drafts: {
    getDirectionItems,
    removeDeletedDrafts,
    acceptDeletedRows,
    hasDraftRow,
    currentOrderIdRef,
    mountedRef,
  },
  writes: { savingRef, setSaving },
}: OrderFeeBulkOptions) {
  const { message } = App.useApp();
  const [bulkActionContext, setBulkActionContext] = useState<
    { direction: number; type: BulkActionType } | undefined
  >(undefined);

  const getSelectedIds = (direction: number) =>
    direction === RECEIVABLE ? selectedReceivableFeeIds : selectedPayableFeeIds;

  const clearSelection = (direction: number) =>
    (direction === RECEIVABLE
      ? setSelectedReceivableFeeIds
      : setSelectedPayableFeeIds)([]);

  const openBulkAction = (direction: number, type: BulkActionType) =>
    setBulkActionContext({ direction, type });

  const closeBulkAction = () => setBulkActionContext(undefined);

  /** 由选中 ID 解析可执行批量操作的目标行：仅已保存且带版本的行。 */
  const getSelectedRows = (direction: number): API.OrderFee[] => {
    const selectedIds = new Set(getSelectedIds(direction).map(String));
    return getDirectionItems(direction).filter(
      (row) => row.id && selectedIds.has(String(row.id)) && row.version,
    );
  };
  /** 批量写入与建账均消费服务端逐费能力；混合选择显式报错，禁止静默过滤。 */
  const rejectUnavailableRows = (
    rows: API.OrderFee[],
    actionText: string,
    capability: 'canEdit' | 'canDelete' | 'canBill' = 'canEdit',
  ) => {
    const billedRows = rows.filter((row) => row[capability] !== true);
    if (billedRows.length === 0) return false;
    const names = billedRows
      .map((row) => row.feeName || row.feeCode || row.id || '')
      .filter(Boolean);
    const brief =
      names.slice(0, 3).join('、') + (names.length > 3 ? ' 等' : '');
    message.warning(
      `${billedRows.every((row) => row.hasActiveBill) ? `选中费用中有 ${billedRows.length} 笔已建账` : `选中费用中有 ${billedRows.length} 笔当前不可操作`}，不能${actionText}（${brief}），${billedRows.flatMap((row) => row.blockedReasons ?? []).join('；') || '请取消勾选后重试'}`,
    );
    return true;
  };

  /** 批量操作成功后：清空该表选择，刷新两表与关联账单/汇总链路；失败不调用以保留核对上下文。 */
  const handleBulkDone = (direction: number) => {
    clearSelection(direction);
    receivableActionRef.current?.reload();
    payableActionRef.current?.reload();
    onFeeSaved?.();
  };

  /** 建账入口显式资格校验：仅未建账费用可生成账单，混合勾选时明确拒绝。 */
  const handleOpenBill = (direction: number) => {
    if (savingRef.current[sideName(direction)]) return;
    const rows = getSelectedRows(direction);
    const selectedIds = getSelectedIds(direction);
    if (rows.length !== selectedIds.length) {
      message.warning('请先保存新增费用，再执行财务操作');
      return;
    }
    if (rows.length === 0) {
      message.warning('未找到勾选的费用，请刷新后重试');
      return;
    }
    if (rejectUnavailableRows(rows, '生成账单', 'canBill')) return;
    onOpenBillWorkbench(rows.map((row) => String(row.id)));
  };

  const updateSettlementParty = async (values: {
    settlementPartyId: string;
  }) => {
    if (!bulkActionContext) return false;
    const { direction } = bulkActionContext;
    if (
      savingRef.current[sideName(direction)] ||
      feeWritesDisabled ||
      !canUpdateFees
    )
      return false;
    const rows = getSelectedRows(direction);
    const selectedIds = getSelectedIds(direction);
    if (rows.length !== selectedIds.length) {
      message.warning('请先保存新增费用，再执行财务操作');
      return false;
    }
    if (rows.length === 0) {
      message.warning('请先勾选要修改的费用');
      return false;
    }
    if (rejectUnavailableRows(rows, '批量修改结算单位')) return false;
    try {
      const response = await orderFeeServiceBulkUpdateOrderFees(
        { orderId },
        {
          orderId,
          targets: buildBulkTargets(rows),
          settlementPartyId: values.settlementPartyId,
        },
      );
      if (!isWriteResponse(response)) return false;
      message.success(
        `已修改 ${response.updatedCount ?? rows.length} 笔费用的结算单位`,
      );
      handleBulkDone(direction);
      closeBulkAction();
      return true;
    } catch (error) {
      message.error(getErrorMessage(error, '批量修改结算单位失败'));
      return false;
    }
  };

  const removeFees = async (values: { reason?: string }) => {
    if (!bulkActionContext) return false;
    const { direction } = bulkActionContext;
    const side = sideName(direction);
    if (savingRef.current[side] || feeWritesDisabled) return false;
    const selectedIds = getSelectedIds(direction).map(String);
    const localIds = selectedIds.filter((id) => hasDraftRow(direction, id));
    const rows = getSelectedRows(direction);
    if (selectedIds.length === 0) {
      message.warning('请先勾选要删除的费用');
      return false;
    }
    if (localIds.length + rows.length !== selectedIds.length) {
      message.warning('勾选的费用已变化，请重新勾选后重试');
      return false;
    }
    if (rows.length > 0 && !canDeleteSavedFees) return false;
    if (rejectUnavailableRows(rows, '批量删除', 'canDelete')) return false;
    const requestedOrderId = orderId;
    savingRef.current[side] = true;
    setSaving((prev) => ({ ...prev, [side]: true }));
    try {
      let removedCount = 0;
      if (rows.length > 0) {
        const response = await orderFeeServiceBulkRemoveOrderFees(
          { orderId },
          {
            orderId,
            targets: buildBulkTargets(rows),
            reason: values.reason?.trim() || undefined,
          },
        );
        if (!isWriteResponse(response)) return false;
        removedCount = response.removedCount ?? rows.length;
      }
      if (currentOrderIdRef.current !== requestedOrderId) return true;

      const deletedIds = new Set(selectedIds);
      removeDeletedDrafts(direction, localIds, deletedIds);
      clearSelection(direction);
      message.success(`已删除 ${removedCount + localIds.length} 笔费用`);
      closeBulkAction();

      acceptDeletedRows(direction, deletedIds);
      await (direction === RECEIVABLE
        ? receivableActionRef
        : payableActionRef
      ).current?.reload();
      if (rows.length > 0) onFeeSaved?.();
      return true;
    } catch (error) {
      if (currentOrderIdRef.current === requestedOrderId)
        message.error(getErrorMessage(error, '批量删除费用失败'));
      return false;
    } finally {
      savingRef.current[side] = false;
      if (mountedRef.current) setSaving((prev) => ({ ...prev, [side]: false }));
    }
  };

  return {
    bulkActionContext,
    closeBulkAction,
    getSelectedIds,
    handleOpenBill,
    openBulkAction,
    removeFees,
    updateSettlementParty,
  };
}

export type OrderFeeBulkActions = ReturnType<typeof useOrderFeeBulkActions>;
