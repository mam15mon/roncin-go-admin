import type { ProFormInstance } from '@ant-design/pro-components';
import { type Key, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { generateUUID } from '@/utils/uuid';
import { PAYABLE, RECEIVABLE } from './feeConstants';
import {
  feeRowChanged,
  NEW_FEE_ROW_PREFIX,
  SaveRequestKeyHolder,
} from './feeSave';
import { type FeeRowErrors, sideName } from './orderFeeTableHelpers';
import type { FeeEditingPermissions } from './orderFeeTablePermissions';
import { type FeeSideSnapshot, loadOrderFeeSide } from './orderFeeTableRequest';
import type { ResolvedOrderFeeTableTabsProps } from './orderFeeTableTypes';
import { useOrderFeeDraftSession } from './useOrderFeeDraftSession';
import { useOrderFeePreviews } from './useOrderFeePreviews';

type OrderFeeDraftOptions = Pick<
  ResolvedOrderFeeTableTabsProps,
  | 'draftActionsRef'
  | 'orderId'
  | 'reloadToken'
  | 'receivableActionRef'
  | 'payableActionRef'
  | 'setAllReceivableItems'
  | 'setAllPayableItems'
  | 'setReceivableSummary'
  | 'setPayableSummary'
  | 'canCreateFees'
  | 'canUpdateFees'
  | 'feeRowsLocked'
  | 'loadFees'
  | 'onDraftChange'
  | 'columnSettingScope'
  | 'feeSettings'
  | 'settlementParties'
  | 'billingUnits'
  | 'order'
  | 'customerName'
> & { permissions: FeeEditingPermissions };

export function useOrderFeeDrafts({
  draftActionsRef,
  orderId,
  reloadToken,
  receivableActionRef,
  payableActionRef,
  setAllReceivableItems,
  setAllPayableItems,
  setReceivableSummary,
  setPayableSummary,
  canCreateFees,
  canUpdateFees,
  feeRowsLocked,
  loadFees,
  onDraftChange,
  columnSettingScope,
  feeSettings,
  settlementParties,
  billingUnits,
  order,
  customerName,
  permissions,
}: OrderFeeDraftOptions) {
  const { canSaveFees, financeTermsOnly, canEditSavedRow, changedSavedRow } =
    permissions;
  const {
    draftKeys,
    restoredDrafts,
    persistenceRef,
    clearDraft,
    prepareDraftClear,
    writeDraft,
  } = useOrderFeeDraftSession(draftActionsRef, columnSettingScope);
  const loadedDraftSides = useRef(new Set<number>());
  const restoredFormSides = useRef(new Set<number>());
  const currentOrderIdRef = useRef(orderId);
  const localReloadRef = useRef(new Set<number>());
  const mountedRef = useRef(true);
  const receivableRequestSequenceRef = useRef(0);
  const payableRequestSequenceRef = useRef(0);

  const latestReceivableResultRef = useRef<FeeSideSnapshot | undefined>(
    undefined,
  );
  const latestPayableResultRef = useRef<FeeSideSnapshot | undefined>(undefined);

  // 两侧均为多行常开编辑，各自维护编辑行与草稿基线。
  const [receivableEditableKeys, setReceivableEditableKeys] = useState<Key[]>(
    [],
  );
  const [payableEditableKeys, setPayableEditableKeys] = useState<Key[]>([]);
  const receivableEditable =
    feeRowsLocked || !canSaveFees ? [] : receivableEditableKeys;
  const payableEditable =
    feeRowsLocked || !canSaveFees ? [] : payableEditableKeys;

  const [dirty, setDirty] = useState({ receivable: false, payable: false });

  const [rowErrors, setRowErrors] = useState<FeeRowErrors>({
    receivable: [],
    payable: [],
  });
  const receivableFormRef = useRef<ProFormInstance | undefined>(undefined);
  const payableFormRef = useRef<ProFormInstance | undefined>(undefined);
  const draftRowsRef = useRef<Record<number, Map<string, API.OrderFee>>>({
    [RECEIVABLE]: new Map(),
    [PAYABLE]: new Map(),
  });
  const requestKeyHoldersRef = useRef<Record<number, SaveRequestKeyHolder>>({
    [RECEIVABLE]: new SaveRequestKeyHolder(generateUUID),
    [PAYABLE]: new SaveRequestKeyHolder(generateUUID),
  });
  const receivableGuard = useUnsavedChangesGuard({
    enabled: Boolean(orderId),
    identity: orderId,
    draftKey: draftKeys[RECEIVABLE],
  });
  const payableGuard = useUnsavedChangesGuard({
    enabled: Boolean(orderId),
    identity: orderId,
    draftKey: draftKeys[PAYABLE],
  });
  const formRefOf = (direction: number) =>
    direction === RECEIVABLE ? receivableFormRef : payableFormRef;
  const markDirty = (direction: number) => {
    if (direction === RECEIVABLE) receivableGuard.markDirty();
    else payableGuard.markDirty();
    setDirty((prev) =>
      prev[sideName(direction)]
        ? prev
        : { ...prev, [sideName(direction)]: true },
    );
  };
  const clearDirty = (direction: number) => {
    clearDraft(direction);
    if (direction === RECEIVABLE) receivableGuard.resetDirty();
    else payableGuard.resetDirty();
    setDirty((prev) =>
      prev[sideName(direction)]
        ? { ...prev, [sideName(direction)]: false }
        : prev,
    );
  };
  const hasDraft = dirty.receivable || dirty.payable;
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  useEffect(() => {
    onDraftChangeRef.current?.(hasDraft);
  }, [hasDraft]);

  /** 按方向取该表最近一次成功加载的有效费用行（版本号快照来源）。 */
  const getDirectionItems = (direction: number): API.OrderFee[] => {
    const result =
      direction === RECEIVABLE
        ? latestReceivableResultRef.current
        : latestPayableResultRef.current;
    return result?.orderId === orderId ? result.items : [];
  };

  /** 与保存使用相同的字段比较，改回原值后恢复无改动状态。 */
  const refreshDirty = (direction: number) => {
    const form = formRefOf(direction).current;
    const changed =
      draftRowsRef.current[direction].size > 0 ||
      getDirectionItems(direction).some(
        (row) =>
          row.id &&
          canEditSavedRow(row) &&
          changedSavedRow({ ...row, ...form?.getFieldValue([row.id]) }, row),
      );
    if (changed) {
      markDirty(direction);
      persistenceRef.current(direction);
    } else clearDirty(direction);
  };

  const previews = useOrderFeePreviews({
    orderId,
    reloadToken,
    receivableEditable,
    payableEditable,
    feeSettings,
    loadFees,
    refreshDirty,
  });
  const { resetPreviews, resolveRowRatePreview, forgetRowPreviews } = previews;
  const initialRateScope = useRef(`${orderId}:${reloadToken}`);
  currentOrderIdRef.current = orderId;

  useEffect(() => {
    mountedRef.current = true;
    setReceivableEditableKeys([]);
    setPayableEditableKeys([]);
    resetPreviews(initialRateScope.current);
    return () => {
      mountedRef.current = false;
      receivableRequestSequenceRef.current += 1;
      payableRequestSequenceRef.current += 1;
    };
  }, [resetPreviews]);

  const lastResetIdentity = useRef({ orderId, reloadToken });
  const resetDrafts = useRef(() => {});
  resetDrafts.current = () => {
    localReloadRef.current.clear();
    resetPreviews(`${orderId}:${reloadToken}`);
    setRowErrors({ receivable: [], payable: [] });
    setDirty({ receivable: false, payable: false });
    for (const holder of Object.values(requestKeyHoldersRef.current)) {
      holder.clear();
    }
    for (const rows of Object.values(draftRowsRef.current)) rows.clear();
    receivableGuard.resetDirty();
    payableGuard.resetDirty();
    for (const direction of [RECEIVABLE, PAYABLE]) clearDraft(direction);
  };
  // 切换订单或外部确认刷新后丢弃草稿，表格随 key 重建并重新加载。
  useEffect(() => {
    if (
      lastResetIdentity.current.orderId === orderId &&
      lastResetIdentity.current.reloadToken === reloadToken
    )
      return;
    lastResetIdentity.current = { orderId, reloadToken };
    resetDrafts.current();
  }, [orderId, reloadToken]);

  persistenceRef.current = (direction) => {
    const isDirty = direction === RECEIVABLE ? dirty.receivable : dirty.payable;
    if (
      (!isDirty && draftRowsRef.current[direction].size === 0) ||
      !formRefOf(direction).current
    )
      return;
    writeDraft(direction, {
      baseline: getDirectionItems(direction),
      drafts: [...draftRowsRef.current[direction]],
      values: formRefOf(direction).current?.getFieldsValue(true) ?? {},
      request: requestKeyHoldersRef.current[direction].snapshot(),
    });
  };
  useLayoutEffect(() => {
    for (const direction of [RECEIVABLE, PAYABLE]) {
      const draft = restoredDrafts[direction];
      const form = formRefOf(direction).current;
      if (
        draft &&
        loadedDraftSides.current.has(direction) &&
        form &&
        !restoredFormSides.current.has(direction)
      ) {
        restoredFormSides.current.add(direction);
        form.setFieldsValue(draft.values);
      }
      persistenceRef.current(direction);
    }
  });
  useLayoutEffect(
    () => () => {
      persistenceRef.current(RECEIVABLE);
      persistenceRef.current(PAYABLE);
    },
    [draftKeys],
  );

  // 默认计费单位：优先查找“票”（PIAO / 包含票），否则选用首项
  const defaultBillingUnit =
    billingUnits?.find(
      (u) => u.code === 'PIAO' || u.name === '票' || u.name?.includes('票'),
    ) || billingUnits?.[0];

  /** 在本侧表格顶部新增一行；新增行以 dataSource 模式加入，允许同时存在多行。 */
  const handleAddRow = (direction: number) => {
    if (feeRowsLocked || !canCreateFees) return;
    const isReceivable = direction === RECEIVABLE;
    const newId = `${NEW_FEE_ROW_PREFIX}${generateUUID()}`;
    const defaultPartyId = isReceivable
      ? order?.customerId
      : order?.bookingAgentId;
    const defaultPartyName = isReceivable
      ? customerName ||
        settlementParties?.find((p) => p.id === defaultPartyId)?.name
      : settlementParties?.find((p) => p.id === defaultPartyId)?.name;
    const record: API.OrderFee = {
      id: newId,
      direction,
      currency: 'CNY',
      quantity: '1',
      billingUnitId: defaultBillingUnit?.id,
      billingUnit: defaultBillingUnit?.name,
      settlementPartyId: defaultPartyId,
      settlementPartyName: defaultPartyName,
    };
    const actionRef = isReceivable ? receivableActionRef : payableActionRef;
    const added = actionRef.current?.addEditRecord?.(record, {
      position: 'top',
      newRecordType: 'dataSource',
    });
    if (added === false) return;
    draftRowsRef.current[direction].set(newId, record);
    markDirty(direction);
    resolveRowRatePreview(newId, direction, 'CNY');
  };
  const rowLabelOf = (direction: number, clientRowId: string) => {
    const baseline = getDirectionItems(direction).find(
      (item) => item.id === clientRowId,
    );
    if (baseline) return baseline.feeName || baseline.feeCode || '费用';
    const settingId = formRefOf(direction).current?.getFieldValue([
      clientRowId,
      'feeSettingId',
    ]);
    const setting = feeSettings?.find((item) => item.id === settingId);
    return setting?.nameZh || setting?.feeCode || '新增费用';
  };
  const sideRefsOf = (direction: number) =>
    direction === RECEIVABLE
      ? {
          sequence: receivableRequestSequenceRef,
          latest: latestReceivableResultRef,
          setAll: setAllReceivableItems,
          setSummary: setReceivableSummary,
          setKeys: setReceivableEditableKeys,
        }
      : {
          sequence: payableRequestSequenceRef,
          latest: latestPayableResultRef,
          setAll: setAllPayableItems,
          setSummary: setPayableSummary,
          setKeys: setPayableEditableKeys,
        };

  const loadSide = (direction: number) =>
    loadOrderFeeSide({
      ...sideRefsOf(direction),
      direction,
      orderId,
      financeTermsOnly,
      canCreateFees,
      canUpdateFees,
      loadFees,
      form: formRefOf(direction),
      currentOrderIdRef,
      mountedRef,
      localReload: localReloadRef.current,
      loadedDraftSides: loadedDraftSides.current,
      restored: restoredDrafts[direction],
      draftRows: draftRowsRef.current,
      requestKeyHolder: requestKeyHoldersRef.current[direction],
      markDirty,
      forgetRowPreviews,
    });

  const getDraftRow = (direction: number, id: string) =>
    draftRowsRef.current[direction].get(id);

  const hasDraftRow = (direction: number, id: string) =>
    draftRowsRef.current[direction].has(id);

  const forgetDraftRow = (direction: number, id: string) =>
    draftRowsRef.current[direction].delete(id);

  const getLatestItems = () => [
    ...(latestReceivableResultRef.current?.items ?? []),
    ...(latestPayableResultRef.current?.items ?? []),
  ];

  // 删除成功后才移除本地草稿，失败时全部输入和选择保留。
  const removeDeletedDrafts = (
    direction: number,
    localIds: string[],
    deletedIds: Set<string>,
  ) => {
    const side = sideName(direction);
    for (const id of localIds) forgetDraftRow(direction, id);
    setRowErrors((prev) => ({
      ...prev,
      [side]: prev[side].filter((error) => !deletedIds.has(error.clientRowId)),
    }));
    const remainingChanged = getDirectionItems(direction).some(
      (row) =>
        row.id &&
        !deletedIds.has(row.id) &&
        row.canEdit === true &&
        feeRowChanged(
          {
            ...row,
            ...formRefOf(direction).current?.getFieldValue([row.id]),
          },
          row,
        ),
    );
    if (draftRowsRef.current[direction].size === 0 && !remainingChanged)
      clearDirty(direction);
  };

  // 只采纳明确被删除的行，其余行保留版本和草稿基线。
  const acceptDeletedRows = (direction: number, deletedIds: Set<string>) => {
    const refs = sideRefsOf(direction);
    refs.latest.current = {
      orderId,
      items: getDirectionItems(direction).filter(
        (row) => !deletedIds.has(String(row.id)),
      ),
    };
    localReloadRef.current.add(direction);
  };

  return {
    acceptDeletedRows,
    clearDirty,
    currentOrderIdRef,
    dirty,
    forgetDraftRow,
    formRefOf,
    getDirectionItems,
    getDraftRow,
    getLatestItems,
    handleAddRow,
    hasDraft,
    hasDraftRow,
    loadSide,
    markDirty,
    mountedRef,
    persistenceRef,
    prepareDraftClear,
    previews,
    receivableEditable,
    payableEditable,
    refreshDirty,
    requestKeyHoldersRef,
    removeDeletedDrafts,
    rowErrors,
    rowLabelOf,
    setPayableEditableKeys,
    setReceivableEditableKeys,
    setRowErrors,
  };
}

export type OrderFeeDrafts = ReturnType<typeof useOrderFeeDrafts>;
