import { ReloadOutlined } from '@ant-design/icons';
import type { ActionType } from '@ant-design/pro-components';
import { PageContainer } from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Result, Spin } from 'antd';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useParams } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { FinanceSummaryBoard, SectionCard } from '@/components/ui';
import { aggregateLedgerAmounts } from '@/components/ui/finance-ledger-template/summary';
import { PartnerRoleType } from '@/enums.generated';
import { BillCreationWorkbench } from '@/features/finance/bill-creation';
import { orderFeeSummaryConfig } from '@/features/finance/ledger-summary';
import { FeeCorrectionSection } from '@/features/orders/fee-correction';
import { useOrderFeeReview } from '@/features/orders/fee-review';
import { history } from '@/router/history';
import { feeCatalogServiceListTaxableServices } from '@/services/roncin/feeCatalogService';
import { settlementServiceGetFeeLedgerOrderDetail } from '@/services/roncin/settlementService';
import { unwrapList } from '@/utils/api';
import { OrderLockStatusTag } from './components/detail/OrderLockControl';
import FeeCorrectionCreate from './components/fees/FeeCorrectionCreate';
import type { FeeBillTrackingView } from './components/fees/feeBillTracking';
import { RECEIVABLE } from './components/fees/feeConstants';
import type { FeeSideSummary } from './components/fees/feeSummary';
import OrderFeeHeader from './components/fees/OrderFeeHeader';
import OrderFeeTableTabs, {
  type OrderFeeDraftActions,
} from './components/fees/OrderFeeTableTabs';
import QuickAddFeeModal from './components/fees/QuickAddFeeModal';
import QuickAddPartnerModal from './components/fees/QuickAddPartnerModal';
import OrderPageHeader from './components/OrderPageHeader';
import { getOrderKindDefinition } from './order-kinds/registry';
import { useFeeChangeNotice } from './use-fee-change-notice';
import { useOrderFeeOptions } from './use-order-fee-options';
import {
  getOrderBusinessWritePolicy,
  useOrderLockState,
} from './use-order-lock-state';

