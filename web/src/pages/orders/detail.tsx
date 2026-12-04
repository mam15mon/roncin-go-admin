import { useQueryClient } from '@tanstack/react-query';
import { App } from 'antd';
import { type ComponentType, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useParams } from 'react-router';
import { useAccess } from '@/app/access';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import { OrderAllowedAction, TradeDirection } from '@/enums.generated';
import { history } from '@/router/history';
import type { AbnormalCasePanelRef } from './abnormal-case-panel';
import { buildOrderRecordsSection } from './components/detail/OrderAuditTimelineSection';
import {
  buildOrderStatusExtra,
  buildOrderStatusSection,
} from './components/detail/OrderStatusSection';
import type { AttachmentModalRef } from './components/dialogs/AttachmentModal';
import {
  OrderDeleteDraftModal,
  type OrderDeleteDraftSnapshot,
} from './detail/OrderDeleteDraftModal';
import { OrderDetailFormTemplate } from './detail/OrderDetailFormTemplate';
import { OrderDetailHeaderActions } from './detail/OrderDetailHeaderActions';
import { OrderDetailLoadState } from './detail/OrderDetailLoadState';
import { OrderDetailModals } from './detail/OrderDetailModals';
import { OrderDetailNotices } from './detail/OrderDetailNotices';
import { useOrderDetailExternalSync } from './detail/useOrderDetailExternalSync';
import { useOrderDetailFormState } from './detail/useOrderDetailFormState';
import { useOrderDetailSave } from './detail/useOrderDetailSave';
import { useOrderDetailSections } from './detail/useOrderDetailSections';
import { useOrderDetailStatusActions } from './detail/useOrderDetailStatusActions';
import ImportHandlingPanel from './import-handling/ImportHandlingPanel';
import { getOrderKindDefinition } from './order-kinds/registry';
import type {
  OrderDetailFeaturesContext,
  OrderDetailFeaturesProps,
} from './order-kinds/types';
import type { ReleasePodPanelRef } from './release-pod-panel';
import { revealSeaFormErrors } from './templates';
import { useOrderAbnormalEntry } from './use-order-abnormal-entry';
import { useOrderDetailData } from './use-order-detail-data';
import {
  getOrderBusinessWritePolicy,
  useOrderLockState,
} from './use-order-lock-state';

/** 未提供类型扩展时，详情页只渲染通用布局。 */
const EmptyDetailFeatures: ComponentType<OrderDetailFeaturesProps> = ({
  children,
}) => <>{children({})}</>;

