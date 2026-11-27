import { PlusOutlined } from '@ant-design/icons';
import type { ActionType } from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Form } from 'antd';
import type { Dayjs } from 'dayjs';
import React, { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import {
  type FinanceLedgerMetricCard,
  FinanceLedgerTemplate,
  type SearchFilterFieldItem,
  SearchFilterTemplate,
} from '@/components/ui';
import {
  FilterSettingsEntry,
  type FilterSettingsField,
  omitHiddenFilterValues,
  useFilterSettings,
} from '@/components/ui/filter-settings';
import { useListQueryState } from '@/components/ui/list-query-state';
import {
  BillCreationWorkbench,
  billDuePayload,
  initialBillDueSettings,
} from '@/features/finance/bill-creation';
import {
  billBusinessStatusMeta,
  billInvoiceProgressMeta,
  billSettlementProgressMeta,
} from '@/features/finance/bill-status';
import { InvoiceRegistrationModal } from '@/features/finance/invoice-registration';
import {
  billLedgerSummaryConfig,
  mapMatchedSummary,
  useLedgerSelectionScope,
} from '@/features/finance/ledger-summary';
import {
  VerificationWorkbench,
  type VerificationWorkbenchInitialContext,
} from '@/features/finance/verification-workbench';
import { fetchCurrencyOptions } from '@/features/master-data/currencies';
import { searchPartnerOptions } from '@/features/partners';
import {
  settlementServiceDeleteBill,
  settlementServiceGetBill,
  settlementServiceListBills,
  settlementServiceUpdateBill,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
  unwrapPage,
} from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount, trimDecimal } from '@/utils/format';
import { makeVersionActions } from '@/utils/versionActions';
import BillDetailModal from './components/BillDetailModal';
import BillEditModal from './components/BillEditModal';
import {
  canRegisterInvoiceForBills,
  canVerifyBills,
  canVerifySingleBill,
} from './components/billActionGuards';
import { getFinanceBillColumns } from './components/billColumns';
import type { BillFormValues } from './components/billConstants';

import { billExportColumns } from './ledgerExport';

/** 搜索筛选表单提交并暂存于页面状态的账单查询参数 */
type BillSearchParams = {
  keyword?: string;
  direction?: string;
  settlementPartyId?: string;
  currency?: string;
  billDateRange?: [Dayjs, Dayjs];
  dueDateRange?: [Dayjs, Dayjs];
  onlyUnsettled?: string;
  onlyOverdue?: string;
  settlementProgress?: number;
  invoiceProgress?: number;
  completed?: string;
  businessStatuses?: number[];
};

/** 首屏保留日常查账条件，其余条件可从筛选设置开启。 */
const billFilterFields: FilterSettingsField[] = [
  { name: 'keyword', label: '综合搜索', defaultVisible: true },
  { name: 'direction', label: '账单属性', defaultVisible: true },
  { name: 'businessStatuses', label: '账单状态', defaultVisible: true },
  { name: 'dueDateRange', label: '到期日期', defaultVisible: true },
  { name: 'settlementPartyId', label: '结算单位', defaultVisible: true },
  { name: 'billDateRange', label: '创建日期', defaultVisible: false },
  { name: 'onlyUnsettled', label: '结清状态', defaultVisible: false },
  { name: 'onlyOverdue', label: '逾期状态', defaultVisible: false },
  { name: 'settlementProgress', label: '结算进度', defaultVisible: false },
  { name: 'invoiceProgress', label: '开票进度', defaultVisible: false },
  { name: 'completed', label: '完成状态', defaultVisible: false },
  { name: 'currency', label: '计价币种', defaultVisible: false },
];

const billDefaultHiddenColumns = [
  'batchNo',
  'statementTitle',
  'exchangeRate',
  'baseCurrencyAmount',
  'verifiedAmount',
  'settlementProgress',
  'invoiceProgress',
  'completed',
  'billDate',
  'createdAt',
];