export default function OrderFeesPage() {
  const params = useParams<{ kind: string; id: string }>();
  const access = useAccess();
  const { message, modal } = App.useApp();
  const { initialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  // 列偏好按「用户 + 当前组织」在同一浏览器内隔离；组织切换后读取对应偏好。
  const feeColumnSettingScope = useMemo(
    () => ({
      userId: currentUser?.id,
      organizationId: currentUser?.currentOrganization?.id,
    }),
    [currentUser?.id, currentUser?.currentOrganization?.id],
  );

  const kind = params.kind;
  const orderId = params.id;
  const definition = getOrderKindDefinition(kind);

  const businessType = definition?.businessType ?? '';
  const canReadOrderFees = access.canOrder(businessType, 'fee.read');
  const canOpenWorkbench = access.canReadOrderFeeWorkbench(businessType);
  const canAccessPage = access.canAccessOrderFees(businessType);
  const targetOrderId =
    canAccessPage && currentUser?.currentOrganization?.id ? orderId : undefined;
  const workbenchOrderId = canOpenWorkbench ? targetOrderId : undefined;
  const feeReview = useOrderFeeReview(targetOrderId);
  // 财务读取权限走费用审核快照；常规列表和候选接口要求品类费用读取权限。
  const loadReviewFees = useCallback(async () => {
    const result = await feeReview.refetch({ cancelRefetch: false });
    if (
      result.error ||
      result.data?.orderId !== workbenchOrderId ||
      !result.data
    )
      throw new Error('订单费用加载失败，请刷新重试');
    return result.data.fees ?? [];
  }, [feeReview.refetch, workbenchOrderId]);
  const [hasCorrections, setHasCorrections] = useState(false);
  // 费用表未保存草稿与整体重建令牌：确认丢弃草稿后递增，两表重建并重新加载。
  const [hasFeeDraft, setHasFeeDraft] = useState(false);
  const [feeReloadToken, setFeeReloadToken] = useState(0);
  const feeDraftActionsRef = useRef<OrderFeeDraftActions | undefined>(
    undefined,
  );
  const [correctionCollapsed, setCorrectionCollapsed] = useState<boolean>();

  const receivableActionRef = useRef<ActionType | undefined>(undefined);
  const payableActionRef = useRef<ActionType | undefined>(undefined);
  const activeFeeOrderIdRef = useRef(targetOrderId);
  activeFeeOrderIdRef.current = targetOrderId;

  const {
    loading,
    order,
    currencies,
    settlementParties,
    setSettlementParties,
    feeSettings,
    setFeeSettings,
    billingUnits,
    customerName,
    loadData,
  } = useOrderFeeOptions(
    workbenchOrderId,
    definition?.businessType,
    currentUser?.currentOrganization?.id,
    canReadOrderFees,
  );
  const {
    state: lockState,
    loading: lockStateLoading,
    refreshing: lockStateRefreshing,
    error: lockStateError,
    refresh: refreshLockState,
  } = useOrderLockState(workbenchOrderId);
  // 保存、建账等动作后的审核状态后台重读不应收起行内输入、切换锁定标签或暂停变动检查；
  // 这些展示按最近确认的审核状态保持稳定，提交入口仍由 feeWritesDisabled 失败关闭。
  const lockStateSettling = lockStateLoading && !lockStateRefreshing;

  const [billWorkbenchContext, setBillWorkbenchContext] = useState<{
    orderId: string;
    feeIds: string[];
    organizationId?: string;
  }>();
  const currentBillWorkbenchContext =
    billWorkbenchContext?.orderId === targetOrderId
      ? billWorkbenchContext
      : undefined;
  const [selectedReceivableFeeIds, setSelectedReceivableFeeIds] = useState<
    React.Key[]
  >([]);
  const [selectedPayableFeeIds, setSelectedPayableFeeIds] = useState<
    React.Key[]
  >([]);
  const [allReceivableItems, setAllReceivableItems] = useState<API.OrderFee[]>(
    [],
  );
  const [allPayableItems, setAllPayableItems] = useState<API.OrderFee[]>([]);

  // 汇总统计数据
  const [receivableSummary, setReceivableSummary] = useState<
    FeeSideSummary | undefined
  >();
  const [payableSummary, setPayableSummary] = useState<
    FeeSideSummary | undefined
  >();

  // 快捷新增费目状态：候选项按订单身份隔离的弹窗期查询。旧实现为点击
  // 拉取 + 请求序号竞态令牌，迁移后由 queryKey 隔离迟到响应。
  const [quickAddFeeModalOpen, setQuickAddFeeModalOpen] = useState(false);
  const taxableServicesQuery = useQuery({
    queryKey: ['orders', 'taxable-services', { orderId: targetOrderId }],
    enabled: Boolean(quickAddFeeModalOpen && targetOrderId),
    // 旧实现空 catch 静默（skipErrorHandler + ignore）：失败仅展示空候选项。
    meta: { silent: true },
    queryFn: async (): Promise<API.TaxableService[]> =>
      unwrapList(
        await feeCatalogServiceListTaxableServices({ skipErrorHandler: true }),
      ),
  });
  const taxableServices = taxableServicesQuery.data ?? [];

  // 关联账单投影：具备财务费用读取权限且可操作该订单所属组织时，按订单维度
  // 查询一次（应收/应付两表共用）；无权限完全不发起请求，也不影响订单费用
  // 自身功能。queryKey 含订单与组织，切换上下文不串数据。
  const queryClient = useQueryClient();
  const canTrackFeeBills = Boolean(
    access.canReadFinanceFees &&
      access.canOperateOrganization(order?.organizationId),
  );
  const feeBillTrackingQuery = useQuery({
    queryKey: [
      'orders',
      'fee-bill-tracking',
      { orderId: targetOrderId, organizationId: order?.organizationId },
    ],
    enabled: canTrackFeeBills && Boolean(targetOrderId),
    // 关联列内自带加载/失败/重试状态，不经全局错误通知重复提示。
    meta: { silent: true },
    queryFn: async (): Promise<API.FeeLedgerOrderDetail | undefined> => {
      const orderIdForTracking = targetOrderId;
      if (!orderIdForTracking) {
        throw new Error('订单不存在，无法查询关联账单');
      }
      const response = await settlementServiceGetFeeLedgerOrderDetail(
        { orderId: orderIdForTracking },
        { skipErrorHandler: true },
      );
      return response.data;
    },
  });
  const refreshFeeBillTracking = useCallback(() => {
    // 费用写入同时推进审核内容版本，审核区不能继续使用保存前的锁定快照。
    void refreshLockState();
    void queryClient.invalidateQueries({
      queryKey: ['orders', 'fee-bill-tracking'],
    });
    void queryClient.invalidateQueries({ queryKey: ['order-fee-review'] });
  }, [queryClient, refreshLockState]);
  const feeBillTracking = useMemo<FeeBillTrackingView | undefined>(() => {
    if (!canTrackFeeBills) return undefined;
    const byFeeId: FeeBillTrackingView['byFeeId'] = {};
    for (const item of feeBillTrackingQuery.data?.fees ?? []) {
      if (item.id) {
        byFeeId[item.id] = {
          billNo: item.billNo,
          financialProgress: item.financialProgress,
        };
      }
    }
    return {
      state: feeBillTrackingQuery.isPending
        ? 'loading'
        : feeBillTrackingQuery.isError
          ? 'error'
          : 'ready',
      byFeeId,
      onRetry: () => {
        void feeBillTrackingQuery.refetch();
      },
    };
  }, [
    canTrackFeeBills,
    feeBillTrackingQuery.data,
    feeBillTrackingQuery.isPending,
    feeBillTrackingQuery.isError,
    feeBillTrackingQuery.refetch,
  ]);

  // 快捷新建结算单位状态：默认往来角色按发起入口所在的应收/应付侧决定。
  const [quickAddPartnerModalOpen, setQuickAddPartnerModalOpen] =
    useState(false);
  const [quickAddPartnerDirection, setQuickAddPartnerDirection] =
    useState<number>(RECEIVABLE);

  // TagsView 会复用同一个页面实例。订单切换时，上一订单的选择、汇总和弹窗
  // 都必须立即失效，不能等新订单数据返回后再覆盖。
  useEffect(() => {
    setBillWorkbenchContext(undefined);
    setSelectedReceivableFeeIds([]);
    setSelectedPayableFeeIds([]);
    setAllReceivableItems([]);
    setAllPayableItems([]);
    setHasCorrections(false);
    setCorrectionCollapsed(undefined);
    setReceivableSummary(undefined);
    setPayableSummary(undefined);
    setQuickAddFeeModalOpen(false);
    setQuickAddPartnerModalOpen(false);
    setQuickAddPartnerDirection(RECEIVABLE);
  }, [targetOrderId]);

  const orderWriteContext = {
    state: lockState,
    order,
    error: lockStateError,
    canOperate: access.canOperateOrganization(order?.organizationId),
  };
  const lockWritePolicy = getOrderBusinessWritePolicy({
    ...orderWriteContext,
    loading: lockStateLoading,
  });
  // 审核同步中或读取失败时保留同身份草稿，由原写策略禁止提交；
  // 明确失权或成功读到真实不可写状态时，才关闭原来的写入口。
  const feeFormsUnavailable =
    !orderWriteContext.canOperate ||
    (!lockStateLoading &&
      !lockStateError &&
      Boolean(lockState) &&
      lockWritePolicy.disabled);
  const feeWritesDisabled = lockWritePolicy.disabled;
  const feeRowsLocked = getOrderBusinessWritePolicy({
    ...orderWriteContext,
    loading: lockStateSettling,
  }).disabled;
  // 已有订单的费用表可编辑时才检查外部变动；新建/只读/加载中不轮询。
  const feeChangeNotice = useFeeChangeNotice({
    orderId: targetOrderId,
    enabled:
      Boolean(order) &&
      !feeRowsLocked &&
      (access.canOrder(businessType, 'fee.create') ||
        access.canOrder(businessType, 'fee.update') ||
        access.canOverrideFeeExchangeRate ||
        access.canEditFeeTaxRate),
  });
  const feeWritePolicyRef = useRef(lockWritePolicy);
  feeWritePolicyRef.current = lockWritePolicy;

  const ensureFeeWriteAllowed = (fee?: API.OrderFee) => {
    if (feeWritePolicyRef.current.disabled) {
      message.warning(
        lockState?.isLocked
          ? '订单已锁定，费用变更请申请补录并补审'
          : feeWritePolicyRef.current.reason || '订单费用当前不可编辑',
      );
      return false;
    }
    if (!fee && !access.canOrder(order?.businessType || '', 'fee.create')) {
      message.warning('无费用录入权限');
      return false;
    }
    if (fee && fee.canEdit !== true) {
      message.warning(
        fee.blockedReasons?.join('；') ||
          '该费用当前不可编辑，请先完成账务回退',
      );
      return false;
    }
    return true;
  };

  useEffect(() => {
    if (feeFormsUnavailable) {
      setQuickAddFeeModalOpen(false);
      setQuickAddPartnerModalOpen(false);
    }
  }, [feeFormsUnavailable]);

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
            path: `/orders/${definition.kind}/${orderId}/fees`,
            title: `${order.orderNo}_费用录入`,
          },
        }),
      );
    }
  }, [order?.orderNo, order?.id, orderId, definition?.kind]);

  const handleOpenQuickAddFee = () => {
    if (!ensureFeeWriteAllowed()) return;
    if (!targetOrderId) return;
    setQuickAddFeeModalOpen(true);
  };

  const handleOpenQuickAddPartner = (direction: number) => {
    if (!ensureFeeWriteAllowed()) return;
    setQuickAddPartnerDirection(direction);
    setQuickAddPartnerModalOpen(true);
  };

  const reloadFeeTables = () => {
    receivableActionRef.current?.reload();
    payableActionRef.current?.reload();
    refreshFeeBillTracking();
    void feeReview.refetch();
    void feeChangeNotice.rebaseline();
  };

  /**
   * 显式刷新：存在未保存的费用修改时先确认；确认后整体重建两张表（丢弃草稿并以
   * 服务端数据为准），再同步外部变动检查参考点。取消则保持输入不变。
   */
  const refreshFeeWorkbench = () => {
    const run = () => {
      feeDraftActionsRef.current?.discard();
      setFeeReloadToken((token) => token + 1);
      void loadData();
      refreshFeeBillTracking();
      void feeChangeNotice.rebaseline();
    };
    if (!hasFeeDraft && !feeDraftActionsRef.current?.hasDraft()) {
      run();
      return;
    }
    modal.confirm({
      title: '刷新将丢弃未保存的费用修改',
      content:
        '应收、应付费用表中尚未保存的输入和新增行会被服务端最新数据覆盖，确认刷新？',
      okText: '确认刷新',
      cancelText: '继续编辑',
      onOk: run,
    });
  };

  if (!definition) {
    return (
      <div style={{ padding: 48, background: '#f5f7fa' }}>
        <Result
          status="404"
          title="业务类型不存在"
          subTitle={`未知的业务类型路径 "${params.kind || ''}"，请选择有效业务入口。`}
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

  if (!canOpenWorkbench && targetOrderId) {
    return (
      <PageContainer title={false}>
        <OrderPageHeader
          page="fees"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderId={orderId}
        />
        <SectionCard title="费用补录补审">
          <FeeCorrectionSection
            key={targetOrderId}
            orderId={targetOrderId}
            onChanged={() => void feeReview.refetch()}
          />
        </SectionCard>
      </PageContainer>
    );
  }

  // 后台刷新保留已加载的费用工作台，避免卸载补录中的预填表单。
  if (loading && !order) {
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="fees"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderId={orderId}
        />
        <div
          style={{
            textAlign: 'center',
            padding: '120px 0',
          }}
        >
          <Spin size="large" description="正在加载费用工作台..." />
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="fees"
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

  return (
    <PageContainer
      title={false}
      breadcrumbRender={false}
      header={{
        title: false,
        breadcrumb: undefined,
        style: { padding: 0 },
      }}
      style={{ backgroundColor: '#f5f7fa' }}
    >
      <OrderPageHeader
        page="fees"
        orderKind={definition.kind}
        navigationTitle={definition.navigationTitle}
        orderId={orderId}
        orderNo={order.orderNo}
        tags={
          <OrderLockStatusTag
            state={lockState}
            loading={lockStateSettling}
            error={lockStateError}
          />
        }
        extra={
          <Button icon={<ReloadOutlined />} onClick={refreshFeeWorkbench}>
            刷新
          </Button>
        }
      />

      {feeChangeNotice.changed ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title="这个订单已经发生变动，请重新刷新。"
          description="你的输入已保留；刷新会用最新数据覆盖未保存的修改，刷新前会再次确认。"
          action={
            <Button size="small" type="primary" onClick={refreshFeeWorkbench}>
              刷新
            </Button>
          }
        />
      ) : null}

      <OrderFeeHeader
        order={order}
        kind={definition.kind}
        orderId={orderId || ''}
        configTitle={definition.title}
        customerName={customerName}
        lockWritePolicy={lockWritePolicy}
        onRetryLockState={refreshLockState}
        receivableSummary={receivableSummary}
        payableSummary={payableSummary}
      />

      {/* 3. 费用表格工作区 */}
      <OrderFeeTableTabs
        key={`fee-table:${orderId}:${feeReloadToken}`}
        draftActionsRef={feeDraftActionsRef}
        orderId={orderId || ''}
        receivableActionRef={receivableActionRef}
        payableActionRef={payableActionRef}
        receivableSummary={receivableSummary}
        payableSummary={payableSummary}
        selectedReceivableFeeIds={selectedReceivableFeeIds}
        setSelectedReceivableFeeIds={setSelectedReceivableFeeIds}
        selectedPayableFeeIds={selectedPayableFeeIds}
        setSelectedPayableFeeIds={setSelectedPayableFeeIds}
        setAllReceivableItems={setAllReceivableItems}
        setAllPayableItems={setAllPayableItems}
        setReceivableSummary={setReceivableSummary}
        setPayableSummary={setPayableSummary}
        canCreateFinanceBills={
          access.canOperateOrganization(order?.organizationId) &&
          Boolean(access.canCreateFinanceBills)
        }
        canCreateFees={access.canOrder(order.businessType || '', 'fee.create')}
        canUpdateFees={access.canOrder(order.businessType || '', 'fee.update')}
        canEditFeeTaxRate={Boolean(access.canEditFeeTaxRate)}
        canOverrideFeeExchangeRate={Boolean(access.canOverrideFeeExchangeRate)}
        canDeleteFees={access.canOrder(order.businessType || '', 'fee.delete')}
        feeWritesDisabled={feeWritesDisabled}
        feeRowsLocked={feeRowsLocked}
        feeRowsLockedReason={
          lockState?.isLocked ? '订单已审核锁定' : lockWritePolicy.reason
        }
        loadFees={canReadOrderFees ? undefined : loadReviewFees}
        columnSettingScope={feeColumnSettingScope}
        feeBillTracking={feeBillTracking}
        reloadToken={feeReloadToken}
        onDraftChange={setHasFeeDraft}
        onSavingChange={feeChangeNotice.setOwnWritePending}
        onFeeSaved={(feeContentVersion) => {
          refreshFeeBillTracking();
          if (feeContentVersion) {
            void feeChangeNotice.acceptOwnSave(feeContentVersion);
          } else {
            void feeChangeNotice.rebaseline();
          }
        }}
        onOpenBillWorkbench={(feeIds) => {
          if (!orderId) return;
          if (
            !order?.organizationId ||
            !access.canOperateOrganization(order.organizationId)
          ) {
            message.warning('所选费用不属于当前公司，不能创建账单');
            return;
          }
          setBillWorkbenchContext({
            orderId,
            feeIds,
            organizationId: order.organizationId,
          });
        }}
        feeSettings={feeSettings}
        settlementParties={settlementParties}
        currencies={currencies}
        billingUnits={billingUnits}
        order={order}
        customerName={customerName}
        onOpenQuickAddFee={handleOpenQuickAddFee}
        onOpenQuickAddPartner={handleOpenQuickAddPartner}
      />

      <SectionCard
        title="费用补录与补审"
        collapsible
        collapsed={correctionCollapsed ?? !hasCorrections}
        onCollapseChange={setCorrectionCollapsed}
      >
        <FeeCorrectionSection
          key={targetOrderId}
          orderId={orderId || ''}
          onChanged={reloadFeeTables}
          onRecordsLoaded={setHasCorrections}
          renderCreate={(refresh) => (
            <FeeCorrectionCreate
              orderId={orderId || ''}
              fees={[...allReceivableItems, ...allPayableItems]}
              canCreate={
                access.canOperateOrganization(order.organizationId) &&
                access.canOrder(order.businessType || '', 'fee.create')
              }
              canUpdate={
                access.canOperateOrganization(order.organizationId) &&
                access.canOrder(order.businessType || '', 'fee.update')
              }
              canDelete={
                access.canOperateOrganization(order.organizationId) &&
                access.canOrder(order.businessType || '', 'fee.delete')
              }
              disabled={
                lockState?.isLocked !== true ||
                lockStateLoading ||
                Boolean(lockStateError) ||
                feeReview.isError ||
                feeReview.isPending ||
                Boolean(feeReview.data?.hasPendingChange)
              }
              feeSettings={feeSettings}
              settlementParties={settlementParties}
              currencies={currencies}
              billingUnits={billingUnits}
              onCreated={refresh}
            />
          )}
        />
      </SectionCard>

      {/* 整单接口提供完整有效费用，采用同一币种安全的金额投影。 */}
      <FinanceSummaryBoard
        selected={
          selectedReceivableFeeIds.length + selectedPayableFeeIds.length > 0
        }
        config={orderFeeSummaryConfig}
        scopeLabel="整单有效费用共"
        summary={aggregateLedgerAmounts(
          [...allReceivableItems, ...allPayableItems]
            .filter(
              (f) =>
                selectedReceivableFeeIds.length +
                  selectedPayableFeeIds.length ===
                  0 ||
                selectedReceivableFeeIds.includes(f.id || '') ||
                selectedPayableFeeIds.includes(f.id || ''),
            )
            .map(orderFeeSummaryConfig.projectRow),
        )}
      />

      <BillCreationWorkbench
        key={targetOrderId}
        open={Boolean(currentBillWorkbenchContext)}
        initialFeeIds={currentBillWorkbenchContext?.feeIds ?? []}
        initialOrganizationId={currentBillWorkbenchContext?.organizationId}
        sourceLabel={`订单 ${order.orderNo || order.id}`}
        onClose={() => setBillWorkbenchContext(undefined)}
        onCreated={() => {
          setSelectedReceivableFeeIds([]);
          setSelectedPayableFeeIds([]);
          receivableActionRef.current?.reload();
          payableActionRef.current?.reload();
          refreshFeeBillTracking();
        }}
      />

      {/* 快捷新增费用科目 Modal */}
      <QuickAddFeeModal
        open={quickAddFeeModalOpen}
        onCancel={() => setQuickAddFeeModalOpen(false)}
        currencies={currencies}
        billingUnits={billingUnits}
        taxableServices={taxableServices}
        onSuccess={(created) => {
          if (!targetOrderId || targetOrderId !== activeFeeOrderIdRef.current) {
            return;
          }
          const newOption: API.OrderFeeSettingOption = {
            id: created.id,
            feeCode: created.feeCode,
            nameZh: created.nameZh,
            nameEn: created.nameEn,
            defaultCurrency: created.defaultCurrency,
            defaultBillingUnitId: created.billingUnitId,
            defaultBillingUnitName: billingUnits.find(
              (b) => b.id === created.billingUnitId,
            )?.name,
            taxRate: created.taxRate,
          };
          setFeeSettings((prev) => [newOption, ...prev]);
          message.success(`已成功新建费用科目【${created.nameZh}】`);
          setQuickAddFeeModalOpen(false);
        }}
      />

      {/* 快捷新建往来单位 Modal */}
      <QuickAddPartnerModal
        open={quickAddPartnerModalOpen}
        defaultRole={
          quickAddPartnerDirection === RECEIVABLE
            ? PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER
            : PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER
        }
        onCancel={() => setQuickAddPartnerModalOpen(false)}
        onSuccess={(newOption) => {
          if (!targetOrderId || targetOrderId !== activeFeeOrderIdRef.current) {
            return;
          }
          setSettlementParties((prev) => [newOption, ...prev]);
          message.success(`已成功新建往来单位【${newOption.name}】`);
          setQuickAddPartnerModalOpen(false);
        }}
      />
    </PageContainer>
  );
}
