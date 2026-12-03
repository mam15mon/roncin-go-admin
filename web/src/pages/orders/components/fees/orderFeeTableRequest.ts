import type { ProFormInstance } from '@ant-design/pro-components';
import type { Key, RefObject } from 'react';
import { orderFeeServiceListFees } from '@/services/roncin/orderFeeService';
import { unwrapList } from '@/utils/api';
import { feeDirectionCode } from './feeConstants';
import type { SaveRequestKeyHolder } from './feeSave';
import { type FeeSideSummary, summarizeFees } from './feeSummary';
import { refreshedFeeFormFields, toFeeFormRow } from './orderFeeTableHelpers';

export type FeeSideDraft = {
  baseline: API.OrderFee[];
  drafts: [string, API.OrderFee][];
  values: Record<string, API.OrderFee>;
  request?: { fingerprint: string; key: string };
};

export type FeeSideSnapshot = {
  orderId: string;
  items: API.OrderFee[];
};

type FeeSideRequestOptions = {
  direction: number;
  orderId: string;
  financeTermsOnly: boolean;
  canCreateFees: boolean;
  canUpdateFees: boolean;
  loadFees?: () => Promise<API.OrderFee[]>;
  sequence: RefObject<number>;
  latest: RefObject<FeeSideSnapshot | undefined>;
  setAll: (rows: API.OrderFee[]) => void;
  setSummary: (summary: FeeSideSummary) => void;
  setKeys: (keys: Key[]) => void;
  form: RefObject<ProFormInstance | undefined>;
  currentOrderIdRef: RefObject<string>;
  mountedRef: RefObject<boolean>;
  localReload: Set<number>;
  loadedDraftSides: Set<number>;
  restored: FeeSideDraft | null;
  draftRows: Record<number, Map<string, API.OrderFee>>;
  requestKeyHolder: SaveRequestKeyHolder;
  markDirty: (direction: number) => void;
  forgetRowPreviews: (rowIds: Set<string>) => void;
};

/**
 * 重新加载后同步表单：服务端版本已变化的行以服务端值覆盖本地输入（基线随之更新，
 * 保存只会基于最新版本）；版本未变的行保留未保存输入。仅在本侧重载时执行，
 * 另一侧表单不受影响。
 */
const syncRefreshedRows = (
  form: ProFormInstance | undefined,
  forgetRowPreviews: (rowIds: Set<string>) => void,
  previous: API.OrderFee[],
  next: API.OrderFee[],
) => {
  if (!form) return;
  const previousVersions = new Map(
    previous.map((item) => [item.id, item.version]),
  );
  const refreshed = next.filter(
    (item) =>
      item.id &&
      previousVersions.has(item.id) &&
      previousVersions.get(item.id) !== item.version,
  );
  if (refreshed.length === 0) return;

  form.setFieldsValue(
    Object.fromEntries(
      refreshed.map((item) => [item.id, refreshedFeeFormFields(item)]),
    ),
  );
  forgetRowPreviews(new Set(refreshed.map((item) => String(item.id))));
};

export async function loadOrderFeeSide({
  direction,
  orderId,
  financeTermsOnly,
  canCreateFees,
  canUpdateFees,
  loadFees,
  form,
  currentOrderIdRef,
  mountedRef,
  localReload,
  loadedDraftSides,
  restored,
  draftRows,
  requestKeyHolder,
  markDirty,
  forgetRowPreviews,
  ...refs
}: FeeSideRequestOptions) {
  if (!orderId) return { data: [], success: true };
  const requestedOrderId = orderId;
  const requestSequence = ++refs.sequence.current;
  const isCurrentRequest = () =>
    mountedRef.current &&
    currentOrderIdRef.current === requestedOrderId &&
    refs.sequence.current === requestSequence;
  const currentRows = () => {
    const result = refs.latest.current;
    return result?.orderId === currentOrderIdRef.current ? result.items : [];
  };
  const withDrafts = (items: API.OrderFee[]) => [
    ...draftRows[direction].values(),
    ...items.map(toFeeFormRow),
  ];
  const syncEditableKeys = (items: API.OrderFee[]) => {
    const savedKeys = items.flatMap((fee) =>
      fee.id &&
      (financeTermsOnly
        ? fee.version && !fee.hasActiveBill
        : canUpdateFees && fee.canEdit === true)
        ? [fee.id]
        : [],
    );
    refs.setKeys([...draftRows[direction].keys(), ...savedKeys]);
  };
  // 删除后仅重绘该侧已采纳快照，不读远端，保留其他费用的版本和输入。
  if (localReload.delete(direction)) {
    await Promise.resolve();
    if (!isCurrentRequest())
      return { data: withDrafts(currentRows()), success: true };
    const items = currentRows();
    refs.setAll(items);
    refs.setSummary(summarizeFees(items));
    syncEditableKeys(items);
    return { data: withDrafts(items), success: true };
  }
  if (restored && !loadedDraftSides.has(direction)) {
    loadedDraftSides.add(direction);
    draftRows[direction] = new Map(canCreateFees ? restored.drafts : []);
    requestKeyHolder.restore(restored.request);
    refs.latest.current = { orderId, items: restored.baseline };
    refs.setAll(restored.baseline);
    refs.setSummary(summarizeFees(restored.baseline));
    syncEditableKeys(restored.baseline);
    markDirty(direction);
    return { data: withDrafts(restored.baseline), success: true };
  }
  try {
    const fees = loadFees
      ? await loadFees()
      : unwrapList(await orderFeeServiceListFees({ orderId }));
    // 录入表只保留有效费用（费用无独立状态，服务端仅返回现存费用行）、
    // 最近请求结果与父级集合，笔数与金额消费同一有效集合。
    const items = fees.filter(
      (fee) => feeDirectionCode(fee.direction) === direction,
    );
    if (!isCurrentRequest()) {
      return { data: withDrafts(currentRows()), success: true };
    }
    const previous = currentRows();
    refs.latest.current = { orderId: requestedOrderId, items };
    syncRefreshedRows(form.current, forgetRowPreviews, previous, items);
    refs.setAll(items);
    refs.setSummary(summarizeFees(items));
    // 可编辑行常开编辑；新增行（草稿）保持编辑态。
    syncEditableKeys(items);
    return { data: withDrafts(items), success: true };
  } catch {
    if (isCurrentRequest()) return { data: [], success: false };
    return { data: withDrafts(currentRows()), success: true };
  }
}