export default function FinanceBillsPage() {
  const access = useAccess();
  const { initialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  const organizationId = currentUser?.currentOrganization?.id;
  const hasCompanyScope = Boolean(
    currentUser?.id &&
      organizationId &&
      access.canOperateOrganization(organizationId),
  );
  const getModalOwnerSignal = useModalOwnerSignal();
  const filterSettings = useFilterSettings({
    pageKey: 'finance:bills',
    fields: billFilterFields,
  });
  const queryState = useListQueryState<{
    search: BillSearchParams;
  }>({
    tabKey: '/finance/bills',
    listId: 'finance:bills',
    defaultPageSize: 20,
    defaultFilters: { search: {} },
    // 页签恢复时剔除已隐藏筛选项的值，避免隐藏条件继续生效。
    sanitizeRestored: (filters) => ({
      ...filters,
      search: omitHiddenFilterValues(
        filters.search,
        billFilterFields,
        filterSettings.visibleNames,
      ),
    }),
  });
  const { selectionScope, commitFilters } = useLedgerSelectionScope(
    queryState.commit,
    () => queryState.snapshotRef.current.filters,
  );
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [form] = Form.useForm<BillFormValues>();
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<API.FinanceBill>();
  const [submitting, setSubmitting] = useState(false);
  const editSession = useRef(0);
  const queryClient = useQueryClient();
  const [detailId, setDetailId] = useState<string>();
  const [batchInvoiceBills, setBatchInvoiceBills] = useState<
    API.FinanceBill[]
  >([]);
  const [batchInvoiceOpen, setBatchInvoiceOpen] = useState(false);
  const [verifyContext, setVerifyContext] =
    useState<VerificationWorkbenchInitialContext>();
  const [verifyOpen, setVerifyOpen] = useState(false);
  const detailQuery = useQuery({
    queryKey: ['finance', 'bill-detail', { id: detailId }],
    enabled: hasCompanyScope && Boolean(detailId),
    meta: { errorMessage: '加载账单详情失败' },
    queryFn: async ({ signal }) => {
      if (!detailId) throw new Error('缺少账单标识');
      const response = await settlementServiceGetBill(
        { id: detailId },
        { signal, skipErrorHandler: true },
      );
      if (!response?.data?.id || response.success === false)
        throw new Error('加载账单详情失败');
      return response.data;
    },
  });
  const detail = detailQuery.data;
  const detailOpen = Boolean(detailId);
  const detailLoading = detailQuery.isFetching;
  const setDetail = (updated: API.FinanceBill) => {
    queryClient.setQueryData(
      ['finance', 'bill-detail', { id: updated.id }],
      updated,
    );
  };

  // 统计指标
  const [metricStats, setMetricStats] = useState({
    totalCount: 0,
    amountsByBaseCurrency: [] as API.FinanceBaseCurrencyAmount[],
  });

  const formatBaseCurrencyAmounts = (
    field:
      | 'receivableBaseAmount'
      | 'payableBaseAmount'
      | 'unverifiedBaseAmount'
      | 'overdueReceivableBaseAmount',
  ) =>
    metricStats.amountsByBaseCurrency
      .map(
        (item) =>
          `${formatAmount(item[field] ?? '0')} ${item.baseCurrency ?? '-'}`,
      )
      .join(' / ') || '-';

  const filterItems: SearchFilterFieldItem[] = [
    {
      name: 'keyword',
      label: '综合搜索',
      placeholder: '输入账单编号/对账抬头/结算单位',
    },
    {
      name: 'direction',
      label: '账单属性',
      type: 'select',
      placeholder: '全部属性',
      options: [
        { label: '应收 (RECEIVABLE)', value: 'RECEIVABLE' },
        { label: '应付 (PAYABLE)', value: 'PAYABLE' },
      ],
    },
    {
      name: 'businessStatuses',
      label: '账单状态',
      type: 'select',
      placeholder: '全部状态',
      options: Object.entries(billBusinessStatusMeta).map(([value, meta]) => ({
        label: meta.text,
        value: Number(value),
      })),
      fieldProps: { mode: 'multiple', maxTagCount: 'responsive' },
    },
    {
      name: 'billDateRange',
      label: '创建日期',
      type: 'date-range',
      placeholder: ['开始日期', '结束日期'],
    },
    {
      name: 'dueDateRange',
      label: '到期日期',
      type: 'date-range',
      placeholder: ['到期开始', '到期结束'],
    },
    {
      name: 'onlyUnsettled',
      label: '结清状态',
      type: 'select',
      placeholder: '全部',
      options: [{ label: '仅看未结清', value: 'true' }],
    },
    {
      name: 'onlyOverdue',
      label: '逾期状态',
      type: 'select',
      placeholder: '全部',
      options: [{ label: '仅看已逾期', value: 'true' }],
    },
    {
      name: 'settlementProgress',
      label: '结算进度',
      type: 'select',
      placeholder: '全部',
      // 选项派生自共享进度映射，与列表列、导出保持单一真相。
      options: Object.entries(billSettlementProgressMeta).map(
        ([value, meta]) => ({ label: meta.text, value: Number(value) }),
      ),
    },
    {
      name: 'invoiceProgress',
      label: '开票进度',
      type: 'select',
      placeholder: '全部',
      options: Object.entries(billInvoiceProgressMeta).map(([value, meta]) => ({
        label: meta.text,
        value: Number(value),
      })),
    },
    {
      name: 'completed',
      label: '完成状态',
      type: 'select',
      placeholder: '全部',
      options: [
        { label: '已完成', value: 'true' },
        { label: '未完成', value: 'false' },
      ],
    },
    {
      name: 'settlementPartyId',
      label: '结算单位',
      type: 'searchable-select',
      placeholder: '输入名称/全拼搜索结算单位',
      requestKey: [hasCompanyScope],
      request: ({ keyWords, signal }) =>
        hasCompanyScope
          ? searchPartnerOptions(
              keyWords,
              {},
              { signal, skipErrorHandler: true },
            )
          : Promise.resolve([]),
    },
    {
      name: 'currency',
      label: '计价币种',
      type: 'searchable-select',
      placeholder: '全部币种',
      request: ({ signal }) =>
        fetchCurrencyOptions({ signal, skipErrorHandler: true }),
    },
  ];

  const reload = () => actionRef.current?.reload();
  const billActions = makeVersionActions<API.FinanceBill>(
    { modal, message },
    getModalOwnerSignal,
  );
  const openCreate = () => {
    setWorkbenchOpen(true);
  };

  const openEdit = (bill: API.FinanceBill) => {
    editSession.current += 1;
    setSubmitting(false);
    setEditing(bill);
    form.setFieldsValue({
      statementTitle: bill.statementTitle,
      ...initialBillDueSettings(bill),
      note: bill.note,
      settlementAccountId: bill.settlementAccountId,
      estimatedInvoiceCurrency: bill.estimatedInvoiceCurrency || bill.currency,
      // 服务端 decimal 原串带 8 位尾零，预填输入框前收敛为变长小数
      estimatedInvoiceRate: bill.estimatedInvoiceRate
        ? trimDecimal(bill.estimatedInvoiceRate)
        : undefined,
    });
    setEditOpen(true);
  };

  const openDetail = (bill: API.FinanceBill) => {
    if (!bill.id || !hasCompanyScope) return;
    if (detailId === bill.id) {
      void queryClient.invalidateQueries({
        queryKey: ['finance', 'bill-detail'],
      });
    } else {
      setDetailId(bill.id);
    }
  };

  const closeEdit = () => {
    editSession.current += 1;
    setEditOpen(false);
    setSubmitting(false);
  };
  const refreshEditing = async (): Promise<boolean> => {
    const bill = editing;
    const session = editSession.current;
    if (!bill?.id || !hasCompanyScope) return false;
    try {
      const latest = await queryClient.fetchQuery({
        queryKey: ['finance', 'bill-edit-refresh', { id: bill.id, session }],
        staleTime: 0,
        meta: { silent: true },
        queryFn: async ({ signal }) => {
          const response = await settlementServiceGetBill(
            { id: bill.id as string },
            { signal, skipErrorHandler: true },
          );
          if (
            !response?.data?.version ||
            response.data.id !== bill.id ||
            response.success === false
          )
            throw new Error('刷新账单失败，请重试');
          return response.data;
        },
      });
      if (session !== editSession.current) return false;
      openEdit(latest);
      return true;
    } catch (error) {
      if (session === editSession.current)
        message.error(getErrorMessage(error, '刷新账单失败，请重试'));
      return false;
    }
  };
  const submitBill = async (): Promise<false | undefined> => {
    if (!editing?.id || !editing.version) return false;
    const session = editSession.current;
    const values = await form.validateFields();
    if (session !== editSession.current) return false;
    setSubmitting(true);
    try {
      const response = await settlementServiceUpdateBill(
        { id: editing.id },
        {
          id: editing.id,
          expectedVersion: editing.version,
          statementTitle: values.statementTitle.trim(),
          ...billDuePayload(values),
          note: values.note?.trim() || undefined,
          settlementAccountId: values.settlementAccountId,
          estimatedInvoiceCurrency:
            values.estimatedInvoiceCurrency || undefined,
          estimatedInvoiceRate: values.estimatedInvoiceRate || undefined,
        },
      );
      if (session !== editSession.current || !response) return false;
      if (response.data?.id !== editing.id || response.success === false)
        throw new Error('更新账单失败，请重试');
      message.success('账单已成功更新');
      setEditOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['finance'] });
      reload();
    } catch (error) {
      if (session === editSession.current)
        message.error(getErrorMessage(error, '更新账单失败'));
      return false;
    } finally {
      if (session === editSession.current) setSubmitting(false);
    }
    return undefined;
  };

  const deleteBill = async (bill: API.FinanceBill) => {
    if (!bill.id) return;
    const signal = getModalOwnerSignal();
    let fullBill: API.FinanceBill;
    try {
      const response = await settlementServiceGetBill(
        { id: bill.id },
        { signal },
      );
      if (signal.aborted) return;
      if (
        !response?.data?.id ||
        !response.data.version ||
        !response.data.lines?.length
      ) {
        message.error('账单明细未完整加载，请刷新后重试');
        return;
      }
      fullBill = response.data;
    } catch (error) {
      if (!signal.aborted)
        message.error(getErrorMessage(error, '加载账单删除影响范围失败'));
      return;
    }
    const activeLines = (fullBill.lines ?? []).filter(
      (line) => line.active !== false,
    );
    if (!activeLines.length) {
      message.error('账单没有可释放的有效费用，请刷新后重试');
      return;
    }
    const orderCount = new Set(activeLines.map((line) => line.orderId)).size;
    const orderNos = [
      ...new Set(activeLines.map((line) => line.orderNo).filter(Boolean)),
    ];
    billActions.run(fullBill, async ({ id, expectedVersion }) => {
      if (signal.aborted) return false;
      const confirmation = modal.confirm({
        title: `确认删除账单 ${fullBill.billNo || ''}？`,
        content: `删除后账单不可恢复，涉及 ${orderCount} 个订单的 ${activeLines.length} 笔费用${orderNos.length ? `（${orderNos.join('、')}）` : ''}将释放，可重新建单。`,
        okText: '删除',
        okButtonProps: { danger: true },
        onOk: async () => {
          if (signal.aborted) return;
          const response = await settlementServiceDeleteBill({
            id,
            expectedVersion: String(expectedVersion),
          });
          // 失败（含 409）保持确认框打开且不刷新，由统一请求层提示原因。
          if (!isWriteResponse(response)) throw new Error('删除账单未成功');
          message.success(
            `账单已删除，${response?.releasedFeeCount ?? activeLines.length} 笔费用已释放，可重新建单`,
          );
          reload();
        },
      });
      const destroyOnOwnerAbort = () => confirmation.destroy();
      signal.addEventListener('abort', destroyOnOwnerAbort, { once: true });
      // 订阅确认框结果即进入 antd 的 await 模式：onOk 失败只保持确认框打开，不再抛出未处理拒绝。
      const cleanup = () =>
        signal.removeEventListener('abort', destroyOnOwnerAbort);
      void confirmation.then(cleanup, cleanup);
      return true;
    });
  };

  const metricCards: FinanceLedgerMetricCard[] = [
    {
      key: 'total-bills',
      title: '筛选账单总记录数',
      value: metricStats.totalCount,
      suffix: '笔',
    },
    {
      key: 'rec-bills',
      title: '有效应收账单折本币',
      value: formatBaseCurrencyAmounts('receivableBaseAmount'),
      valueColor: '#1677ff',
    },
    {
      key: 'pay-bills',
      title: '有效应付账单折本币',
      value: formatBaseCurrencyAmounts('payableBaseAmount'),
      valueColor: '#fa8c16',
    },
    {
      key: 'unv-bills',
      title: '有效账单待结算余额（本币）',
      value: formatBaseCurrencyAmounts('unverifiedBaseAmount'),
      valueColor: metricStats.amountsByBaseCurrency.some(
        (item) => Number(item.unverifiedBaseAmount ?? 0) > 0,
      )
        ? '#cf1322'
        : '#52c41a',
    },
    {
      key: 'overdue-bills',
      title: '有效账单逾期应收折本币',
      value: formatBaseCurrencyAmounts('overdueReceivableBaseAmount'),
      valueColor: metricStats.amountsByBaseCurrency.some(
        (item) => Number(item.overdueReceivableBaseAmount ?? 0) > 0,
      )
        ? '#cf1322'
        : '#52c41a',
    },
  ];

  const openBatchInvoice = async (rows: API.FinanceBill[]) => {
    const check = canRegisterInvoiceForBills(rows, organizationId);
    if (!check.ok) {
      message.warning(check.reason);
      return;
    }
    try {
      const responses = await Promise.all(
        check.bills.map((bill) =>
          settlementServiceGetBill({ id: bill.id as string }),
        ),
      );
      const fullBills = responses
        .map((response) => response?.data)
        .filter((bill): bill is API.FinanceBill => Boolean(bill?.id));
      if (fullBills.length !== check.bills.length) {
        message.error('账单明细未完整加载，请刷新后重试');
        return;
      }
      const recheck = canRegisterInvoiceForBills(fullBills, organizationId);
      if (!recheck.ok) {
        message.warning(recheck.reason);
        return;
      }
      setBatchInvoiceBills(recheck.bills);
      setBatchInvoiceOpen(true);
    } catch (error) {
      message.error(getErrorMessage(error, '加载账单明细失败'));
    }
  };

  const openVerificationWithBills = (rows: API.FinanceBill[]) => {
    const check = canVerifyBills(rows, organizationId);
    if (!check.ok) {
      message.warning(check.reason);
      return;
    }
    setVerifyContext(check.context);
    setVerifyOpen(true);
  };

  const detailVerifyCheck = canVerifySingleBill(detail, organizationId);

  const batchActions = [
    ...(access.canCreateFinanceInvoices && hasCompanyScope
      ? [
          {
            key: 'register-invoice',
            label: '登记发票',
            onClick: (_keys: React.Key[], rows: API.FinanceBill[]) =>
              void openBatchInvoice(rows),
          },
        ]
      : []),
    ...(access.canCreateFinanceVerifications && hasCompanyScope
      ? [
          {
            key: 'verify-bills',
            label: '去核销',
            onClick: (_keys: React.Key[], rows: API.FinanceBill[]) =>
              openVerificationWithBills(rows),
          },
        ]
      : []),
  ];

  const columns = getFinanceBillColumns({
    access,
    onOpenDetail: openDetail,
    onDeleteBill: deleteBill,
  });

  return (
    <>
      <FinanceLedgerTemplate<
        API.FinanceBill,
        Record<string, unknown>,
        API.FinanceBillSummary
      >
        pagination={queryState.pagination}
        pageTitle="账单管理"
        pageSubTitle="集中管理与跟踪海运出口及各业务线收付账单、开票与结算流转状态"
        headerTitle="账单列表"
        actionRef={actionRef}
        exportColumns={billExportColumns}
        columns={columns}
        columnSettingsKey="finance:bills"
        columnSettingsDefaultHiddenKeys={billDefaultHiddenColumns}
        metricCards={metricCards}
        search={false}
        customSearch={
          <SearchFilterTemplate<BillSearchParams>
            initialValues={queryState.initial.filters.search}
            initialLabels={queryState.initial.labels}
            onCommit={(values, labels) =>
              commitFilters(
                { ...queryState.snapshotRef.current.filters, search: values },
                labels,
              )
            }
            layout="grid"
            formLayout="horizontal"
            labelWidth={80}
            collapsible={true}
            defaultCollapsed={true}
            defaultVisibleCount={5}
            items={filterItems}
            visibleNames={filterSettings.visibleNames}
            extraRight={
              <FilterSettingsEntry
                fields={billFilterFields}
                visibleNames={filterSettings.visibleNames}
                onChange={filterSettings.setVisible}
                onReset={filterSettings.reset}
              />
            }
            onSearch={(values) => {
              commitFilters({
                ...queryState.snapshotRef.current.filters,
                search: values,
              });
              actionRef.current?.reload(true);
            }}
            onReset={() => {
              commitFilters(
                { ...queryState.snapshotRef.current.filters, search: {} },
                {},
              );
              actionRef.current?.reload(true);
            }}
          />
        }
        primaryActionText={
          access.canCreateFinanceBills ? '批量创建账单' : undefined
        }
        primaryActionIcon={<PlusOutlined />}
        onPrimaryAction={openCreate}
        batchActions={batchActions.length > 0 ? batchActions : undefined}
        summaryConfig={billLedgerSummaryConfig}
        selectionScope={selectionScope}
        onAcceptedSnapshot={(snapshot) => {
          setMetricStats({
            totalCount: snapshot.total,
            amountsByBaseCurrency:
              snapshot.summary?.amountsByBaseCurrency ?? [],
          });
        }}
        request={async (params) => {
          if (!hasCompanyScope) {
            return { data: [], success: false, total: 0 };
          }
          const { search: searchParams } =
            queryState.snapshotRef.current.filters;
          const billDateFrom = searchParams.billDateRange?.[0]
            ? searchParams.billDateRange[0].format('YYYY-MM-DD')
            : undefined;
          const billDateTo = searchParams.billDateRange?.[1]
            ? searchParams.billDateRange[1].format('YYYY-MM-DD')
            : undefined;
          const dueDateFrom = searchParams.dueDateRange?.[0]
            ? searchParams.dueDateRange[0].format('YYYY-MM-DD')
            : undefined;
          const dueDateTo = searchParams.dueDateRange?.[1]
            ? searchParams.dueDateRange[1].format('YYYY-MM-DD')
            : undefined;

          const response = await settlementServiceListBills(
            {
              page: params.current,
              pageSize: params.pageSize,
              keyword: searchParams.keyword || undefined,
              direction: searchParams.direction || undefined,
              settlementPartyId: searchParams.settlementPartyId || undefined,
              currency: searchParams.currency || undefined,
              billDateFrom,
              billDateTo,
              dueDateFrom,
              dueDateTo,
              onlyUnsettled:
                searchParams.onlyUnsettled === 'true' ? true : undefined,
              onlyOverdue:
                searchParams.onlyOverdue === 'true' ? true : undefined,
              businessStatuses: searchParams.businessStatuses?.length
                ? searchParams.businessStatuses
                : undefined,
              settlementProgress: searchParams.settlementProgress,
              invoiceProgress: searchParams.invoiceProgress,
              completed:
                searchParams.completed === 'true'
                  ? true
                  : searchParams.completed === 'false'
                    ? false
                    : undefined,
              organizationId,
            },
            { skipErrorHandler: true },
          );
          ensureListResponse(response, '财务列表加载失败，请稍后重试');

          const page = unwrapPage(response);
          return {
            ...toTableRequest(response),
            total: page.total,
            summary: response.summary,
            matchedSummary: mapMatchedSummary(response.matchedSummary),
          };
        }}
      />

      <BillEditModal
        key={editing?.id}
        open={editOpen}
        editing={editing}
        form={form}
        submitting={submitting}
        onCancel={closeEdit}
        onOk={submitBill}
        onRefresh={refreshEditing}
      />

      <BillCreationWorkbench
        open={workbenchOpen}
        onClose={() => setWorkbenchOpen(false)}
        onCreated={() => reload()}
      />

      <BillDetailModal
        open={detailOpen}
        loading={detailLoading}
        detail={detail}
        onClose={() => setDetailId(undefined)}
        canEdit={
          access.canUpdateFinanceBills &&
          access.canOperateOrganization(detail?.organizationId)
        }
        onEdit={openEdit}
        canVerify={
          access.canCreateFinanceVerifications &&
          hasCompanyScope &&
          detailVerifyCheck.ok
        }
        onVerify={(bill) => openVerificationWithBills([bill])}
        onRegistrationUpdated={() => {
          if (detail) void openDetail(detail);
          void actionRef.current?.reload();
        }}
        onSettlementChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ['finance'] });
          if (detail) void openDetail(detail);
          void actionRef.current?.reload();
        }}
        invoiceExemptionActions={
          access.canExemptFinanceInvoices &&
          hasCompanyScope &&
          access.canOperateOrganization(detail?.organizationId)
            ? {
                onUpdated: (updated) => {
                  setDetail(updated);
                  reload();
                },
                onRefresh: () => {
                  if (detail) void openDetail(detail);
                },
              }
            : undefined
        }
        feeMaintenance={
          access.canUpdateFinanceBills && hasCompanyScope
            ? {
                onUpdated: (updated) => {
                  setDetail(updated);
                  reload();
                },
                onRefresh: () => {
                  if (detail) void openDetail(detail);
                },
              }
            : undefined
        }
      />

      <InvoiceRegistrationModal
        open={batchInvoiceOpen}
        onOpenChange={(nextOpen) => {
          setBatchInvoiceOpen(nextOpen);
          if (!nextOpen) setBatchInvoiceBills([]);
        }}
        bills={batchInvoiceBills}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ['finance'] });
          reload();
        }}
      />

      <VerificationWorkbench
        open={verifyOpen}
        initialContext={verifyContext}
        onClose={() => {
          setVerifyOpen(false);
          setVerifyContext(undefined);
        }}
        onCreated={() => {
          void queryClient.invalidateQueries({ queryKey: ['finance'] });
          if (detail) void openDetail(detail);
          reload();
        }}
      />
    </>
  );
}
