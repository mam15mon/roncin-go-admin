import type { SplitPlan } from './split-allocations';
import { buildSeaOrderSplitTargets, type ResultConfig } from './splitUtils';

/**
 * 拆票预览输入：ready 表示可发起预览请求（完整请求体进 queryKey）；
 * missing-versions 表示缺少版本控制信息，只本地报错不发请求。
 */
export type SplitPreviewInput =
  | { kind: 'ready'; request: API.PreviewSeaOrderSplitRequest }
  | { kind: 'missing-versions' };

// 构造拆票结果明细
export function buildSplitResults(
  splitContext: API.SeaOrderSplitContextData | null,
  {
    results: currentResults,
    containerAssignments: currentContainers,
    cargoAllocations: currentCargoAllocs,
    sharedAllocations: currentSharedAllocs,
    feeAssignments: currentFees,
    attAssignments: currentAtts,
  }: SplitPlan,
): API.SeaOrderSplitResultInput[] {
  return currentResults.map((r) => {
    const feeIds = Object.entries(currentFees)
      .filter(([, resKey]) => resKey === r.key)
      .map(([fId]) => fId);

    const attIds = Object.entries(currentAtts)
      .filter(([, resKeys]) => resKeys.includes(r.key))
      .map(([aId]) => aId);

    const cIds = Object.entries(currentContainers)
      .filter(([, resKey]) => resKey === r.key)
      .map(([cId]) => cId);

    const cargoAllocs = (splitContext?.cargoItems || []).map((ci) => {
      const a = currentCargoAllocs[ci.id || '']?.[r.key] || {
        packageCount: 0,
        grossWeightKg: '0',
        volumeCbm: '0',
      };
      return {
        cargoItemId: ci.id || '',
        packageCount: Number(a.packageCount) || 0,
        grossWeightKg: String(a.grossWeightKg || '0'),
        volumeCbm: String(a.volumeCbm || '0'),
      };
    });

    const sharedAllocs = (splitContext?.sharedContainerAllocations || []).map(
      (sa) => {
        const a = currentSharedAllocs[sa.allocationId || '']?.[r.key] || {
          packageCount: 0,
          grossWeightKg: '0',
          volumeCbm: '0',
        };
        return {
          allocationId: sa.allocationId || '',
          packageCount: Number(a.packageCount) || 0,
          grossWeightKg: String(a.grossWeightKg || '0'),
          volumeCbm: String(a.volumeCbm || '0'),
        };
      },
    );

    let houseBill: API.SeaOrderSplitHouseBillInput | undefined;
    if (r.role === 'CREATED' && splitContext?.documentStructure === 'HOUSE') {
      houseBill = {
        houseNo: r.houseNo || '',
        issuerSource: r.issuerSource || 'SELF_ORGANIZATION',
        issuerPartnerId: r.issuerPartnerId,
        note: r.houseBillNote,
      };
    }

    return {
      clientResultKey: r.key,
      resultRole: r.role,
      clientTargetKey: r.key,
      draftFeeIds: feeIds,
      attachmentReferenceIds: attIds,
      containerIds: cIds,
      cargoAllocations: cargoAllocs,
      sharedContainerAllocations:
        sharedAllocs.length > 0 ? sharedAllocs : undefined,
      houseBill,
      internalReferenceNo: r.internalReferenceNo,
      bookingNotes: r.bookingNotes,
      allocationNotes: r.allocationNotes,
      operationNotes: r.operationNotes,
    };
  });
}

// 构造全量预期版本字典
export function buildExpectedVersions(
  splitContext: API.SeaOrderSplitContextData | null,
  currentResults: ResultConfig[],
): API.SeaOrderSplitExpectedVersions | undefined {
  if (!splitContext) return undefined;
  if (!splitContext.orderVersion || !splitContext.currentLinkVersion) {
    return undefined;
  }
  const cargoItemVersions: Record<string, string> = {};
  for (const ci of splitContext.cargoItems || []) {
    if (!ci.id || !ci.version) return undefined;
    cargoItemVersions[ci.id] = String(ci.version);
  }
  const containerVersions: Record<string, string> = {};
  for (const c of splitContext.containers || []) {
    if (!c.id || !c.version) return undefined;
    containerVersions[c.id] = String(c.version);
  }
  const feeVersions: Record<string, string> = {};
  for (const f of splitContext.draftFees || []) {
    if (!f.id || !f.version) return undefined;
    feeVersions[f.id] = String(f.version);
  }
  const sharedContainerVersions: Record<string, string> = {};
  for (const sa of splitContext.sharedContainerAllocations || []) {
    if (sa.sharedContainerId && sa.sharedContainerVersion) {
      sharedContainerVersions[sa.sharedContainerId] = String(
        sa.sharedContainerVersion,
      );
    }
  }
  const candidateMblVersions: Record<string, string> = {};
  const candidateTeVersions: Record<string, string> = {};
  for (const r of currentResults) {
    if (r.targetType === 'CANDIDATE') {
      if (
        !r.candidateId ||
        !r.candidateVersion ||
        !r.candidateTeId ||
        !r.candidateTeVersion
      ) {
        return undefined;
      }
      candidateMblVersions[r.candidateId] = String(r.candidateVersion);
      candidateTeVersions[r.candidateTeId] = String(r.candidateTeVersion);
    }
  }

  return {
    orderVersion: String(splitContext.orderVersion),
    linkVersion: String(splitContext.currentLinkVersion),
    currentHblVersion: splitContext.currentHouseBill?.version
      ? String(splitContext.currentHouseBill.version)
      : undefined,
    cargoItemVersions,
    containerVersions,
    feeVersions,
    sharedContainerVersions:
      Object.keys(sharedContainerVersions).length > 0
        ? sharedContainerVersions
        : undefined,
    candidateMblVersions,
    candidateTeVersions,
    attachmentReferenceFingerprint: splitContext.attachmentReferenceFingerprint,
  };
}

export function buildSplitPreviewInput(
  orderId: string,
  splitContext: API.SeaOrderSplitContextData,
  plan: SplitPlan,
): SplitPreviewInput {
  const expectedVersions = buildExpectedVersions(splitContext, plan.results);
  if (!expectedVersions) return { kind: 'missing-versions' };
  return {
    kind: 'ready',
    request: {
      orderId,
      note: plan.note ? plan.note.trim() : undefined,
      targets: buildSeaOrderSplitTargets(plan.results),
      results: buildSplitResults(splitContext, plan),
      expectedVersions,
    },
  };
}
