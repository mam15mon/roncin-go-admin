import { useQuery } from '@tanstack/react-query';
import { App } from 'antd';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  captureFormDraftSession,
  clearFormDraft,
  getFormDraft,
  getFormDraftKey,
  getFormDraftScope,
  prepareFormDraftClear,
  saveFormDraft,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { OrderBusinessType } from '@/enums.generated';
import { usePageForeground } from '@/hooks/usePageForeground';
import { history } from '@/router/history';
import { seaOrderChangeServiceGetSeaOrderSplitContext } from '@/services/roncin/seaOrderChangeService';
import {
  type SplitBaseline,
  type SplitDraft,
  useSplitAllocations,
} from './split-allocations';
import { executeSplit } from './split-execution';
import {
  SPLIT_QUERY_PREFIX,
  useSplitPreview,
  useSplitPreviewState,
} from './split-preview';
import { getErrorMessage } from './splitUtils';
import {
  getOrderBusinessWritePolicy,
  useOrderLockState,
} from './use-order-lock-state';

export function useSplitEditorState(orderId: string) {
  const location = history.location;
  const { initialState } = useInitialState();
  const draftKey = getFormDraftKey(
    resolveTabKey(location.pathname),
    location.pathname + location.search,
    getFormDraftScope(
      initialState?.currentUser?.id,
      initialState?.currentUser?.currentOrganization?.id,
    ),
  );
  const draftSession = useMemo(
    () => captureFormDraftSession(draftKey),
    [draftKey],
  );
  const restoredDraft = useMemo(
    () => getFormDraft<SplitDraft>(draftKey),
    [draftKey],
  );
  const consumedDraft = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    consumedDraft.current = undefined;
  }, [draftKey]);
  const { message, modal } = App.useApp();
  const activeOrderIdRef = useRef(orderId);
  activeOrderIdRef.current = orderId;
  useLayoutEffect(() => {
    activeOrderIdRef.current = orderId;
    return () => {
      activeOrderIdRef.current = '';
    };
  }, [orderId]);
  const access = useAccess();
  const canSplit = access.canOrder(OrderBusinessType.BUSINESS_TYPE_SE, 'split');
  const canReassign = access.canOrder(
    OrderBusinessType.BUSINESS_TYPE_SE,
    'reassign',
  );
  const canReadCargo = access.canOrder(
    OrderBusinessType.BUSINESS_TYPE_SE,
    'cargo_item.read',
  );
  const canCreateCargo = access.canOrder(
    OrderBusinessType.BUSINESS_TYPE_SE,
    'cargo_item.create',
  );
  const {
    state: lockState,
    loading: lockStateLoading,
    error: lockStateError,
    refresh: refreshLockState,
  } = useOrderLockState(orderId);
  const lockWritePolicy = getOrderBusinessWritePolicy({
    state: lockState,
    loading: lockStateLoading,
    error: lockStateError,
    canOperate: canSplit,
  });
  const lockWritePolicyRef = useRef(lockWritePolicy);
  lockWritePolicyRef.current = lockWritePolicy;

  const ensureSplitEditable = () => {
    const currentPolicy = lockWritePolicyRef.current;
    if (!currentPolicy.disabled) return true;
    message.warning(currentPolicy.reason || '订单当前不可拆票');
    return false;
  };

  const [submitting, setSubmitting] = useState(false);
  const [refreshingOrderId, setRefreshingOrderId] = useState<string>();
  const resumeCheckRef = useRef<() => void>(() => undefined);
  const foreground = usePageForeground(() => resumeCheckRef.current());

  // 拆票上下文：React Query 管理，orderId 变化自然重查；
  // 无拆票能力时不发起请求（与旧 loadContext 门禁一致）。
  const splitContextQuery = useQuery({
    queryKey: [SPLIT_QUERY_PREFIX, 'context', { orderId }],
    enabled: Boolean(orderId) && canSplit,
    // 独立箱货写入不会推进订单版本，检查上下文自身才能发现分配基线变化。
    refetchInterval: foreground && !submitting ? 15_000 : false,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      if (!orderId) {
        // enabled 已保证；此处仅为类型收窄兜底。
        throw new Error('缺少订单标识');
      }
      try {
        const resp = await seaOrderChangeServiceGetSeaOrderSplitContext({
          orderId,
        });
        if (!resp?.data) throw new Error('接口未返回拆票上下文，请重试');
        return resp.data;
      } catch (error) {
        // 非 Error 抛出统一包装，保证全局 onError 文案与旧 catch 一致。
        throw error instanceof Error
          ? error
          : new Error(getErrorMessage(error, '加载拆票上下文失败'));
      }
    },
  });
  resumeCheckRef.current = () => {
    if (canSplit && orderId && !submitting)
      void splitContextQuery.refetch({ cancelRefetch: false });
  };
  // 已采纳上下文是本次分配的编辑基线；后台重查只更新查询缓存，不能替换该基线。
  const [splitBaseline, setSplitBaseline] = useState<SplitBaseline | null>(
    restoredDraft?.baseline ?? null,
  );
  const splitContext =
    splitBaseline?.orderId === orderId ? splitBaseline.data : null;
  useEffect(() => {
    if (
      !splitContext &&
      splitContextQuery.isSuccess &&
      !splitContextQuery.isFetching &&
      splitContextQuery.data
    ) {
      setSplitBaseline({ orderId, data: splitContextQuery.data });
    }
  }, [
    orderId,
    splitContext,
    splitContextQuery.data,
    splitContextQuery.isSuccess,
    splitContextQuery.isFetching,
  ]);
  const loadingContext =
    (splitContextQuery.isFetching && !splitContext) ||
    refreshingOrderId === orderId;

  const { markDirty: markUnsaved, resetDirty: resetUnsaved } =
    useUnsavedChangesGuard({
      identity: orderId,
      draftKey,
    });
  const splitEditedRef = useRef(false);
  const editRevision = useRef(0);
  const persistDraftRef = useMemo<{ current: () => void }>(
    () => ({ current: () => undefined }),
    [draftKey],
  );
  const markDirty = useCallback(() => {
    splitEditedRef.current = true;
    editRevision.current += 1;
    markUnsaved();
    persistDraftRef.current();
  }, [markUnsaved, persistDraftRef]);
  const resetDirty = useCallback(() => {
    splitEditedRef.current = false;
    resetUnsaved();
    clearFormDraft(draftKey, draftSession);
  }, [resetUnsaved, draftKey, draftSession]);
  const [changedCargoOrderId, setChangedCargoOrderId] = useState<string>();
  const cargoChanged = changedCargoOrderId === orderId;
  const baselineNeedsRefresh =
    cargoChanged ||
    Boolean(
      splitContext &&
        splitContextQuery.data &&
        splitContextQuery.data !== splitContext,
    );

  const previewState = useSplitPreviewState();
  const { resetPreview } = previewState;
  const onBaselineReset = useCallback(() => {
    setChangedCargoOrderId(undefined);
    resetPreview();
  }, [resetPreview]);
  const allocations = useSplitAllocations({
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
  });
  const { plan, confirmationForm } = allocations;

  const persistDraft = () => {
    if (!splitEditedRef.current || !splitBaseline) return;
    saveFormDraft(
      draftKey,
      {
        baseline: splitBaseline,
        ...plan,
        confirmation: confirmationForm.getFieldsValue(true),
      } satisfies SplitDraft,
      draftSession,
    );
  };
  persistDraftRef.current = persistDraft;
  useLayoutEffect(() => {
    persistDraft();
  });
  useLayoutEffect(() => () => persistDraftRef.current(), [persistDraftRef]);

  const refreshSplitBaseline = async () => {
    const requestedOrderId = orderId;
    setRefreshingOrderId(requestedOrderId);
    try {
      const [contextResult] = await Promise.all([
        splitContextQuery.refetch(),
        refreshLockState(),
      ]);
      if (activeOrderIdRef.current !== requestedOrderId) return;
      if (contextResult.isSuccess && contextResult.data) {
        resetDirty();
        setSplitBaseline({
          orderId: requestedOrderId,
          data: contextResult.data,
        });
        // 相同内容的响应会被 React Query 复用，仍需解除货物写入后的过期标记。
        setChangedCargoOrderId(undefined);
      }
    } finally {
      setRefreshingOrderId((current) =>
        current === requestedOrderId ? undefined : current,
      );
    }
  };

  const handleRefresh = () => {
    if (!splitEditedRef.current) {
      void refreshSplitBaseline();
      return;
    }
    modal.confirm({
      title: '刷新拆票数据？',
      content:
        '刷新后将重新分配货物、箱、费用和附件，并清除当前未保存的拆票编辑。',
      okText: '确认刷新',
      cancelText: '保留编辑',
      onOk: refreshSplitBaseline,
    });
  };

  // 页签占位标题为中性「订单拆票」，加载成功后回填带单号的真实标题。
  useEffect(() => {
    if (splitContext?.orderNo && orderId && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('roncin:update-tab-title', {
          detail: {
            path: `/orders/sea-export/${orderId}/split`,
            title: `${splitContext.orderNo}_拆票`,
          },
        }),
      );
    }
  }, [splitContext?.orderNo, orderId]);

  const contextError = splitContextQuery.error;
  const preview = useSplitPreview({
    orderId,
    splitContext,
    contextError,
    loadingContext,
    baselineNeedsRefresh,
    lockWritePolicy,
    lockWritePolicyRef,
    plan,
    previewState,
  });
  const handleExecuteSplit = () =>
    executeSplit({
      orderId,
      splitContext,
      plan,
      confirmationForm,
      message,
      canExecuteSplit: preview.canExecuteSplit,
      previewError: preview.previewError,
      ensureSplitEditable,
      setSubmitting,
      prepareSubmittedDraft: () => {
        persistDraftRef.current();
        return prepareFormDraftClear(draftKey, draftSession);
      },
      editRevision,
      activeOrderIdRef,
      resetDirty,
    });

  return {
    access,
    message,
    canSplit,
    canReassign,
    canReadCargo,
    canCreateCargo,
    ensureSplitEditable,
    lockWritePolicy,
    refreshLockState,
    contextError,
    loadingContext,
    baselineNeedsRefresh,
    cargoChanged,
    splitContext,
    submitting,
    markDirty,
    handleRefresh,
    handleExecuteSplit,
    onCargoChanged: (changedOrderId: string | undefined) => {
      if (changedOrderId === activeOrderIdRef.current)
        setChangedCargoOrderId(changedOrderId);
    },
    allocations,
    ...preview,
  };
}