export default function OrderDetailPage() {
  const params = useParams<{ kind: string; id: string }>();

  const app = App.useApp();
  const { message } = app;
  const queryClient = useQueryClient();
  const access = useAccess();
  const kind = params.kind;
  const orderId = params.id;
  const definition = getOrderKindDefinition(kind);
  const canReadPersonnel = Boolean(
    definition && access.canOrder(definition.businessType, 'personnel.read'),
  );
  const canSearchPersonnel = Boolean(
    definition && access.canOrder(definition.businessType, 'create'),
  );

  const canAccessPage = Boolean(
    definition && access.canOrder(definition.businessType, 'read'),
  );
  const targetOrderId = canAccessPage ? orderId : undefined;
  const orderFormIdentity =
    definition && orderId ? `${definition.kind}:${orderId}` : undefined;

  const target = { definition, orderId, orderFormIdentity };
  const data = useOrderDetailData(targetOrderId, definition);
  const { loading, error, order, draftScope, loadData, containerSpecOptions } =
    data;
  const form = useOrderDetailFormState(kind, target, data);
  const {
    formRef,
    templateActionsRef,
    initialValues,
    currentDocuments,
    saving,
  } = form;
  const lock = useOrderLockState(targetOrderId);
  const {
    state: lockState,
    loading: lockStateLoading,
    error: lockStateError,
    refresh: refreshLockState,
  } = lock;
  const releasePodPanelRef = useRef<ReleasePodPanelRef | null>(null);
  const abnormalCasePanelRef = useRef<AbnormalCasePanelRef | null>(null);
  const attachmentModalRef = useRef<AttachmentModalRef | null>(null);
  const getModalOwnerSignal = useModalOwnerSignal();

  const panels = {
    releasePodPanelRef,
    abnormalCasePanelRef,
    attachmentModalRef,
  };
  const sync = useOrderDetailExternalSync({
    target,
    canAccessPage,
    data,
    form,
    refreshLockState,
    app,
    getModalOwnerSignal,
  });
  const {
    seaSave,
    changeNotice,
    refreshing,
    requestOrderRefresh,
    refreshOrderAndLock,
  } = sync;
  const [synchronizingLockChange, setSynchronizingLockChange] = useState(false);
  const [deleteDraft, setDeleteDraft] = useState<
    OrderDeleteDraftSnapshot & { draftScope?: string }
  >();
  // 只有订单会话变化才作废弹窗快照。同一订单的新版本不替换提交基线。
  if (
    deleteDraft &&
    (!canAccessPage ||
      deleteDraft.id !== orderId ||
      deleteDraft.id !== order?.id ||
      deleteDraft.kind !== definition?.kind ||
      deleteDraft.organizationId !== order?.organizationId ||
      deleteDraft.draftScope !== draftScope ||
      !access.canOperateOrganization(deleteDraft.organizationId))
  ) {
    setDeleteDraft(undefined);
  }

  useEffect(() => {
    if (
      order?.orderNo &&
      orderId &&
      order.id === orderId &&
      definition?.kind &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(
        new CustomEvent('roncin:update-tab-title', {
          detail: {
            path: `/orders/${definition.kind}/${orderId}`,
            title: `${order.orderNo}_${definition?.title || ''}详情`,
          },
        }),
      );
    }
  }, [order?.orderNo, order?.id, orderId, definition?.kind, definition?.title]);

  const lockWritePolicy = getOrderBusinessWritePolicy({
    state: lockState,
    loading: lockStateLoading || synchronizingLockChange,
    error: lockStateError,
    canOperate: access.canOperateOrganization(order?.organizationId),
    order,
  });
  const businessWritesDisabled = lockWritePolicy.disabled;
  // 重开只检查审核锁，不套用终止维度的内容写入门禁。
  const reopenBlockedReason =
    lockStateLoading || synchronizingLockChange
      ? '正在同步订单锁定状态，请稍候'
      : lockStateError || !lockState
        ? '订单锁定状态加载失败，请刷新后重试'
        : lockState.isLocked
          ? '订单已锁定，请先解锁再重开订单'
          : undefined;

  useOrderAbnormalEntry({
    order,
    orderId,
    kind: definition?.kind,
    loading,
    error: Boolean(error),
    canRead: Boolean(
      definition &&
        access.canOrder(definition.businessType, 'abnormal_case.read'),
    ),
    panelRef: abnormalCasePanelRef,
  });

  // 有效只读 = 无编辑动作权限或业务写入关闭；分节构建器与模板壳必须使用同一判定。
  const effectiveReadonly =
    order?.allowedActions?.includes(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_EDIT,
    ) !== true || businessWritesDisabled;

  const businessWritePolicyRef = useRef(lockWritePolicy);
  businessWritePolicyRef.current = lockWritePolicy;
  const ensureBusinessWriteAllowed = () => {
    const currentPolicy = businessWritePolicyRef.current;
    if (!currentPolicy.disabled) return true;
    message.warning(currentPolicy.reason || '订单当前不可编辑');
    return false;
  };

  const { handleSaveEdit, onOrderDataChanged, onImportServiceSaved } =
    useOrderDetailSave({
      target,
      data,
      form,
      sync,
      refreshLockState,
      ensureBusinessWriteAllowed,
      message,
    });
  const { templateProps, formSections } = useOrderDetailSections({
    definition,
    data,
    form,
    canReadPartners: access.canReadPartners,
    canReadPersonnel,
    canSearchPersonnel,
    readonly:
      effectiveReadonly ||
      refreshing ||
      (definition?.transportMode === 'sea' && seaSave.frozen),
    onOrderDataChanged,
  });
  const status = useOrderDetailStatusActions({
    data,
    refreshLockState,
    lockWritePolicy,
    reopenBlockedReason,
    ensureBusinessWriteAllowed,
    canOperateOrganization: access.canOperateOrganization,
    sync,
    app,
    getModalOwnerSignal,
  });

  // 已加载的订单后台刷新时保留表单实例及未保存的草稿。
  if (!definition || !canAccessPage || !order || !status) {
    return (
      <OrderDetailLoadState
        kind={kind}
        target={target}
        canAccessPage={canAccessPage}
        data={data}
      />
    );
  }
  const { statusActions, canOperateOrderWorkspace } = status;

  const hasAction = (action: number) =>
    access.canOperateOrganization(order.organizationId) &&
    order.allowedActions?.includes(action) === true;
  const canDeleteDraft = hasAction(
    OrderAllowedAction.ORDER_ALLOWED_ACTION_DELETE,
  );

  // 类型详情扩展以同一订单身份重挂载：扩展持有自己的请求与本地状态，
  // 只通过 context 读取业务输入与通用刷新命令。
  const DetailFeatures = definition.DetailFeatures ?? EmptyDetailFeatures;
  const detailFeaturesContext: OrderDetailFeaturesContext = {
    kind: definition.kind,
    orderId: orderId || '',
    order,
    orderFormIdentity: orderFormIdentity || '',
    businessWritesDisabled,
    businessWriteBlockedReason: lockWritePolicy.reason,
    canOrder: (operation) =>
      access.canOrder(definition.businessType, operation),
    searchShippingLines: templateProps.searchShippingLines,
    searchLocations: templateProps.searchLocations,
    containerSpecOptions,
    refreshOrderAndLock,
    ensureBusinessWriteAllowed,
  };
  const isSea = definition.transportMode === 'sea';
  const headerSaving = saving || seaSave.status === 'saving' || refreshing;
  const headerWritesDisabled =
    businessWritesDisabled || refreshing || (isSea && seaSave.frozen);
  const headerWriteBlockedReason =
    isSea && seaSave.frozen
      ? '请先等待保存完成或重试同步结果'
      : (lockWritePolicy.reason ??
        (refreshing
          ? '正在刷新订单，请稍候'
          : saving
            ? '正在保存订单，请稍候'
            : undefined));

  const openDeleteDraft = () => {
    if (
      deleteDraft ||
      !canDeleteDraft ||
      headerWritesDisabled ||
      headerSaving ||
      !orderId ||
      order.id !== orderId ||
      !order.orderNo ||
      !order.version ||
      !order.organizationId
    )
      return;

    setDeleteDraft({
      id: orderId,
      orderNo: order.orderNo,
      version: order.version,
      kind: definition.kind,
      organizationId: order.organizationId,
      draftScope,
    });
  };

  return (
    <DetailFeatures key={orderFormIdentity} context={detailFeaturesContext}>
      {(features) => {
        const synchronizeLockChange = async () => {
          setSynchronizingLockChange(true);
          try {
            await Promise.all([loadData(), refreshLockState()]);
            await features.refreshTypeState?.();
          } finally {
            setSynchronizingLockChange(false);
          }
        };

        const onRefresh = () => requestOrderRefresh(features.refreshTypeState);

        return (
          <>
            <OrderDetailNotices
              isSea={isSea}
              changed={changeNotice.changed}
              seaSave={seaSave}
              refreshing={refreshing}
              onRefresh={onRefresh}
              message={message}
            />
            <OrderDetailFormTemplate
              key={`${orderFormIdentity}:${draftScope}`}
              tabKey={
                definition && orderId
                  ? resolveTabKey(`/orders/${definition.kind}/${orderId}`)
                  : undefined
              }
              draftScope={draftScope}
              draftPathname={form.detailDraftPath}
              draftMetadata={currentDocuments}
              loading={false}
              readonly={effectiveReadonly}
              editingDisabled={refreshing || (isSea && seaSave.frozen)}
              formRef={formRef}
              actionsRef={templateActionsRef}
              initialValues={initialValues}
              onFinish={handleSaveEdit}
              onDirtyChange={form.setDirty}
              submitter={false}
              header={
                <OrderDetailHeaderActions
                  definition={definition}
                  orderId={orderId}
                  order={order}
                  features={features}
                  form={form}
                  panels={panels}
                  canOrder={detailFeaturesContext.canOrder}
                  hasAction={hasAction}
                  ensureBusinessWriteAllowed={ensureBusinessWriteAllowed}
                  onOpenDeleteDraft={openDeleteDraft}
                  onRefresh={onRefresh}
                  message={message}
                  saving={headerSaving}
                  lock={lock}
                  lockStateLoading={lockStateLoading || synchronizingLockChange}
                  businessWritesDisabled={headerWritesDisabled}
                  businessWriteBlockedReason={headerWriteBlockedReason}
                  onSynchronizeLockChange={synchronizeLockChange}
                />
              }
              prependSections={
                definition.tradeDirection ===
                TradeDirection.TRADE_DIRECTION_IMPORT
                  ? [
                      {
                        key: 'importHandling',
                        title: '进口服务',
                        extra: buildOrderStatusExtra(order, statusActions),
                        content: (
                          <ImportHandlingPanel
                            order={order}
                            expectedVersion={
                              formRef.current?.getFieldValue('version') ??
                              initialValues.version
                            }
                            readonly={
                              effectiveReadonly || refreshing || seaSave.frozen
                            }
                            blockedReason={lockWritePolicy.reason}
                            onSaved={onImportServiceSaved}
                          />
                        ),
                      },
                    ]
                  : [buildOrderStatusSection(order, statusActions)]
              }
              sections={
                features.actualContainers ||
                features.sharedVoyageMaintenance ||
                features.airCargoWorkspace ||
                features.airTransportMaintenance ||
                features.airDocumentActions
                  ? definition.form
                      .buildSections({
                        ...templateProps,
                        actualContainers: features.actualContainers,
                        airCargoWorkspace: features.airCargoWorkspace,
                        airTransportMaintenance:
                          features.airTransportMaintenance,
                        airDocumentActions: features.airDocumentActions,
                        sharedVoyageMaintenance:
                          features.sharedVoyageMaintenance,
                      })
                      .filter(
                        (section) =>
                          section.key !== 'internalPersonnel' ||
                          canReadPersonnel,
                      )
                  : formSections
              }
              onRevealError={({ errorFields }) =>
                revealSeaFormErrors(errorFields)
              }
              appendSections={[
                buildOrderRecordsSection(order, features.appendTabs),
              ]}
            />

            {features.overlays}

            {deleteDraft && (
              <OrderDeleteDraftModal
                snapshot={deleteDraft}
                submitDisabled={
                  !canDeleteDraft || headerWritesDisabled || headerSaving
                }
                onClose={() => setDeleteDraft(undefined)}
                onDeleted={() => {
                  flushSync(() => {
                    // 模板按当前页签、详情路径和工作区清草稿，并同步撤销未保存标记。
                    templateActionsRef.current?.resetTo();
                    setDeleteDraft(undefined);
                  });
                  queryClient.removeQueries({
                    queryKey: ['order-detail', deleteDraft.id],
                  });
                  message.success('草稿订单已删除');
                  void history.push(`/orders/${deleteDraft.kind}`);
                }}
              />
            )}

            <OrderDetailModals
              panels={panels}
              orderFormIdentity={orderFormIdentity}
              draftScope={draftScope}
              canOrder={detailFeaturesContext.canOrder}
              canOperateOrderWorkspace={canOperateOrderWorkspace}
              lockWritePolicy={lockWritePolicy}
            />
          </>
        );
      }}
    </DetailFeatures>
  );
}
