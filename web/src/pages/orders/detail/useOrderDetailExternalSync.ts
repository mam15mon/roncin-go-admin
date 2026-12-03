import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { isTabDirty } from '@/components/layout/tabCloseGuard';
import type { OrderDetailFormValues } from '../order-kinds/form-values';
import type { OrderDetailFeaturesContext } from '../order-kinds/types';
import { seaDocumentFormValues } from '../sea-document-form';
import { useOrderChangeNotice } from '../use-order-change-notice';
import { useSeaOrderSave } from '../use-sea-order-save';
import { readEditingOrder } from './formHelpers';
import type {
  OrderDetailApp,
  OrderDetailData,
  OrderDetailLockState,
  OrderDetailTarget,
} from './types';
import type { OrderDetailFormState } from './useOrderDetailFormState';

type Options = {
  target: OrderDetailTarget;
  canAccessPage: boolean;
  data: OrderDetailData;
  form: OrderDetailFormState;
  refreshLockState: OrderDetailLockState['refresh'];
  app: OrderDetailApp;
  getModalOwnerSignal: () => AbortSignal;
};

export function useOrderDetailExternalSync({
  target: { orderId, orderFormIdentity, definition },
  canAccessPage,
  data: { loading, error, order, seaDocuments, draftScope, loadData },
  form: {
    formRef,
    templateActionsRef,
    detailDraftKey,
    currentDocuments,
    setDocumentBaseline,
    initialValues,
    saving,
    setSaving,
    setDirty,
  },
  refreshLockState,
  app: { message, modal },
  getModalOwnerSignal,
}: Options) {
  const [refreshingIdentity, setRefreshingIdentity] = useState<string>();
  const refreshing = Boolean(
    orderFormIdentity && refreshingIdentity === orderFormIdentity,
  );
  // 显式刷新标记携带发起时的订单身份与令牌；A 的迟到刷新不得操作 B 的模板。
  const pendingExplicitFormRefreshRef = useRef<{
    identity: string;
    token: number;
  } | null>(null);
  // 统一显式刷新令牌：发起时递增；订单身份切换时在 layout effect setup/cleanup 中递增，
  // 使旧身份的全部在途刷新立即失效（覆盖 A→B 与 A→B→回 A 往返）。
  const explicitRefreshTokenRef = useRef(0);
  const [explicitFormRefreshVersion, setExplicitFormRefreshVersion] =
    useState(0);

  const saveIdentityRef = useRef(orderFormIdentity);
  saveIdentityRef.current = orderFormIdentity;
  const seaSave = useSeaOrderSave(
    orderFormIdentity,
    async (isCurrent) => {
      const identity = orderFormIdentity;
      const bundle = await loadData();
      if (!isCurrent() || saveIdentityRef.current !== identity)
        throw new Error('订单已切换');
      if (!bundle?.order || !bundle.seaDocuments || !definition)
        throw new Error('订单已保存，但最新数据读取失败，请重试读取');
      setDocumentBaseline({ identity, documents: bundle.seaDocuments });
      templateActionsRef.current?.resetTo({
        id: bundle.order.id,
        version: bundle.order.version,
        ...definition.form.buildDetailInitialValues(
          bundle.order,
          bundle.shippingDocs,
          bundle.personnel,
        ),
        ...seaDocumentFormValues(bundle.seaDocuments),
      });
      changeNotice.acceptSnapshot(bundle.order);
      void refreshLockState();
    },
    detailDraftKey,
  );
  const changeNotice = useOrderChangeNotice({
    identity: orderFormIdentity,
    scope: draftScope,
    orderId,
    initialOrder: order,
    retainedDocuments: currentDocuments,
    enabled:
      (definition?.transportMode === 'sea' ||
        definition?.transportMode === 'air') &&
      canAccessPage &&
      Boolean(
        order && (definition?.transportMode === 'air' || currentDocuments),
      ) &&
      !error,
    paused: seaSave.frozen || saving || loading || refreshing,

    readEditingOrder: () =>
      readEditingOrder(
        formRef.current?.getFieldsValue(true) as
          | OrderDetailFormValues
          | undefined,
      ),
  });
  const refreshBusyRef = useRef(false);
  refreshBusyRef.current = seaSave.frozen || refreshing;

  const resetDirtyOnIdentityChange = useEffectEvent(
    (previousIdentity?: string, previousScope?: string) => {
      if (
        previousIdentity !== orderFormIdentity ||
        previousScope !== draftScope
      )
        setDirty(false);
    },
  );

  // 订单身份提交变化时同步作废旧身份的全部在途刷新。
  // 在 layout effect 的 setup 与 cleanup 中均递增 token 并清空 pending：
  // cleanup 在旧身份卸载/切换前同步执行，setup 在新身份挂载/切换后同步执行，
  // 彻底消除 render 阶段变异 ref，且不需要额外的 previousRef。
  useLayoutEffect(() => {
    explicitRefreshTokenRef.current += 1;
    pendingExplicitFormRefreshRef.current = null;
    setRefreshingIdentity(undefined);
    setSaving(false);
    return () => {
      // 先清旧身份的提示，再由新表单的 layout effect 恢复草稿状态。
      resetDirtyOnIdentityChange(orderFormIdentity, draftScope);
      explicitRefreshTokenRef.current += 1;
      pendingExplicitFormRefreshRef.current = null;
    };
  }, [orderFormIdentity, draftScope]);

  const refreshConfirmOpenRef = useRef(false);
  const destroyRefreshConfirmationRef = useRef<(() => void) | undefined>(
    undefined,
  );
  useEffect(
    () => () => destroyRefreshConfirmationRef.current?.(),
    [orderFormIdentity, draftScope],
  );

  /**
   * OrderFormTemplate 独占草稿与脏状态生命周期；显式刷新成功后由页面
   * 通过模板动作接口 resetTo 回填最新服务端值。刷新完成必须校验发起身份：
   * A 的迟到刷新不得清 B 的草稿或重置 B 的表单。
   */
  useEffect(() => {
    const pending = pendingExplicitFormRefreshRef.current;
    if (!pending) return;
    pendingExplicitFormRefreshRef.current = null;
    // 令牌与身份双重复核：覆盖「完成写入 pending 后、消费 effect 运行前」
    // 又有刷新发起或身份切换的窗口；刷新后无当前订单（如详情加载失败被
    // 清空）时同样保留草稿与脏状态。
    if (
      pending.token !== explicitRefreshTokenRef.current ||
      pending.identity !== orderFormIdentity ||
      !order
    ) {
      if (pending.identity === orderFormIdentity)
        setRefreshingIdentity(undefined);
      return;
    }
    setDocumentBaseline({
      identity: orderFormIdentity,
      documents: seaDocuments,
    });
    templateActionsRef.current?.resetTo({
      ...initialValues,
      id: order.id,
      version: order.version,
      seaMasterBillExpectedCandidateVersion: order.seaMasterBill?.version,
      ...seaDocumentFormValues(seaDocuments),
    });
    changeNotice.acceptSnapshot(order);
    setRefreshingIdentity(undefined);
  }, [
    explicitFormRefreshVersion,
    initialValues,
    order,
    orderFormIdentity,
    seaDocuments,
    changeNotice.acceptSnapshot,
  ]);

  const refreshOrderDataAndResetForm = useCallback(async () => {
    const requestedIdentity = orderFormIdentity;
    if (!requestedIdentity || refreshBusyRef.current) return false;
    const token = ++explicitRefreshTokenRef.current;
    setSaving(false);
    refreshBusyRef.current = true;
    setRefreshingIdentity(requestedIdentity);
    try {
      const bundle = await loadData();
      // 后续刷新发起或订单身份切换都会使当前令牌失效。
      if (token !== explicitRefreshTokenRef.current) return false;
      if (
        !bundle?.order ||
        bundle.order.id !== orderId ||
        (definition?.transportMode === 'sea' && !bundle.seaDocuments)
      )
        throw new Error('订单最新资料读取失败');
      // loadData 完成后再触发本次显式刷新重置，让 React 先用最新服务端响应重算 initialValues。
      pendingExplicitFormRefreshRef.current = {
        identity: requestedIdentity,
        token,
      };
      setExplicitFormRefreshVersion((version) => version + 1);
      return true;
    } catch {
      // 刷新失败保留草稿与当前表单，不触发显式重置
      if (token === explicitRefreshTokenRef.current) {
        setRefreshingIdentity(undefined);
        message.error('刷新失败，输入已保留，请稍后重试。');
      }
      return false;
    }
  }, [
    definition?.transportMode,
    loadData,
    message,
    orderFormIdentity,
    orderId,
  ]);

  const requestOrderRefresh = (
    refreshTypeState?: () => Promise<void> | void,
  ) => {
    if (
      !orderFormIdentity ||
      refreshBusyRef.current ||
      refreshConfirmOpenRef.current
    )
      return;
    const identity = orderFormIdentity;
    const token = explicitRefreshTokenRef.current;
    const editingVersion = formRef.current?.getFieldValue('version');
    const signal = getModalOwnerSignal();
    const proceed = async () => {
      if (
        signal.aborted ||
        saveIdentityRef.current !== identity ||
        token !== explicitRefreshTokenRef.current ||
        refreshBusyRef.current ||
        formRef.current?.getFieldValue('version') !== editingVersion
      )
        return;
      await Promise.allSettled([
        refreshOrderDataAndResetForm(),
        refreshLockState(),
        refreshTypeState?.(),
      ]);
    };
    const pathname = `/orders/${definition?.kind}/${orderId}`;
    if (!isTabDirty(resolveTabKey(pathname))) {
      void proceed();
      return;
    }
    refreshConfirmOpenRef.current = true;
    const confirmation = modal.confirm({
      title: '刷新订单资料',
      content: '当前修改尚未保存，刷新将覆盖这些内容。确定刷新吗？',
      okText: '确定刷新',
      cancelText: '取消',
      centered: true,
      onOk: proceed,
      afterClose: () => {
        signal.removeEventListener('abort', destroy);
        if (destroyRefreshConfirmationRef.current === destroy) {
          refreshConfirmOpenRef.current = false;
          destroyRefreshConfirmationRef.current = undefined;
        }
      },
    });

    function destroy() {
      signal.removeEventListener('abort', destroy);
      if (destroyRefreshConfirmationRef.current === destroy) {
        refreshConfirmOpenRef.current = false;
        destroyRefreshConfirmationRef.current = undefined;
      }
      confirmation.destroy();
    }
    destroyRefreshConfirmationRef.current = destroy;
    signal.addEventListener('abort', destroy, { once: true });
    if (signal.aborted) destroy();
  };

  const refreshOrderAndLock: OrderDetailFeaturesContext['refreshOrderAndLock'] =
    async (options) => {
      if (!options?.resetForm) {
        await Promise.all([loadData(), refreshLockState()]);
        return;
      }
      const pathname = `/orders/${definition?.kind}/${orderId}`;
      if (isTabDirty(resolveTabKey(pathname))) {
        await Promise.all([loadData(), refreshLockState()]);
        throw new Error(
          '详情页有未保存修改，输入已保留，请使用“刷新”确认更新。',
        );
      }
      const [refreshed] = await Promise.all([
        refreshOrderDataAndResetForm(),
        refreshLockState(),
      ]);
      if (!refreshed) throw new Error('详情刷新未完成，请手动刷新。');
    };

  return {
    seaSave,
    changeNotice,
    refreshing,
    saveIdentityRef,
    explicitRefreshTokenRef,
    requestOrderRefresh,
    refreshOrderAndLock,
  };
}

export type OrderDetailExternalSync = ReturnType<
  typeof useOrderDetailExternalSync
>;
