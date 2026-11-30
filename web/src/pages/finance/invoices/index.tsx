import {
  CloseCircleOutlined,
  DownOutlined,
  EyeOutlined,
  PlusOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { App, Dropdown, Form, Space, Tag, Tooltip } from 'antd';
import React, { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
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
import { FinanceInvoiceStatus } from '@/enums.generated';
import {
  InvoiceRegistrationModal,
  invoiceTypeLabel,
} from '@/features/finance/invoice-registration';
import {
  invoiceLedgerSummaryConfig,
  mapMatchedSummary,
  useLedgerSelectionScope,
} from '@/features/finance/ledger-summary';
import { exchangeRateSourceMeta } from '@/features/finance/rate-source';
import {
  settlementServiceCancelInvoice,
  settlementServiceGetInvoice,
  settlementServiceListInvoices,
  settlementServiceRedFlushInvoice,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
  unwrapPage,
} from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount, trimDecimal } from '@/utils/format';
import InvoiceCancelModal from './components/InvoiceCancelModal';
import InvoiceDetailModal from './components/InvoiceDetailModal';
import { InvoiceRedFlushModal } from './components/InvoiceIssueAndRedFlushModals';
import {
  invoiceStates,
  invoiceStateText,
  invoiceVoidSuccessText,
} from './components/invoiceConstants';

import { invoiceExportColumns } from './ledgerExport';

/** 已提交的发票筛选条件，表格、汇总与导出共用官方采纳快照。 */
type InvoiceLedgerFilterParams = {
  keyword?: string;
  direction?: string;
  status?: string;
};

const disabledActionStyle: React.CSSProperties = {
  color: 'rgba(0, 0, 0, 0.25)',
  cursor: 'not-allowed',
};

const invoiceFilterFields: FilterSettingsField[] = [
  { name: 'keyword', label: '综合搜索', defaultVisible: true },
  { name: 'direction', label: '发票方向', defaultVisible: true },
  { name: 'status', label: '发票状态', defaultVisible: true },
];

const invoiceFilterItems: SearchFilterFieldItem[] = [
  {
    name: 'keyword',
    label: '综合搜索',
    placeholder: '记录编号、发票号或结算单位',
  },
  {
    name: 'direction',
    label: '发票方向',
    type: 'select',
    options: [
      { label: '销项', value: 'RECEIVABLE' },
      { label: '进项', value: 'PAYABLE' },
    ],
  },
  {
    name: 'status',
    label: '发票状态',
    type: 'select',
    options: Object.entries(invoiceStates).map(([value, meta]) => ({
      value,
      label:
        Number(value) === FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED
          ? '已开具 / 已收票'
          : meta.text,
    })),
  },
];

type CancelValues = { reason: string };

export default function FinanceInvoicesPage() {
  const access = useAccess();
  const { initialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  const organizationId = currentUser?.currentOrganization?.id;
  const hasCompanyScope = Boolean(
    currentUser?.id &&
      organizationId &&
      access.canOperateOrganization(organizationId),
  );
  const filterSettings = useFilterSettings({
    pageKey: 'finance:invoices',
    fields: invoiceFilterFields,
  });
  const queryState = useListQueryState<InvoiceLedgerFilterParams>({
    tabKey: '/finance/invoices',
    listId: 'finance:invoices',
    defaultPageSize: 20,
    defaultFilters: {},
    sanitizeRestored: (filters) =>
      omitHiddenFilterValues(
        filters,
        invoiceFilterFields,
        filterSettings.visibleNames,
      ),
  });
  const { selectionScope, commitFilters } = useLedgerSelectionScope(
    queryState.commit,
    () => queryState.snapshotRef.current.filters,
  );
  const { message } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [cancelForm] = Form.useForm<CancelValues>();
  const [createOpen, setCreateOpen] = useState(false);
  const [reviseTarget, setReviseTarget] = useState<API.FinanceInvoice>();
  const [redFlushTarget, setRedFlushTarget] = useState<API.FinanceInvoice>();
  const redFlushSession = useRef<API.FinanceInvoice | undefined>(undefined);
  const redFlushPending = useRef(false);
  const [cancelTarget, setCancelTarget] = useState<API.FinanceInvoice>();
  const [submitting, setSubmitting] = useState(false);
  const [detailId, setDetailId] = useState<string>();
  const detailQuery = useQuery({
    queryKey: ['finance', 'invoice-detail', { id: detailId }],
    enabled: hasCompanyScope && Boolean(detailId),
    meta: { errorMessage: '加载开票详情失败' },
    queryFn: async ({ signal }) => {
      if (!detailId) throw new Error('缺少发票标识');
      const response = await settlementServiceGetInvoice(
        { id: detailId },
        { signal, skipErrorHandler: true },
      );
      if (!response?.data?.id || response.success === false)
        throw new Error('加载开票详情失败');
      return response.data;
    },
  });
  const detail = detailQuery.data;
  const [metricStats, setMetricStats] = useState({
    totalCount: 0,
    issuedCount: 0,
    amountsByBaseCurrency: [] as API.FinanceBaseCurrencyAmount[],
  });
  const formatBaseCurrencyAmounts = (
    field: 'receivableBaseAmount' | 'payableBaseAmount',
  ) =>
    metricStats.amountsByBaseCurrency
      .map(
        (item) =>
          `${formatAmount(item[field] ?? '0')} ${item.baseCurrency ?? '-'}`,
      )
      .join(' / ') || '-';
  const reload = () => actionRef.current?.reload();
  const openRedFlush = (invoice: API.FinanceInvoice) => {
    const target = { ...invoice };
    redFlushSession.current = target;
    setRedFlushTarget(target);
  };

  const showDetail = (row: API.FinanceInvoice) => {
    if (!row.id || !hasCompanyScope) return;
    setDetailId(row.id);
  };

  const cancelInvoice = async (): Promise<false | undefined> => {
    if (
      !cancelTarget?.id ||
      !cancelTarget.version ||
      cancelTarget.status !== FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED
    )
      return;
    const values = await cancelForm.validateFields();
    setSubmitting(true);
    try {
      const writeResponse3 = await settlementServiceCancelInvoice(
        { id: cancelTarget.id },
        {
          id: cancelTarget.id,
          expectedVersion: cancelTarget.version,
          reason: values.reason,
        },
      );
      if (!isWriteResponse(writeResponse3, true)) return false;
      message.success(invoiceVoidSuccessText(cancelTarget.direction));
      setCancelTarget(undefined);
      reload();
    } catch (error) {
      message.error(getErrorMessage(error, '作废发票失败'));
    } finally {
      setSubmitting(false);
    }

    return undefined;
  };

  const redFlushInvoice: React.ComponentProps<
    typeof InvoiceRedFlushModal
  >['onFinish'] = async (values) => {
    if (
      submitting ||
      redFlushPending.current ||
      redFlushTarget !== redFlushSession.current ||
      !redFlushTarget?.id ||
      !redFlushTarget.version ||
      redFlushTarget.status !==
        FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED
    )
      return false;
    redFlushPending.current = true;
    setSubmitting(true);
    try {
      const writeResponse4 = await settlementServiceRedFlushInvoice(
        { id: redFlushTarget.id },
        {
          id: redFlushTarget.id,
          expectedVersion: redFlushTarget.version,
          redInvoiceNo: values.redInvoiceNo,
          redInvoiceDate: values.redInvoiceDate.format('YYYY-MM-DD'),
          reason: values.reason,
        },
      );
      if (!isWriteResponse(writeResponse4, true)) return false;
      message.success('发票已红冲，原账单开票占用已释放');
      reload();
      return true;
    } catch (error) {
      message.error(getErrorMessage(error, '发票红冲失败'));
      return false;
    } finally {
      redFlushPending.current = false;
      setSubmitting(false);
    }
  };

  const columns: ProColumns<API.FinanceInvoice>[] = [
    {
      title: '序号',
      dataIndex: 'index',
      valueType: 'index',
      width: 55,
      fixed: 'left',
    },
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: { placeholder: '记录编号、发票号或结算单位' },
    },
    {
      title: '记录编号',
      dataIndex: 'recordNo',
      width: 160,
      copyable: true,
      search: false,
    },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 80,
      valueType: 'select',
      valueEnum: { RECEIVABLE: { text: '销项' }, PAYABLE: { text: '进项' } },
      render: (_, r) => (
        <Tag color={r.direction === 'RECEIVABLE' ? 'blue' : 'purple'}>
          {r.direction === 'RECEIVABLE' ? '销项' : '进项'}
        </Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      valueType: 'select',
      valueEnum: Object.fromEntries(
        Object.entries(invoiceStates).map(([k, v]) => [
          k,
          {
            text:
              Number(k) === FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED
                ? '已开具 / 已收票'
                : v.text,
          },
        ]),
      ),
      render: (_, r) => {
        const v = r.status === undefined ? undefined : invoiceStates[r.status];
        return (
          <Tag color={v?.color ?? 'error'}>
            {invoiceStateText(r.status, r.direction)}
          </Tag>
        );
      },
    },
    {
      title: '税务发票号',
      dataIndex: 'taxInvoiceNo',
      width: 160,
      search: false,
      renderText: (v) => v || '-',
    },
    {
      title: '开票日期',
      dataIndex: 'invoiceDate',
      width: 110,
      search: false,
      renderText: (v) => v || '-',
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyName',
      width: 220,
      ellipsis: true,
      search: false,
    },
    {
      title: '发票类型',
      dataIndex: 'invoiceType',
      width: 100,
      search: false,
      renderText: (v) => invoiceTypeLabel(v),
    },
    {
      title: '金额',
      dataIndex: 'totalAmount',
      width: 140,
      align: 'right',
      search: false,
      render: (_, r) => (
        <strong style={{ color: '#262626' }}>
          {formatAmount(r.totalAmount)} {r.currency}
        </strong>
      ),
    },
    {
      title: '税额',
      dataIndex: 'taxAmount',
      width: 120,
      align: 'right',
      search: false,
      render: (_, r) => formatAmount(r.taxAmount),
    },
    {
      title: '折本币金额',
      dataIndex: 'baseCurrencyAmount',
      width: 145,
      align: 'right',
      search: false,
      render: (_, r) =>
        r.baseCurrencyAmount ? (
          <strong
            style={{
              color: r.direction === 'RECEIVABLE' ? '#1677ff' : '#fa8c16',
            }}
          >
            {formatAmount(r.baseCurrencyAmount)} {r.baseCurrency}
          </strong>
        ) : (
          '-'
        ),
    },
    {
      title: '开票汇率',
      dataIndex: 'exchangeRate',
      width: 135,
      align: 'right',
      search: false,
      render: (_, r) => {
        if (!r.exchangeRate) {
          return '-';
        }
        const meta = exchangeRateSourceMeta(
          r.exchangeRateSource,
          r.currency,
          r.baseCurrency,
          '该发票包含不同汇率的账单费用，此处为加权参考汇率',
        );
        const tag = meta ? (
          <Tag color={meta.color} style={{ margin: 0, fontSize: 10 }}>
            {meta.label}
          </Tag>
        ) : null;
        return (
          <Space size={4}>
            <span>{trimDecimal(r.exchangeRate)}</span>
            {tag && meta?.tooltip ? (
              <Tooltip title={meta.tooltip}>{tag}</Tooltip>
            ) : (
              tag
            )}
          </Space>
        );
      },
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 150,
      render: (_, r) => {
        const canWrite =
          access.canUpdateFinanceInvoices &&
          access.canOperateOrganization(r.organizationId);
        const issued =
          r.status === FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED;
        const statusBlocked = issued
          ? undefined
          : `发票${invoiceStateText(r.status, r.direction)}，不能操作`;
        // 不可操作时置灰保留入口，悬停说明原因；已结算依赖由服务端给出需先回退的单据。
        const reverseBlocked =
          statusBlocked || r.reverseBlockedReason || undefined;
        const disabledLabel = (label: React.ReactNode, reason: string) => (
          <Tooltip title={reason} placement="left">
            <span aria-disabled="true" style={{ display: 'block' }}>
              {label}
            </span>
          </Tooltip>
        );
        return [
          <a key="detail" onClick={() => void showDetail(r)}>
            <EyeOutlined /> 详情
          </a>,
          canWrite ? (
            issued ? (
              <a key="revise" onClick={() => setReviseTarget(r)}>
                修订
              </a>
            ) : (
              <Tooltip key="revise" title={statusBlocked}>
                <span aria-disabled="true" style={disabledActionStyle}>
                  修订
                </span>
              </Tooltip>
            )
          ) : null,
          canWrite ? (
            <Dropdown
              key="more"
              trigger={['click']}
              menu={{
                items: [
                  {
                    key: 'cancel',
                    danger: !reverseBlocked,
                    disabled: Boolean(reverseBlocked),
                    icon: <CloseCircleOutlined />,
                    label: reverseBlocked
                      ? disabledLabel('作废', reverseBlocked)
                      : '作废',
                  },
                  {
                    key: 'red-flush',
                    danger: !reverseBlocked,
                    disabled: Boolean(reverseBlocked),
                    icon: <SwapOutlined />,
                    label: reverseBlocked
                      ? disabledLabel('红冲', reverseBlocked)
                      : '红冲',
                  },
                ],
                onClick: ({ key }) => {
                  if (reverseBlocked || submitting || redFlushPending.current)
                    return;
                  if (key === 'cancel') {
                    cancelForm.resetFields();
                    setCancelTarget(r);
                  } else {
                    openRedFlush(r);
                  }
                },
              }}
            >
              <a onClick={(event) => event.preventDefault()}>
                更多 <DownOutlined />
              </a>
            </Dropdown>
          ) : null,
        ];
      },
    },
  ];

  const metricCards: FinanceLedgerMetricCard[] = [
    {
      key: 'total-invoices',
      title: '发票总记录数',
      value: metricStats.totalCount,
      suffix: '笔',
    },
    {
      key: 'rec-invoices',
      title: '已开票销项金额',
      value: formatBaseCurrencyAmounts('receivableBaseAmount'),
      valueColor: '#1677ff',
    },
    {
      key: 'pay-invoices',
      title: '已开票进项金额',
      value: formatBaseCurrencyAmounts('payableBaseAmount'),
      valueColor: '#fa8c16',
    },
    {
      // 筛选结果中非已开具/已收票的即为已作废或已红冲。
      key: 'reversed-count',
      title: '已作废 / 已红冲',
      value: Math.max(metricStats.totalCount - metricStats.issuedCount, 0),
      suffix: '笔',
      valueColor: '#cf1322',
    },
  ];

  return (
    <>
      <FinanceLedgerTemplate<
        API.FinanceInvoice,
        InvoiceLedgerFilterParams,
        API.FinanceInvoiceSummary
      >
        pageTitle="开票记录"
        pageSubTitle="进项与销项发票开具、收票核验与发票状态跟踪"
        headerTitle="开票记录列表"
        actionRef={actionRef}
        exportColumns={invoiceExportColumns}
        columns={columns}
        columnSettingsKey="finance:invoices"
        metricCards={metricCards}
        search={false}
        pagination={queryState.pagination}
        customSearch={
          <SearchFilterTemplate<InvoiceLedgerFilterParams>
            items={invoiceFilterItems}
            initialValues={queryState.initial.filters}
            initialLabels={queryState.initial.labels}
            visibleNames={filterSettings.visibleNames}
            extraRight={
              <FilterSettingsEntry
                fields={invoiceFilterFields}
                visibleNames={filterSettings.visibleNames}
                onChange={filterSettings.setVisible}
                onReset={filterSettings.reset}
              />
            }
            onCommit={(values, labels) => commitFilters(values, labels)}
            onSearch={(values) => {
              commitFilters(values);
              actionRef.current?.reload(true);
            }}
            onReset={() => {
              commitFilters({}, {});
              actionRef.current?.reload(true);
            }}
          />
        }
        primaryActionText={
          access.canCreateFinanceInvoices ? '从账单登记发票' : undefined
        }
        primaryActionIcon={<PlusOutlined />}
        onPrimaryAction={() => {
          setCreateOpen(true);
        }}
        summaryConfig={invoiceLedgerSummaryConfig}
        selectionScope={selectionScope}
        onAcceptedSnapshot={(snapshot) => {
          setMetricStats({
            totalCount: snapshot.total,
            issuedCount: Number(snapshot.summary?.issuedCount ?? 0),
            amountsByBaseCurrency:
              snapshot.summary?.amountsByBaseCurrency ?? [],
          });
        }}
        request={async (p) => {
          if (!hasCompanyScope) return { data: [], success: false, total: 0 };
          const r = await settlementServiceListInvoices(
            {
              page: p.current,
              pageSize: p.pageSize,
              keyword: queryState.snapshotRef.current.filters.keyword,
              direction: queryState.snapshotRef.current.filters.direction,
              status: queryState.snapshotRef.current.filters.status
                ? Number(queryState.snapshotRef.current.filters.status)
                : undefined,
              organizationId,
            },
            { skipErrorHandler: true },
          );
          ensureListResponse(r, '财务列表加载失败，请稍后重试');
          const page = unwrapPage(r);
          return {
            ...toTableRequest(r),
            total: page.total,
            summary: r.summary,
            matchedSummary: mapMatchedSummary(r.matchedSummary),
          };
        }}
      />

      <InvoiceRegistrationModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSuccess={() => void actionRef.current?.reload()}
      />
      <InvoiceRegistrationModal
        open={Boolean(reviseTarget)}
        reviseInvoice={reviseTarget}
        onOpenChange={(open) => {
          if (!open) setReviseTarget(undefined);
        }}
        onSuccess={() => void actionRef.current?.reload()}
      />

      {redFlushTarget && (
        <InvoiceRedFlushModal
          key={redFlushTarget.id}
          submitting={submitting}
          redFlushTarget={redFlushTarget}
          onCancel={() => {
            if (
              redFlushPending.current ||
              redFlushTarget !== redFlushSession.current
            )
              return;
            redFlushSession.current = undefined;
            setRedFlushTarget(undefined);
          }}
          onFinish={redFlushInvoice}
        />
      )}

      <InvoiceCancelModal
        open={Boolean(cancelTarget)}
        submitting={submitting}
        cancelForm={cancelForm}
        cancelTarget={cancelTarget}
        onCancel={() => setCancelTarget(undefined)}
        onOk={cancelInvoice}
      />

      <InvoiceDetailModal
        detail={detail}
        onClose={() => setDetailId(undefined)}
      />
    </>
  );
}
