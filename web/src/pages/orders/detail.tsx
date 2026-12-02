import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  PageContainer,
  type ProFormInstance,
} from '@ant-design/pro-components';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  type MenuProps,
  Result,
  Skeleton,
} from 'antd';
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useParams } from 'react-router';
import { useAccess } from '@/app/access';
import {
  getFormDraft,
  getFormDraftKey,
  parseFormDraftMetadata,
  prepareFormDraftClear,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { isTabDirty } from '@/components/layout/tabCloseGuard';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import { SectionCard } from '@/components/ui';
import { OrderFormTemplate } from '@/components/ui/order-template/OrderFormTemplate';
import type {
  OrderFormTemplateActions,
  OrderFormTemplateProps,
} from '@/components/ui/order-template/types';
import {
  OrderAllowedAction,
  OrderClosureStatus,
  OrderPersonnelRole,
  OrderTerminationStatus,
  TradeDirection,
} from '@/enums.generated';
import { searchShippingLineOptions } from '@/features/master-data/shipping-lines';
import { history } from '@/router/history';
import { orderServiceUpdateOrder } from '@/services/roncin/orderService';
import type { RequestOptions } from '@/utils/requestClient';
import { generateUUID } from '@/utils/uuid';
import AbnormalCasePanel, {
  type AbnormalCasePanelRef,
} from './abnormal-case-panel';
import {
  PARTNER_ROLES,
  searchPartnersByRole,
  searchShippingAgentOptions,
} from './common';
import { buildOrderRecordsSection } from './components/detail/OrderAuditTimelineSection';
import OrderDetailHeader from './components/detail/OrderDetailHeader';
import {
  buildOrderStatusExtra,
  buildOrderStatusSection,
  type OrderStatusSectionActions,
} from './components/detail/OrderStatusSection';
import AttachmentModal, {
  type AttachmentModalRef,
} from './components/dialogs/AttachmentModal';
import OrderPageHeader from './components/OrderPageHeader';
import ImportHandlingPanel from './import-handling/ImportHandlingPanel';
import {
  confirmOrderClosure,
  confirmOrderFlow,
  confirmOrderTermination,
} from './order-detail-transitions';
import { acceptsAirSaveBaseline } from './order-kinds/air-export/air-save-baseline';
import type { OrderDetailFormValues } from './order-kinds/form-values';
import { getOrderKindDefinition } from './order-kinds/registry';
import { acceptsImportServiceSaveBaseline } from './order-kinds/sea-import/service-save-baseline';
import type {
  OrderDetailFeaturesContext,
  OrderDetailFeaturesProps,
} from './order-kinds/types';
import ReleasePodPanel, { type ReleasePodPanelRef } from './release-pod-panel';
import {
  buildSeaDocumentUpdate,
  mergeSeaDocumentBaseline,
  seaDocumentFormValues,
} from './sea-document-form';
import { revealSeaFormErrors } from './templates';
import { airDocumentImportPatch } from './templates/air-document-import';
import type { TemplateProps } from './templates/types';
import { useOrderAbnormalEntry } from './use-order-abnormal-entry';
import { useOrderChangeNotice } from './use-order-change-notice';
import { useOrderDetailData } from './use-order-detail-data';
import {
  getOrderBusinessWritePolicy,
  useOrderLockState,
} from './use-order-lock-state';
import { useSeaOrderSave } from './use-sea-order-save';

/** 未提供类型扩展时，详情页只渲染通用布局。 */
const EmptyDetailFeatures: React.ComponentType<OrderDetailFeaturesProps> = ({
  children,
}) => <>{children({})}</>;

/** 首次初值只在当前单据挂载时生效，后续服务端快照统一由显式 resetTo 回填。 */
function OrderDetailFormTemplate(
  props: OrderFormTemplateProps<OrderDetailFormValues>,
) {
  const [initialValues] = useState(props.initialValues);
  return (
    <OrderFormTemplate<OrderDetailFormValues>
      {...props}
      initialValues={initialValues}
    />
  );
}

export default function OrderDetailPage() {
  const params = useParams<{ kind: string; id: string }>();
  const formRef = useRef<ProFormInstance | undefined>(undefined);
  // 草稿更新幂等键：每次提交意图一个键；失败重试沿用同键，成功后重新生成。
  // 后端以「同键 + 同 expectedVersion 重放返回当前草稿」保护超时重试场景。
  const updateIdempotencyKeyRef = useRef(generateUUID());
  const templateActionsRef = useRef<
    OrderFormTemplateActions<OrderDetailFormValues> | undefined
  >(undefined);
  const { message, modal } = App.useApp();
  const access = useAccess();
  const queryClient = useQueryClient();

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

  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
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

  const {
    loading,
    error,
    order,
    shippingDocs,
    seaDocuments,
    personnel,
    cargoCategoryOptions,
    locationOptions,
    searchLocations,
    currencyOptions,
    containerSpecOptions,
    personnelOptions,
    draftScope,
    loadData,
  } = useOrderDetailData(targetOrderId, definition);

  const detailDraftPath = `/orders/${kind}/${orderId}`;
  const detailDraftKey = getFormDraftKey(
    resolveTabKey(detailDraftPath),
    detailDraftPath,
    draftScope,
  );
  const restoredDocuments = useMemo(() => {
    const saved = getFormDraft<{ __draftMetadata?: string }>(detailDraftKey);
    if (!saved?.__draftMetadata) return undefined;
    return parseFormDraftMetadata<API.SeaOrderDocuments>(saved.__draftMetadata);
  }, [detailDraftKey]);
  const [documentBaseline, setDocumentBaseline] = useState<{
    identity?: string;
    documents?: API.SeaOrderDocuments;
  }>();
  const currentDocuments =
    documentBaseline?.identity === orderFormIdentity
      ? documentBaseline?.documents
      : (restoredDocuments ?? seaDocuments);
  useEffect(() => {
    if (seaDocuments && documentBaseline?.identity !== orderFormIdentity)
      setDocumentBaseline({
        identity: orderFormIdentity,
        documents: restoredDocuments ?? seaDocuments,
      });
  }, [
    documentBaseline?.identity,
    orderFormIdentity,
    seaDocuments,
    restoredDocuments,
  ]);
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
    readEditingOrder: () => {
      const values = formRef.current?.getFieldsValue(true) as
        | OrderDetailFormValues
        | undefined;
      if (!values) return undefined;
      const master = values.seaMasterBill as
        | API.SeaMasterBillSummary
        | undefined;
      return {
        masterContentVersion: values.seaMasterBillContentVersion,
        order: {
          id: values.id,
          version: values.version,
          airExport: values.airExport,
          seaMasterBill: master
            ? {
                ...master,
                version:
                  values.seaMasterBillExpectedCandidateVersion == null
                    ? undefined
                    : String(values.seaMasterBillExpectedCandidateVersion),
              }
            : undefined,
          seaDocumentLinkVersion: values.seaDocumentLinkVersion,
          seaDocumentStructure: values.seaDocumentStructure,
        },
      };
    },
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

  const releasePodPanelRef = useRef<ReleasePodPanelRef | null>(null);
  const abnormalCasePanelRef = useRef<AbnormalCasePanelRef | null>(null);
  const attachmentModalRef = useRef<AttachmentModalRef | null>(null);
  const getModalOwnerSignal = useModalOwnerSignal();
  const statusTransitionConfirmOpenRef = useRef(false);
  const refreshConfirmOpenRef = useRef(false);
  const destroyRefreshConfirmationRef = useRef<(() => void) | undefined>(
    undefined,
  );
  useEffect(
    () => () => destroyRefreshConfirmationRef.current?.(),
    [orderFormIdentity, draftScope],
  );

  const {
    state: lockState,
    loading: lockStateLoading,
    error: lockStateError,
    refresh: refreshLockState,
  } = useOrderLockState(targetOrderId);
  const [synchronizingLockChange, setSynchronizingLockChange] = useState(false);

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

  // 未保存值和原始文档基线随仍打开的业务页签恢复。
  const initialValues = useMemo(
    () => ({
      ...(definition?.form.buildDetailInitialValues(
        order,
        shippingDocs,
        personnel,
      ) ?? {}),
      ...seaDocumentFormValues(currentDocuments),
      id: order?.id,
      version: order?.version,
      seaMasterBillExpectedCandidateVersion: order?.seaMasterBill?.version,
    }),
    [definition, order, shippingDocs, personnel, currentDocuments],
  );

  const resetEditableForm = () =>
    templateActionsRef.current?.resetTo({
      ...initialValues,
      id: order?.id,
      version: order?.version,
      seaMasterBillExpectedCandidateVersion: order?.seaMasterBill?.version,
      ...seaDocumentFormValues(currentDocuments),
    });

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
  const reopenBlockedReasonRef = useRef(reopenBlockedReason);
  reopenBlockedReasonRef.current = reopenBlockedReason;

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

  const businessWritePolicyRef = useRef(lockWritePolicy);
  businessWritePolicyRef.current = lockWritePolicy;
  const orderRef = useRef(order);
  orderRef.current = order;

  const ensureBusinessWriteAllowed = () => {
    const currentPolicy = businessWritePolicyRef.current;
    if (!currentPolicy.disabled) return true;
    message.warning(currentPolicy.reason || '订单当前不可编辑');
    return false;
  };

  // 3. 复用与新建页 100% 相同的一套分节构建器（传入 isDetail: true）
  // 服务端已把当前订单各引用的展示名随聚合返回；将其注入各候选项入口，
  // 保证首批候选缺失时 Select 仍显示名称而非原始 ID（与 SeaCarrierField 同范式）。
  const currentOption = (id?: string, name?: string) =>
    id && name ? { label: name, value: id } : undefined;
  const customerOption = currentOption(order?.customerId, order?.customerName);
  const bookingAgentOption = currentOption(
    order?.bookingAgentId,
    order?.bookingAgentName,
  );
  const foreignAgentOption = currentOption(
    order?.foreignAgentId,
    order?.foreignAgentName,
  );
  const shippingAgentOption = currentOption(
    order?.shippingAgentId,
    order?.shippingAgentName,
  );
  const shippingLineOption = currentOption(
    order?.shippingLineId,
    order?.shippingLineName,
  );
  const locationSeedOptions = [
    currentOption(order?.originLocationId, order?.originLocationName),
    currentOption(order?.destinationLocationId, order?.destinationLocationName),
    currentOption(order?.dischargeLocationId, order?.dischargeLocationName),
    currentOption(order?.transitLocationId, order?.transitLocationName),
  ].filter(
    (option): option is { label: string; value: string } =>
      option !== undefined &&
      !locationOptions.some((item) => item.value === option.value),
  );
  const seededLocationOptions = [...locationOptions, ...locationSeedOptions];
  const withSeededOptions = <
    T extends { label: string; value: string | number },
  >(
    search: (keyword?: string, requestOptions?: RequestOptions) => Promise<T[]>,
    seeds: Array<{ label: string; value: string | number }>,
  ) => {
    if (seeds.length === 0) return search;
    return async (keyword?: string, requestOptions?: RequestOptions) => {
      const options = await search(keyword, requestOptions);
      const existing = new Set(options.map((item) => item.value));
      const missing = seeds.filter((seed) => !existing.has(seed.value));
      return [...(missing as T[]), ...options];
    };
  };
  const customerSeeds = customerOption ? [customerOption] : [];
  const bookingAgentSeeds = bookingAgentOption ? [bookingAgentOption] : [];
  const foreignAgentSeeds = foreignAgentOption ? [foreignAgentOption] : [];
  const partnerOptions = (
    role: number,
    seeds: Array<{ label: string; value: string }>,
  ) =>
    access.canReadPartners
      ? withSeededOptions(
          (keyword, requestOptions) =>
            searchPartnersByRole(role, keyword, requestOptions),
          seeds,
        )
      : async () => seeds;
  const shippingAgentSeeds = shippingAgentOption ? [shippingAgentOption] : [];
  const shippingLineSeeds = shippingLineOption ? [shippingLineOption] : [];
  const creatorUserId = personnel.find(
    (item) => item.role === OrderPersonnelRole.ORDER_PERSONNEL_ROLE_CREATOR,
  )?.userId;
  const templateProps = useMemo<TemplateProps>(
    () => ({
      businessType: definition?.businessType,
      orderKind: definition?.kind,
      cargoCategoryOptions,
      locationOptions: seededLocationOptions,
      searchLocations: withSeededOptions(searchLocations, locationSeedOptions),
      currencyOptions,
      containerSpecOptions,
      isDetail: true,
      organizationId: order?.organizationId,
      seaHouseOrderSourceOrderId: order?.id,
      seaDocuments: currentDocuments,
      airTransportSnapshot: order?.airExport?.master,
      onAirDocumentImport: (...args) =>
        templateActionsRef.current?.applyValues(
          airDocumentImportPatch(...args),
        ),
      searchCustomers: partnerOptions(PARTNER_ROLES.CUSTOMER, customerSeeds),
      searchShippingLines: withSeededOptions(
        searchShippingLineOptions,
        shippingLineSeeds,
      ),
      searchBookingAgents: partnerOptions(
        PARTNER_ROLES.SUPPLIER,
        bookingAgentSeeds,
      ),
      searchForeignAgents: partnerOptions(
        PARTNER_ROLES.FOREIGN_AGENT,
        foreignAgentSeeds,
      ),
      searchShippingAgents: withSeededOptions(
        searchShippingAgentOptions,
        shippingAgentSeeds,
      ),
      setCustomerCode: (code?: string) =>
        formRef.current?.setFieldValue('customerCode', code ?? ''),
      personnelOptions,
      // 创建人可能已停用或不在可选人员中，姓名使用订单详情的只读投影。
      creator: creatorUserId
        ? { userId: creatorUserId, displayName: order?.creatorName ?? '' }
        : undefined,
      personnelReadonly: !canSearchPersonnel,
      readonly:
        effectiveReadonly ||
        refreshing ||
        (definition?.transportMode === 'sea' && seaSave.frozen),
      onOrderDataChanged: async (document?: 'master' | 'house' | 'mode') => {
        const identity = orderFormIdentity;
        const token = explicitRefreshTokenRef.current;
        const previousOrderVersion = formRef.current?.getFieldValue(
          'version',
        ) as string | undefined;
        const previousMasterBillId = formRef.current?.getFieldValue([
          'seaMasterBill',
          'masterBillId',
        ]) as string | undefined;
        const previousMasterVersion = formRef.current?.getFieldValue(
          'seaMasterBillExpectedCandidateVersion',
        ) as OrderDetailFormValues['seaMasterBillExpectedCandidateVersion'];
        const bundle = await loadData();
        if (
          token !== explicitRefreshTokenRef.current ||
          saveIdentityRef.current !== identity ||
          !bundle?.seaDocuments
        )
          return;
        const latest = bundle.seaDocuments;
        // 正式动作只推进一次订单版本；重读包含其他更新时，不能给旧普通字段草稿套用新版本。
        if (
          previousOrderVersion &&
          bundle.order?.version &&
          BigInt(bundle.order.version) === BigInt(previousOrderVersion) + 1n
        )
          formRef.current?.setFieldValue('version', bundle.order.version);
        const latestMasterBill = bundle.order?.seaMasterBill;
        // 只采纳本次主单动作的递增版本；重读包含其他写入时保留旧草稿版本，由保存时的冲突校验保护。
        if (
          document === 'master' &&
          previousMasterBillId &&
          previousMasterVersion &&
          previousMasterBillId === latestMasterBill?.masterBillId &&
          latestMasterBill?.version &&
          BigInt(latestMasterBill.version) ===
            BigInt(previousMasterVersion) + 1n
        ) {
          const editingMaster = formRef.current?.getFieldValue(
            'seaMasterBill',
          ) as API.SeaMasterBillSummary;
          // 主单动作只证明 MBL 自身推进，不能顺带采纳他人更新的独立航程。
          formRef.current?.setFieldValue('seaMasterBill', {
            ...editingMaster,
            version: latestMasterBill.version,
            status: latestMasterBill.status,
          });
          formRef.current?.setFieldValue(
            'seaMasterBillExpectedCandidateVersion',
            latestMasterBill.version,
          );
        }
        setDocumentBaseline((previous) => ({
          identity,
          documents: mergeSeaDocumentBaseline(
            previous?.identity === identity
              ? previous?.documents
              : currentDocuments,
            latest,
            document,
          ),
        }));
        const fields = seaDocumentFormValues(latest);
        if (document === 'master') {
          formRef.current?.setFieldValue(
            'seaMasterBillContentVersion',
            fields.seaMasterBillContentVersion,
          );
          formRef.current?.setFieldValue(
            'seaMasterBillContent',
            fields.seaMasterBillContent,
          );
        } else if (document === 'house') {
          formRef.current?.setFieldValue(
            'seaDocumentLinkVersion',
            fields.seaDocumentLinkVersion,
          );
          formRef.current?.setFieldValue('seaHouseBill', fields.seaHouseBill);
        } else {
          formRef.current?.setFieldsValue(fields);
        }
        if (bundle.order) changeNotice.acceptSnapshot(bundle.order);
      },
    }),
    [
      currentDocuments,
      orderFormIdentity,
      definition,
      seaSave.frozen,
      refreshing,
      changeNotice.acceptSnapshot,
      cargoCategoryOptions,
      seededLocationOptions,
      locationSeedOptions,
      searchLocations,
      currencyOptions,
      containerSpecOptions,
      personnelOptions,
      creatorUserId,
      order?.creatorName,
      canSearchPersonnel,
      access.canReadPartners,
      effectiveReadonly,
      order?.organizationId,
      order?.terminationStatus,
      order?.id,
      customerSeeds,
      bookingAgentSeeds,
      foreignAgentSeeds,
      shippingAgentSeeds,
      shippingLineSeeds,
      loadData,
    ],
  );

  const formSections = useMemo(
    () =>
      (definition?.form.buildSections(templateProps) ?? []).filter(
        (section) => section.key !== 'internalPersonnel' || canReadPersonnel,
      ),
    [definition, templateProps, canReadPersonnel],
  );

  // 5. 保存修改提交处理：成功/失败只由订单更新接口决定，模板统一清草稿与脏状态。
  const handleSaveEdit = async (values: OrderDetailFormValues) => {
    if (!definition || !orderId || refreshing || !ensureBusinessWriteAllowed())
      return false;
    if (definition.transportMode === 'sea') {
      if (!currentDocuments) return false;
      try {
        const draftValues = formRef.current?.getFieldsValue(true) as
          | OrderDetailFormValues
          | undefined;
        if (!draftValues?.version)
          throw new Error('订单草稿信息不完整，输入已保留，请刷新后重试。');
        const payload = definition.form.buildUpdatePayload(
          orderId,
          draftValues.version,
          // onFinish 仅包含已注册字段；主单版本等元数据必须来自同一份完整编辑快照。
          { ...draftValues, ...values },
        );
        if (
          payload.seaMasterBill &&
          !payload.seaMasterBill.expectedCandidateVersion
        )
          throw new Error('订单草稿信息不完整，输入已保留，请刷新后重试。');
        const saved = await seaSave.submit({
          ...payload,
          seaDocument: buildSeaDocumentUpdate(draftValues, currentDocuments),
        });
        if (saved) message.success('保存订单成功');
        return saved;
      } catch (error) {
        message.error(
          error instanceof Error ? error.message : '保存订单失败，输入已保留',
        );
        return false;
      }
    }
    const submittedIdentity = orderFormIdentity;
    const submittedToken = explicitRefreshTokenRef.current;
    const submittedForm = formRef.current;
    const isCurrentSave = () =>
      submittedIdentity === saveIdentityRef.current &&
      submittedToken === explicitRefreshTokenRef.current &&
      submittedForm === formRef.current;
    const draftValues = submittedForm?.getFieldsValue(true) as
      | OrderDetailFormValues
      | undefined;
    const submittedValues = { ...draftValues, ...values };
    const submittedAir = submittedValues.airExport
      ? { ...submittedValues.airExport }
      : undefined;
    const submittedReason = submittedValues.airHouseChangeReason;
    const clearSubmittedDraft = prepareFormDraftClear(detailDraftKey);
    setSaving(true);
    try {
      const expectedVersion =
        definition.transportMode === 'air'
          ? draftValues?.version
          : order?.version;
      if (!expectedVersion)
        throw new Error('订单草稿信息不完整，输入已保留，请刷新后重试。');
      const payload = definition.form.buildUpdatePayload(
        orderId,
        expectedVersion,
        submittedValues,
      );
      const response = await orderServiceUpdateOrder(
        { id: orderId },
        { ...payload, idempotencyKey: updateIdempotencyKeyRef.current },
      );
      if (!response) return false;
      if (!isCurrentSave()) {
        if (response.success !== false && response.data?.id === orderId)
          clearSubmittedDraft();
        return false;
      }
      if (!response.data?.id || response.success === false)
        throw new Error('保存订单失败，请重试');
      updateIdempotencyKeyRef.current = generateUUID();
      let acceptedBaseline = true;
      if (definition.transportMode === 'air') {
        const saved = response.data;
        const savedAir = saved.airExport;
        acceptedBaseline = acceptsAirSaveBaseline(
          orderId,
          order?.organizationId,
          definition.businessType,
          submittedAir,
          payload,
          saved,
        );
        if (acceptedBaseline && savedAir) {
          submittedForm?.setFieldValue('version', saved.version);
          changeNotice.acceptSnapshot(saved);
          // 只推进本次确认的私有单证与关系；输入字段继续保留用户在途编辑。
          submittedForm?.setFieldValue(['airExport', 'house'], savedAir.house);
          submittedForm?.setFieldValue(
            ['airExport', 'linkVersion'],
            savedAir.linkVersion,
          );
          if (
            submittedForm?.getFieldValue('airHouseChangeReason') ===
            submittedReason
          )
            submittedForm?.setFieldValue('airHouseChangeReason', undefined);
        }
      }
      if (acceptedBaseline) message.success('保存订单成功');
      else message.warning('订单已保存，但已发生后续变动，请刷新后继续修改。');
      // 后台刷新不覆盖编辑字段，也不把已落库保存改判为写入失败。
      Promise.all([
        loadData(),
        refreshLockState(),
        ...(definition.transportMode === 'air'
          ? [queryClient.invalidateQueries({ queryKey: ['air-weight'] })]
          : []),
      ]).catch(() => {
        if (isCurrentSave())
          message.warning('订单已保存，但最新数据刷新失败，请手动刷新');
      });
      // 未采纳的后续快照继续保留当前输入及未保存保护，等待显式刷新。
      return acceptedBaseline;
    } catch (error: unknown) {
      if (isCurrentSave())
        message.error(error instanceof Error ? error.message : '保存订单失败');
      return false;
    } finally {
      if (isCurrentSave()) setSaving(false);
    }
  };

  if (!definition) {
    return (
      <div style={{ padding: 48, background: '#f5f7fa' }}>
        <Result
          status="404"
          title="业务类型不存在"
          subTitle={`未知的业务类型路径 "${kind || ''}"，请选择有效业务入口。`}
          extra={
            <Button
              type="primary"
              onClick={() => history.push('/orders/sea-export')}
            >
              返回海运出口订单
            </Button>
          }
        />
      </div>
    );
  }

  if (!canAccessPage) {
    return (
      <PageContainer title={false}>
        <Result status="403" title="无权访问此业务类型" />
      </PageContainer>
    );
  }

  // 已加载的订单刷新时保留表单实例，避免状态流转后的重查卸载未保存草稿。
  if (loading && !order) {
    // 加载态保持页面结构骨架（与 OrderFormTemplate 内置骨架一致），避免刷新时
    // 整页坍缩成孤立 spinner；页头未取到订单号时兜底「订单详情」，不暴露原始 UUID。
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="detail"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderNo={undefined}
        />
        <div style={{ padding: 'var(--roncin-content-padding-inline)' }}>
          <SectionCard title="业务与客户">
            <Skeleton active paragraph={{ rows: 3 }} />
          </SectionCard>
          <SectionCard
            title={
              definition.tradeDirection ===
              TradeDirection.TRADE_DIRECTION_IMPORT
                ? '承运与运输'
                : '订舱与运输'
            }
          >
            <Skeleton active paragraph={{ rows: 4 }} />
          </SectionCard>
        </div>
      </div>
    );
  }

  if (error && !loading && !order) {
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="detail"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderId={orderId}
          orderNo={orderId}
        />
        <div style={{ padding: 48 }}>
          <Card
            variant="borderless"
            style={{
              borderRadius: 8,
              border: '1px solid #f0f0f0',
              backgroundColor: '#ffffff',
            }}
          >
            <Result
              status="warning"
              title="加载订单详情失败"
              subTitle={
                error.message || '无法获取订单详情数据，请检查网络或重试。'
              }
              extra={
                <Button
                  type="primary"
                  onClick={() => {
                    // 查询错误由详情状态呈现，避免事件回调留下未处理的 rejection。
                    void loadData().catch(() => undefined);
                  }}
                >
                  重新加载
                </Button>
              }
            />
          </Card>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="detail"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderId={orderId}
          orderNo={orderId}
        />
        <div style={{ padding: 48 }}>
          <Card
            variant="borderless"
            style={{ borderRadius: 8, textAlign: 'center', padding: 32 }}
          >
            <Empty description="未找到对应的订单档案" />
          </Card>
        </div>
      </div>
    );
  }

  const hasAction = (action: number) =>
    access.canOperateOrganization(order.organizationId) &&
    order.allowedActions?.includes(action) === true;

  const ensureStatusActionAllowed = (
    action: number,
    options: {
      requiresBusinessWrite?: boolean;
      targetFlowStatus?: number;
    } = {},
  ) => {
    const currentOrder = orderRef.current;
    if (!currentOrder) {
      message.warning('订单数据已失效，请刷新后重试');
      return false;
    }
    if (!access.canOperateOrganization(currentOrder.organizationId)) {
      message.warning('请切换至订单所属分公司工作台办理');
      return false;
    }
    if (
      action === OrderAllowedAction.ORDER_ALLOWED_ACTION_CLOSE &&
      currentOrder.feeReview?.hasPendingChange === true
    ) {
      message.warning('存在待审费用变更，请先处理后再完结');
      return false;
    }
    if (
      action === OrderAllowedAction.ORDER_ALLOWED_ACTION_REOPEN &&
      reopenBlockedReasonRef.current
    ) {
      message.warning(reopenBlockedReasonRef.current);
      return false;
    }
    if (currentOrder.allowedActions?.includes(action) !== true) {
      message.warning('订单状态已变化，请刷新后重试');
      return false;
    }
    if (
      options.targetFlowStatus !== undefined &&
      currentOrder.allowedTargetFlowStatuses?.includes(
        options.targetFlowStatus,
      ) !== true
    ) {
      message.warning('该目标状态当前不可流转，请刷新后重试');
      return false;
    }
    if (options.requiresBusinessWrite) {
      return ensureBusinessWriteAllowed();
    }
    return true;
  };

  const refreshStatusState = async (updatedOrder?: API.Order) => {
    const token = explicitRefreshTokenRef.current;
    const results = await Promise.allSettled([loadData(), refreshLockState()]);
    if (token !== explicitRefreshTokenRef.current) return;
    if (
      results[0].status === 'fulfilled' &&
      updatedOrder &&
      order &&
      results[0].value?.order
    ) {
      changeNotice.acceptTransition(
        order,
        updatedOrder,
        results[0].value.order,
      );
    }
    if (results.some((result) => result.status === 'rejected')) {
      message.warning('状态已更新，但最新数据刷新失败，请手动刷新');
    }
  };

  const openStatusConfirmation = (
    open: (
      afterClose: () => void,
      onCompleted: (updatedOrder: API.Order) => Promise<void>,
    ) => boolean,
  ) => {
    if (statusTransitionConfirmOpenRef.current) return;
    statusTransitionConfirmOpenRef.current = true;
    const token = explicitRefreshTokenRef.current;
    const opened = open(
      () => {
        statusTransitionConfirmOpenRef.current = false;
      },
      async (updatedOrder) => {
        if (token !== explicitRefreshTokenRef.current) return;
        await refreshStatusState(updatedOrder);
      },
    );
    if (!opened) statusTransitionConfirmOpenRef.current = false;
  };

  const confirmFlow = (targetStatus: number) => {
    if (
      !ensureStatusActionAllowed(
        OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW,
        { requiresBusinessWrite: true, targetFlowStatus: targetStatus },
      )
    ) {
      return;
    }
    openStatusConfirmation((afterClose, onCompleted) =>
      confirmOrderFlow({ modal, message }, order, targetStatus, onCompleted, {
        afterClose,
        signal: getModalOwnerSignal(),
        canSubmit: () =>
          ensureStatusActionAllowed(
            OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW,
            { requiresBusinessWrite: true, targetFlowStatus: targetStatus },
          ),
      }),
    );
  };

  const confirmTermination = (targetStatus: number) => {
    const action =
      targetStatus ===
      OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATING
        ? OrderAllowedAction.ORDER_ALLOWED_ACTION_START_TERMINATION
        : targetStatus ===
            OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATED
          ? OrderAllowedAction.ORDER_ALLOWED_ACTION_COMPLETE_TERMINATION
          : OrderAllowedAction.ORDER_ALLOWED_ACTION_CANCEL_TERMINATION;
    const requiresBusinessWrite =
      action === OrderAllowedAction.ORDER_ALLOWED_ACTION_START_TERMINATION;
    if (!ensureStatusActionAllowed(action, { requiresBusinessWrite })) return;
    openStatusConfirmation((afterClose, onCompleted) =>
      confirmOrderTermination(
        { modal, message },
        order,
        targetStatus,
        onCompleted,
        {
          afterClose,
          signal: getModalOwnerSignal(),
          canSubmit: () =>
            ensureStatusActionAllowed(action, { requiresBusinessWrite }),
        },
      ),
    );
  };

  const confirmClosure = (targetStatus: number) => {
    const action =
      targetStatus === OrderClosureStatus.ORDER_CLOSURE_STATUS_CLOSED
        ? OrderAllowedAction.ORDER_ALLOWED_ACTION_CLOSE
        : OrderAllowedAction.ORDER_ALLOWED_ACTION_REOPEN;
    if (!ensureStatusActionAllowed(action)) return;
    openStatusConfirmation((afterClose, onCompleted) =>
      confirmOrderClosure(
        { modal, message },
        order,
        targetStatus,
        onCompleted,
        {
          afterClose,
          signal: getModalOwnerSignal(),
          canSubmit: () => ensureStatusActionAllowed(action),
        },
      ),
    );
  };

  const canOperateOrderWorkspace = access.canOperateOrganization(
    order.organizationId,
  );
  const hasServerAction = (action: number) =>
    order.allowedActions?.includes(action) === true;
  const canUseAction = (action: number) =>
    canOperateOrderWorkspace && hasServerAction(action);
  const flowDisabledReason = !canOperateOrderWorkspace
    ? '请切换至订单所属分公司工作台办理'
    : !hasServerAction(OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW)
      ? '当前账号无状态流转权限'
      : lockWritePolicy.reason;
  const statusActions: OrderStatusSectionActions = {
    transitionFlow: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_TRANSITION_FLOW,
    )
      ? confirmFlow
      : undefined,
    flowDisabled: businessWritesDisabled,
    flowDisabledReason,
    startTermination: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_START_TERMINATION,
    )
      ? {
          onClick: () =>
            confirmTermination(
              OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATING,
            ),
          disabled: businessWritesDisabled,
          disabledReason: lockWritePolicy.reason,
        }
      : undefined,
    completeTermination: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_COMPLETE_TERMINATION,
    )
      ? {
          onClick: () =>
            confirmTermination(
              OrderTerminationStatus.ORDER_TERMINATION_STATUS_TERMINATED,
            ),
        }
      : undefined,
    cancelTermination: canUseAction(
      OrderAllowedAction.ORDER_ALLOWED_ACTION_CANCEL_TERMINATION,
    )
      ? {
          onClick: () =>
            confirmTermination(
              OrderTerminationStatus.ORDER_TERMINATION_STATUS_ACTIVE,
            ),
        }
      : undefined,
    close: canUseAction(OrderAllowedAction.ORDER_ALLOWED_ACTION_CLOSE)
      ? {
          onClick: () =>
            confirmClosure(OrderClosureStatus.ORDER_CLOSURE_STATUS_CLOSED),
          disabled: order.feeReview?.hasPendingChange === true,
          disabledReason:
            order.feeReview?.hasPendingChange === true
              ? '存在待审费用变更，请先处理后再完结'
              : undefined,
        }
      : undefined,
    closureDisabledReason: canOperateOrderWorkspace
      ? order.feeReview?.hasPendingChange === true
        ? '存在待审费用变更，请先处理后再完结'
        : '当前订单暂不可完结'
      : '请切换至订单所属分公司工作台办理',
    reopenDisabledReason: reopenBlockedReason,
    reopen: canUseAction(OrderAllowedAction.ORDER_ALLOWED_ACTION_REOPEN)
      ? {
          onClick: () =>
            confirmClosure(OrderClosureStatus.ORDER_CLOSURE_STATUS_OPEN),
          disabled: Boolean(reopenBlockedReason),
          disabledReason: reopenBlockedReason,
        }
      : undefined,
  };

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
    refreshOrderAndLock: async (options) => {
      if (!options?.resetForm) {
        await Promise.all([loadData(), refreshLockState()]);
        return;
      }
      const pathname = `/orders/${definition.kind}/${orderId}`;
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
    },
    ensureBusinessWriteAllowed,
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

        const moreMenuItems: MenuProps['items'] = [
          ...(features.moreMenuItems ?? []),
          {
            key: 'copy-orderno',
            icon: <CopyOutlined />,
            label: '复制订单号',
            onClick: () => {
              if (order.orderNo) {
                navigator.clipboard.writeText(order.orderNo);
                message.success('已复制订单号');
              }
            },
          },
          {
            key: 'reload-data',
            icon: <ReloadOutlined />,
            label: '刷新',
            onClick: () => {
              requestOrderRefresh(features.refreshTypeState);
            },
          },
        ];

        return (
          <>
            {changeNotice.changed ? (
              <Alert
                style={{ marginBottom: 12 }}
                type="warning"
                showIcon
                title="这个订单已经发生变动，请重新刷新。"
                action={
                  <Button
                    disabled={seaSave.frozen || refreshing}
                    loading={refreshing}
                    onClick={() =>
                      requestOrderRefresh(features.refreshTypeState)
                    }
                  >
                    刷新
                  </Button>
                }
              />
            ) : null}
            {definition.transportMode === 'sea' &&
            (seaSave.status === 'unknown' || seaSave.status === 'refresh') ? (
              <Alert
                style={{ marginBottom: 12 }}
                type="warning"
                showIcon
                title={
                  seaSave.status === 'refresh'
                    ? '订单已保存，最新数据读取失败'
                    : '保存结果尚未确认，输入已保留'
                }
                action={
                  <Button
                    onClick={async () => {
                      try {
                        if (await seaSave.submit())
                          message.success('订单数据已同步');
                      } catch (error) {
                        message.error(
                          error instanceof Error ? error.message : '重试失败',
                        );
                      }
                    }}
                  >
                    {seaSave.status === 'refresh' ? '重试读取' : '重试保存'}
                  </Button>
                }
              />
            ) : null}
            <OrderDetailFormTemplate
              key={`${orderFormIdentity}:${draftScope}`}
              tabKey={
                definition && orderId
                  ? resolveTabKey(`/orders/${definition.kind}/${orderId}`)
                  : undefined
              }
              draftScope={draftScope}
              draftPathname={detailDraftPath}
              draftMetadata={currentDocuments}
              loading={false}
              readonly={effectiveReadonly}
              editingDisabled={
                refreshing ||
                (definition.transportMode === 'sea' && seaSave.frozen)
              }
              formRef={formRef}
              actionsRef={templateActionsRef}
              initialValues={initialValues}
              onFinish={handleSaveEdit}
              onDirtyChange={setDirty}
              submitter={false}
              header={
                <OrderDetailHeader
                  kind={definition.kind}
                  navigationTitle={definition.navigationTitle}
                  orderId={orderId || ''}
                  order={order}
                  saving={saving || seaSave.status === 'saving' || refreshing}
                  dirty={dirty}
                  canManageFee={access.canOrder(
                    definition.businessType,
                    'fee.read',
                  )}
                  canReadAttachments={access.canOrder(
                    definition.businessType,
                    'attachment.read',
                  )}
                  canCreatePod={access.canOrder(
                    definition.businessType,
                    'release_pod.create',
                  )}
                  canReadAbnormal={access.canOrder(
                    definition.businessType,
                    'abnormal_case.read',
                  )}
                  businessMenuItems={features.actionMenuItems}
                  documentMenuItems={features.documentMenuItems}
                  moreMenuItems={moreMenuItems}
                  hasAction={hasAction}
                  onSave={() => formRef.current?.submit()}
                  onReset={resetEditableForm}
                  onOpenReleasePod={() => {
                    if (ensureBusinessWriteAllowed()) {
                      releasePodPanelRef.current?.open(order);
                    }
                  }}
                  onOpenAbnormalCase={() => {
                    abnormalCasePanelRef.current?.open(order);
                  }}
                  onOpenAttachments={() => {
                    attachmentModalRef.current?.open(order);
                  }}
                  lockState={lockState}
                  lockStateLoading={lockStateLoading || synchronizingLockChange}
                  lockStateError={lockStateError}
                  businessWritesDisabled={
                    businessWritesDisabled ||
                    refreshing ||
                    (definition.transportMode === 'sea' && seaSave.frozen)
                  }
                  businessWriteBlockedReason={
                    definition.transportMode === 'sea' && seaSave.frozen
                      ? '请先等待保存完成或重试同步结果'
                      : lockWritePolicy.reason
                  }
                  onRetryLockState={refreshLockState}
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
                            onSaved={async ({
                              orderId: savedOrderId,
                              previousVersion,
                              saved,
                            }) => {
                              const identity = orderFormIdentity;
                              const token = explicitRefreshTokenRef.current;
                              if (
                                savedOrderId !== orderId ||
                                saveIdentityRef.current !== identity
                              )
                                return;
                              const bundle = await loadData();
                              if (
                                saveIdentityRef.current !== identity ||
                                token !== explicitRefreshTokenRef.current
                              )
                                return;
                              const values = formRef.current?.getFieldsValue(
                                true,
                              ) as OrderDetailFormValues | undefined;
                              if (
                                acceptsImportServiceSaveBaseline(
                                  values,
                                  previousVersion,
                                  saved,
                                  bundle?.order,
                                  bundle?.seaDocuments,
                                  order.organizationId,
                                  definition.businessType,
                                ) &&
                                bundle?.order
                              ) {
                                formRef.current?.setFieldValue(
                                  'version',
                                  saved.orderVersion,
                                );
                                changeNotice.acceptSnapshot(bundle.order);
                              } else {
                                message.warning(
                                  '这个订单已经发生变动，请重新刷新。未保存的订单输入已保留。',
                                );
                              }
                              void refreshLockState();
                            }}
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

            {/* 挂载通用功能弹窗 */}
            {access.canOrder(definition.businessType, 'attachment.read') && (
              <AttachmentModal
                key={`${orderFormIdentity}:${draftScope}:attachments`}
                ref={attachmentModalRef}
                canRegister={
                  canOperateOrderWorkspace &&
                  !businessWritesDisabled &&
                  access.canOrder(
                    definition.businessType,
                    'attachment.register',
                  )
                }
              />
            )}
            <ReleasePodPanel
              ref={releasePodPanelRef}
              canManage={
                !businessWritesDisabled &&
                access.canOrder(definition.businessType, 'release_pod.create')
              }
            />
            <AbnormalCasePanel
              ref={abnormalCasePanelRef}
              key={`${orderFormIdentity}:abnormal`}
              canRead={access.canOrder(
                definition.businessType,
                'abnormal_case.read',
              )}
              canCreate={access.canOrder(
                definition.businessType,
                'abnormal_case.create',
              )}
              canResolve={access.canOrder(
                definition.businessType,
                'abnormal_case.resolve',
              )}
              canDelete={access.canOrder(
                definition.businessType,
                'abnormal_case.delete',
              )}
              businessWriteBlockedReason={
                businessWritesDisabled ? lockWritePolicy.reason : undefined
              }
            />
          </>
        );
      }}
    </DetailFeatures>
  );
}
