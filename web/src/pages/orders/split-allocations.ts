import { Form } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { DefaultOptionType } from 'antd/es/select';
import Decimal from 'decimal.js';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { calculateFeeCurrencySummaries, type ResultConfig } from './splitUtils';
import type { SeaExternalConfirmationFormValues } from './templates/components/sea/SeaExternalConfirmationFields';

type CargoAllocationMap = Record<
  string,
  Record<
    string,
    { packageCount: number; grossWeightKg: string; volumeCbm: string }
  >
>;

export type SplitPlan = {
  results: ResultConfig[];
  containerAssignments: Record<string, string>;
  cargoAllocations: CargoAllocationMap;
  sharedAllocations: CargoAllocationMap;
  feeAssignments: Record<string, string>;
  attAssignments: Record<string, string[]>;
  note: string;
};

export type SplitBaseline = {
  orderId: string;
  data: API.SeaOrderSplitContextData;
};

export type SplitDraft = SplitPlan & {
  baseline: SplitBaseline;
  confirmation: SeaExternalConfirmationFormValues;
};

export function useSplitAllocations({
  splitBaseline,
  splitContext,
  restoredDraft,
  draftKey,
  consumedDraft,
  markDirty,
  resetDirty,
  onBaselineReset,
  ensureSplitEditable,
  message,
}: {
  splitBaseline: SplitBaseline | null;
  splitContext: API.SeaOrderSplitContextData | null;
  restoredDraft: SplitDraft | null;
  draftKey: string;
  consumedDraft: RefObject<string | undefined>;
  markDirty: () => void;
  resetDirty: () => void;
  onBaselineReset: () => void;
  ensureSplitEditable: () => boolean;
  message: MessageInstance;
}) {
  const [results, setResults] = useState<ResultConfig[]>([]);

  // 分配状态
  const [containerAssignments, setContainerAssignments] = useState<
    Record<string, string>
  >({}); // containerId -> resultKey
  // 货物与共享箱均按来源明细、结果票记录件重尺。
  const [cargoAllocations, setCargoAllocations] = useState<CargoAllocationMap>(
    {},
  );
  const [sharedAllocations, setSharedAllocations] =
    useState<CargoAllocationMap>({});
  const [feeAssignments, setFeeAssignments] = useState<Record<string, string>>(
    {},
  ); // feeId -> resultKey
  const [attAssignments, setAttAssignments] = useState<
    Record<string, string[]>
  >({}); // attId -> resultKeys[]
  const [note, setNote] = useState<string>('');
  const [confirmationForm] = Form.useForm<SeaExternalConfirmationFormValues>();
  const confirmationActiveRef = useRef(false);
  confirmationActiveRef.current = results.some(
    (result) => result.targetType !== 'CURRENT',
  );

  // 下拉选项
  const [carrierOptions, setCarrierOptions] = useState<DefaultOptionType[]>([]);

  const feeCurrencySummaries = useMemo(
    () =>
      calculateFeeCurrencySummaries(
        splitContext?.draftFees || [],
        feeAssignments,
        results.map((result) => result.key),
      ),
    [splitContext?.draftFees, feeAssignments, results],
  );

  // 只在首次采纳或用户确认刷新后重建分配，不跟随查询缓存自动覆盖输入。
  useEffect(() => {
    if (!splitContext) return;
    if (restoredDraft && consumedDraft.current !== draftKey) {
      consumedDraft.current = draftKey;
      setResults(restoredDraft.results);
      setContainerAssignments(restoredDraft.containerAssignments);
      setCargoAllocations(restoredDraft.cargoAllocations);
      setSharedAllocations(restoredDraft.sharedAllocations);
      setFeeAssignments(restoredDraft.feeAssignments);
      setAttAssignments(restoredDraft.attAssignments);
      setNote(restoredDraft.note);
      confirmationForm.setFieldsValue(restoredDraft.confirmation);
      markDirty();
      return;
    }
    const ctx = splitContext;
    if (ctx.currentMasterBill?.shippingLineId) {
      setCarrierOptions([
        {
          label:
            ctx.currentMasterBill.shippingLineName ||
            ctx.currentMasterBill.shippingLineId,
          value: ctx.currentMasterBill.shippingLineId,
        },
      ]);
    }

    const defaultHouseNo = ctx.currentHouseBill?.houseNo
      ? `${ctx.currentHouseBill.houseNo}-1`
      : 'HBL-1';

    // 初始化结果
    const initialResults: ResultConfig[] = [
      {
        key: 'res-origin',
        role: 'ORIGINAL',
        title: `原票 (${ctx.orderNo})`,
        targetType: 'CURRENT',
        internalReferenceNo: ctx.internalReferenceNo,
        bookingNotes: ctx.bookingNotes,
        allocationNotes: ctx.allocationNotes,
        operationNotes: ctx.operationNotes,
      },
      {
        key: 'res-new-1',
        role: 'CREATED',
        title: '拆出新票 1',
        targetType: 'CURRENT',
        internalReferenceNo: '',
        bookingNotes: ctx.bookingNotes,
        allocationNotes: ctx.allocationNotes || '',
        operationNotes: ctx.operationNotes,
        houseNo: defaultHouseNo,
        issuerSource: 'SELF_ORGANIZATION',
      },
    ];
    setResults(initialResults);

    // 初始化集装箱整箱归属：默认全在原票
    const initialCntrMap: Record<string, string> = {};
    ctx.containers?.forEach((c: API.SeaOrderSplitContainerItem) => {
      if (c.id) {
        initialCntrMap[c.id] = 'res-origin';
      }
    });
    setContainerAssignments(initialCntrMap);

    // 初始化货物件重尺分配：原票全量，新票 0
    const initialCargoAlloc: CargoAllocationMap = {};
    ctx.cargoItems?.forEach((ci: API.SeaOrderSplitCargoItem) => {
      if (ci.id) {
        initialCargoAlloc[ci.id] = {
          'res-origin': {
            packageCount: ci.packageCount || 0,
            grossWeightKg: String(ci.grossWeightKg || '0'),
            volumeCbm: String(ci.volumeCbm || '0'),
          },
          'res-new-1': {
            packageCount: 0,
            grossWeightKg: '0',
            volumeCbm: '0',
          },
        };
      }
    });
    setCargoAllocations(initialCargoAlloc);

    // 初始化共享箱分配：原票全量，新票 0
    const initialSharedAlloc: CargoAllocationMap = {};
    ctx.sharedContainerAllocations?.forEach(
      (sa: API.SeaOrderSplitSharedContainerAllocationItem) => {
        if (sa.allocationId) {
          initialSharedAlloc[sa.allocationId] = {
            'res-origin': {
              packageCount: sa.packageCount || 0,
              grossWeightKg: String(sa.grossWeightKg || '0'),
              volumeCbm: String(sa.volumeCbm || '0'),
            },
            'res-new-1': {
              packageCount: 0,
              grossWeightKg: '0',
              volumeCbm: '0',
            },
          };
        }
      },
    );
    setSharedAllocations(initialSharedAlloc);

    // 费用默认全部留原票
    const initialFeeMap: Record<string, string> = {};
    ctx.draftFees?.forEach((f: API.SeaOrderSplitDraftFeeItem) => {
      if (f.id) {
        initialFeeMap[f.id] = 'res-origin';
      }
    });
    setFeeAssignments(initialFeeMap);

    // 附件默认全部分配到原票
    const initialAttMap: Record<string, string[]> = {};
    ctx.attachments?.forEach((a: API.SeaOrderSplitAttachmentItem) => {
      if (a.id) {
        initialAttMap[a.id] = ['res-origin'];
      }
    });
    setAttAssignments(initialAttMap);
    setNote('');
    if (confirmationActiveRef.current) confirmationForm.resetFields();
    onBaselineReset();
    resetDirty();
  }, [splitBaseline, splitContext, confirmationForm, resetDirty]);

  // 添加新票
  const handleAddResult = () => {
    if (!ensureSplitEditable()) return;
    markDirty();
    const nextIdx = results.filter((r) => r.role === 'CREATED').length + 1;
    const newKey = `res-new-${Date.now()}`;
    const defaultHouseNo = splitContext?.currentHouseBill?.houseNo
      ? `${splitContext.currentHouseBill.houseNo}-${nextIdx}`
      : `HBL-${nextIdx}`;
    const newRes: ResultConfig = {
      key: newKey,
      role: 'CREATED',
      title: `拆出新票 ${nextIdx}`,
      targetType: 'CURRENT',
      internalReferenceNo: '',
      bookingNotes: splitContext?.bookingNotes,
      allocationNotes: splitContext?.allocationNotes || '',
      operationNotes: splitContext?.operationNotes,
      houseNo: defaultHouseNo,
      issuerSource: 'SELF_ORGANIZATION',
    };
    const updated = [...results, newRes];
    setResults(updated);

    setCargoAllocations((prev) => {
      const next = { ...prev };
      for (const ciId of Object.keys(next)) {
        next[ciId] = {
          ...next[ciId],
          [newKey]: { packageCount: 0, grossWeightKg: '0', volumeCbm: '0' },
        };
      }
      return next;
    });

    setSharedAllocations((prev) => {
      const next = { ...prev };
      for (const saId of Object.keys(next)) {
        next[saId] = {
          ...next[saId],
          [newKey]: { packageCount: 0, grossWeightKg: '0', volumeCbm: '0' },
        };
      }
      return next;
    });
  };

  // 移除新票
  const handleRemoveResult = (key: string) => {
    if (!ensureSplitEditable()) return;
    if (results.filter((r) => r.role === 'CREATED').length <= 1) {
      message.warning('拆票必须至少保留一个拆出新票');
      return;
    }
    markDirty();
    const updated = results.filter((r) => r.key !== key);
    const nextContainers = { ...containerAssignments };
    Object.keys(nextContainers).forEach((cId) => {
      if (nextContainers[cId] === key) nextContainers[cId] = 'res-origin';
    });
    const nextFees = { ...feeAssignments };
    Object.keys(nextFees).forEach((fId) => {
      if (nextFees[fId] === key) nextFees[fId] = 'res-origin';
    });
    setResults(updated);
    setContainerAssignments(nextContainers);
    setFeeAssignments(nextFees);

    setCargoAllocations((prev) => {
      const next = { ...prev };
      for (const ci of splitContext?.cargoItems || []) {
        if (!ci.id || !next[ci.id]) continue;
        const removed = next[ci.id][key] || {
          packageCount: 0,
          grossWeightKg: '0',
          volumeCbm: '0',
        };
        const origin = next[ci.id]['res-origin'] || {
          packageCount: 0,
          grossWeightKg: '0',
          volumeCbm: '0',
        };
        const pkg =
          (Number(origin.packageCount) || 0) +
          (Number(removed.packageCount) || 0);
        const wt = new Decimal(origin.grossWeightKg || '0')
          .add(new Decimal(removed.grossWeightKg || '0'))
          .toString();
        const vol = new Decimal(origin.volumeCbm || '0')
          .add(new Decimal(removed.volumeCbm || '0'))
          .toString();
        const { [key]: _, ...rest } = next[ci.id];
        next[ci.id] = {
          ...rest,
          'res-origin': {
            packageCount: pkg,
            grossWeightKg: wt,
            volumeCbm: vol,
          },
        };
      }
      return next;
    });

    setSharedAllocations((prev) => {
      const next = { ...prev };
      for (const sa of splitContext?.sharedContainerAllocations || []) {
        if (!sa.allocationId || !next[sa.allocationId]) continue;
        const removed = next[sa.allocationId][key] || {
          packageCount: 0,
          grossWeightKg: '0',
          volumeCbm: '0',
        };
        const origin = next[sa.allocationId]['res-origin'] || {
          packageCount: 0,
          grossWeightKg: '0',
          volumeCbm: '0',
        };
        const pkg =
          (Number(origin.packageCount) || 0) +
          (Number(removed.packageCount) || 0);
        const wt = new Decimal(origin.grossWeightKg || '0')
          .add(new Decimal(removed.grossWeightKg || '0'))
          .toString();
        const vol = new Decimal(origin.volumeCbm || '0')
          .add(new Decimal(removed.volumeCbm || '0'))
          .toString();
        const { [key]: _, ...rest } = next[sa.allocationId];
        next[sa.allocationId] = {
          ...rest,
          'res-origin': {
            packageCount: pkg,
            grossWeightKg: wt,
            volumeCbm: vol,
          },
        };
      }
      return next;
    });
  };

  return {
    plan: {
      results,
      containerAssignments,
      cargoAllocations,
      sharedAllocations,
      feeAssignments,
      attAssignments,
      note,
    } satisfies SplitPlan,
    confirmationForm,
    carrierOptions,
    feeCurrencySummaries,
    setResults,
    setContainerAssignments,
    setCargoAllocations,
    setSharedAllocations,
    setFeeAssignments,
    setAttAssignments,
    setNote,
    setCarrierOptions,
    handleAddResult,
    handleRemoveResult,
  };
}
