import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { seaOrderChangeServicePreviewSeaOrderSplit } from '@/services/roncin/seaOrderChangeService';
import { computeCanonicalSha256 } from '@/utils/hash';
import type { SplitPlan } from './split-allocations';
import {
  buildSplitPreviewInput,
  type SplitPreviewInput,
} from './split-requests';
import { getErrorMessage, type ResultConfig } from './splitUtils';
import type { OrderBusinessWritePolicy } from './use-order-lock-state';

/** 拆票域前缀：跨组件失效按该前缀 invalidate。 */
export const SPLIT_QUERY_PREFIX = 'order-split';

export function useSplitPreviewState() {
  const initialPreviewTriggeredRef = useRef(false);
  // 防抖后的预览输入进入 queryKey 驱动查询。
  const [debouncedPreviewInput, setDebouncedPreviewInput] =
    useState<SplitPreviewInput | null>(null);
  const resetPreview = useCallback(() => {
    setDebouncedPreviewInput(null);
    initialPreviewTriggeredRef.current = false;
  }, []);
  return {
    initialPreviewTriggeredRef,
    debouncedPreviewInput,
    setDebouncedPreviewInput,
    resetPreview,
  };
}

export function useSplitPreview({
  orderId,
  splitContext,
  contextError,
  loadingContext,
  baselineNeedsRefresh,
  lockWritePolicy,
  lockWritePolicyRef,
  plan,
  previewState,
}: {
  orderId: string;
  splitContext: API.SeaOrderSplitContextData | null;
  contextError: Error | null;
  loadingContext: boolean;
  baselineNeedsRefresh: boolean;
  lockWritePolicy: OrderBusinessWritePolicy;
  lockWritePolicyRef: RefObject<OrderBusinessWritePolicy>;
  plan: SplitPlan;
  previewState: ReturnType<typeof useSplitPreviewState>;
}) {
  const {
    results,
    note,
    containerAssignments,
    cargoAllocations,
    sharedAllocations,
    feeAssignments,
    attAssignments,
  } = plan;
  const {
    debouncedPreviewInput,
    setDebouncedPreviewInput,
    initialPreviewTriggeredRef,
  } = previewState;

  // 上下文未就绪或结果不足时不预览。
  const previewInput = useMemo<SplitPreviewInput | null>(() => {
    if (!splitContext || results.length < 2 || baselineNeedsRefresh)
      return null;
    return buildSplitPreviewInput(orderId, splitContext, {
      results,
      note,
      containerAssignments,
      cargoAllocations,
      sharedAllocations,
      feeAssignments,
      attAssignments,
    });
  }, [
    splitContext,
    results,
    orderId,
    note,
    containerAssignments,
    cargoAllocations,
    sharedAllocations,
    feeAssignments,
    attAssignments,
    baselineNeedsRefresh,
  ]);

  // 供结果分节在「匹配候选母单」后立即发起预览：直接写入防抖值绕过等待窗口
  const triggerPreview = (currentResults: ResultConfig[] = results) => {
    if (
      lockWritePolicyRef.current.disabled ||
      baselineNeedsRefresh ||
      !orderId ||
      !splitContext ||
      currentResults.length < 2
    ) {
      return;
    }
    setDebouncedPreviewInput(
      buildSplitPreviewInput(orderId, splitContext, {
        ...plan,
        results: currentResults,
      }),
    );
  };

  // 防抖收敛：预览输入变化后 300ms 才更新 queryKey；上下文就绪后的首次立即触发。
  // 预览竞态由 queryKey 隔离保证，不再手写竞态令牌。
  useEffect(() => {
    if (!previewInput) {
      setDebouncedPreviewInput(null);
      return undefined;
    }
    if (!initialPreviewTriggeredRef.current) {
      initialPreviewTriggeredRef.current = true;
      setDebouncedPreviewInput(previewInput);
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedPreviewInput(previewInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [previewInput]);

  // 预览查询：换参请求期间保留上一次结果（keepPreviousData），失败即清空；
  // 锁定/无版本信息时经 enabled 门禁不发请求。
  const previewQuery = useQuery({
    queryKey: [
      SPLIT_QUERY_PREFIX,
      'preview',
      { orderId, input: debouncedPreviewInput },
    ],
    enabled:
      Boolean(orderId) &&
      !lockWritePolicy.disabled &&
      !baselineNeedsRefresh &&
      debouncedPreviewInput?.kind === 'ready',
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const input = debouncedPreviewInput;
      if (input?.kind !== 'ready') {
        // enabled 已保证；此处仅为类型收窄兜底。
        throw new Error('缺少拆票预览参数');
      }
      const resp = await seaOrderChangeServicePreviewSeaOrderSplit(
        { orderId },
        input.request,
      );
      return resp?.data ?? null;
    },
    meta: { silent: true },
  });

  const previewData =
    !lockWritePolicy.disabled &&
    !baselineNeedsRefresh &&
    debouncedPreviewInput?.kind === 'ready' &&
    !previewQuery.error
      ? (previewQuery.data ?? null)
      : null;
  const previewError =
    debouncedPreviewInput?.kind === 'missing-versions'
      ? '缺少完整版本控制信息或候选版本未获取，无法进行拆票校验'
      : previewQuery.error
        ? getErrorMessage(previewQuery.error, '拆票校验未通过')
        : null;
  const previewing = previewQuery.isFetching;
  const previewMatchesInput =
    previewInput?.kind === 'ready' &&
    debouncedPreviewInput?.kind === 'ready' &&
    computeCanonicalSha256(previewInput.request) ===
      computeCanonicalSha256(debouncedPreviewInput.request);
  const canExecuteSplit =
    !lockWritePolicy.disabled &&
    !loadingContext &&
    !contextError &&
    !baselineNeedsRefresh &&
    Boolean(splitContext?.cargoItems?.length) &&
    previewMatchesInput &&
    !previewQuery.isFetching &&
    !previewQuery.isPlaceholderData &&
    Boolean(previewData?.isValid && previewData.conservationPassed);

  return {
    triggerPreview,
    previewData,
    previewError,
    previewing,
    canExecuteSplit,
  };
}
