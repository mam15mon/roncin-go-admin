import { EyeOutlined, PlusOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { App, Descriptions, type TableColumnsType, Tag } from 'antd';
import { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import {
  AsyncPopconfirm,
  BusinessModal,
  type FinanceLedgerMetricCard,
  FinanceLedgerTemplate,
  RowAction,
  type SearchFilterFieldItem,
  SearchFilterTemplate,
  SectionCard,
  ResponsiveTable as Table,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import {
  FilterSettingsEntry,
  type FilterSettingsField,
  omitHiddenFilterValues,
  useFilterSettings,
} from '@/components/ui/filter-settings';
import { useListQueryState } from '@/components/ui/list-query-state';
import { ExchangeGainLossTag } from '@/features/finance/exchange-gain-loss';
import {
  mapMatchedSummary,
  useLedgerSelectionScope,
  verificationLedgerSummaryConfig,
} from '@/features/finance/ledger-summary';
import { VerificationWorkbench } from '@/features/finance/verification-workbench';
import { searchPartnerOptions } from '@/features/partners';
import {
  settlementServiceDeleteVerification,
  settlementServiceListVerifications,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
  unwrapPage,
} from '@/utils/api';
import { formatAmount, formatDate } from '@/utils/format';
import { makeVersionActions } from '@/utils/versionActions';
import { verificationExportColumns } from './ledgerExport';

/** 台账内置搜索表单提交的筛选字段（keyword 等分页字段由模板统一注入，不在此声明） */
type VerificationLedgerFilterParams = {
  keyword?: string;
  direction?: string;
  settlementPartyId?: string;
};

const filterFields: FilterSettingsField[] = [
  { name: 'keyword', label: '综合搜索', defaultVisible: true },
  { name: 'direction', label: '核销方向', defaultVisible: true },
  { name: 'settlementPartyId', label: '结算单位', defaultVisible: true },
];

export default function FinanceVerificationsPage() {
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
    pageKey: 'finance:verifications',
    fields: filterFields,
  });
  const queryState = useListQueryState<VerificationLedgerFilterParams>({
    tabKey: '/finance/verifications',
    listId: 'finance:verifications',
    defaultPageSize: 20,
    defaultFilters: {},
    sanitizeRestored: (filters) =>
      omitHiddenFilterValues(
        filters,
        filterFields,
        filterSettings.visibleNames,
      ),
  });
  const { selectionScope, commitFilters } = useLedgerSelectionScope(
    queryState.commit,
    () => queryState.snapshotRef.current.filters,
  );
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<API.FinanceVerification>();
  const [metricStats, setMetricStats] = useState({
    totalCount: 0,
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
  const verificationActions = makeVersionActions<API.FinanceVerification>(
    { modal, message },
    getModalOwnerSignal,
  );
  const deleteVerification = (r: API.FinanceVerification) =>
    verificationActions.run(r, async ({ id, expectedVersion }) => {
      const response = await settlementServiceDeleteVerification({
        id,
        expectedVersion,
      });
      if (!isWriteResponse(response)) return false;
      message.success('核销已删除，资金与账单余额已恢复');
      reload();
      return undefined;
    });

  const metricCards: FinanceLedgerMetricCard[] = [
    {
      key: 'total-verifications',
      title: '筛选核销总笔数',
      value: metricStats.totalCount,
      suffix: '笔',
    },
    {
      key: 'rec-verifications',
      title: '有效应收核销金额',
      value: formatBaseCurrencyAmounts('receivableBaseAmount'),
      valueColor: '#1677ff',
    },
    {
      key: 'pay-verifications',
      title: '有效应付核销金额',
      value: formatBaseCurrencyAmounts('payableBaseAmount'),
      valueColor: '#fa8c16',
    },
  ];

  const filterItems: SearchFilterFieldItem[] = [
    {
      name: 'keyword',
      label: '综合搜索',
      placeholder: '核销号／结算单位／账单号／流水号',
    },
    {
      name: 'direction',
      label: '核销方向',
      type: 'select',
      options: [
        { value: 'RECEIVABLE', label: '应收核销' },
        { value: 'PAYABLE', label: '应付核销' },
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
  ];

  const columns: ProColumns<API.FinanceVerification>[] = [
    {
      title: '序号',
      dataIndex: 'index',
      valueType: 'index',
      width: 55,
      fixed: 'left',
    },
    {
      title: '核销编号',
      dataIndex: 'verificationNo',
      width: 170,
      copyable: true,
      search: false,
    },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 90,
      search: false,
      renderText: (v) => (v === 'RECEIVABLE' ? '应收核销' : '应付核销'),
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyName',
      width: 220,
      ellipsis: true,
      search: false,
    },
    {
      title: '核销金额',
      dataIndex: 'amount',
      width: 140,
      align: 'right',
      search: false,
      render: (_, r) => (
        <strong style={{ color: '#262626' }}>
          {formatAmount(r.amount)} {r.currency}
        </strong>
      ),
    },
    {
      title: '流水本位币合计',
      dataIndex: 'baseAmount',
      width: 150,
      align: 'right',
      search: false,
      render: (_, r) =>
        r.baseAmount ? (
          <strong
            style={{
              color: r.direction === 'RECEIVABLE' ? '#1677ff' : '#fa8c16',
            }}
          >
            {formatAmount(r.baseAmount)} {r.baseCurrency}
          </strong>
        ) : (
          '-'
        ),
    },
    {
      title: '汇兑损益',
      dataIndex: 'exchangeGainLoss',
      width: 145,
      align: 'right',
      search: false,
      render: (_, r) => {
        const val = Number(r.exchangeGainLoss || 0);
        if (val > 0) {
          return (
            <Tag color="green">
              +{formatAmount(r.exchangeGainLoss)} {r.baseCurrency || 'CNY'}
            </Tag>
          );
        }
        if (val < 0) {
          return (
            <Tag color="red">
              {formatAmount(r.exchangeGainLoss)} {r.baseCurrency || 'CNY'}
            </Tag>
          );
        }
        return (
          <span style={{ color: '#8c8c8c' }}>
            0.00 {r.baseCurrency || 'CNY'}
          </span>
        );
      },
    },
    {
      title: '分配数',
      key: 'allocationCount',
      search: false,
      render: (_, r) => r.allocations?.length || 0,
      width: 75,
      align: 'center',
    },
    {
      title: '核销日期',
      dataIndex: 'verificationDate',
      width: 110,
      search: false,
    },
    {
      title: '关联明细',
      key: 'allocationSummary',
      search: false,
      width: 260,
      ellipsis: true,
      render: (_, r) =>
        (r.allocations || [])
          .map(
            (x) => `${x.cashflowNo} → ${x.billNo}: ${formatAmount(x.amount)}`,
          )
          .join('；'),
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 140,
      render: (_, r) => [
        <RowAction
          key="view"
          icon={<EyeOutlined />}
          onClick={() => setDetail(r)}
        >
          详情
        </RowAction>,
        access.canDeleteFinanceVerifications &&
        access.canOperateOrganization(r.organizationId) ? (
          <AsyncPopconfirm
            key="delete"
            title="删除该核销并恢复资金与账单余额？"
            disabled={!r.canDelete}
            onConfirm={() => deleteVerification(r)}
          >
            <RowAction
              danger
              disabledReason={
                r.canDelete
                  ? undefined
                  : r.deleteBlockedReason || '存在后续结算'
              }
            >
              删除
            </RowAction>
          </AsyncPopconfirm>
        ) : null,
      ],
    },
  ];

  const allocationColumns: TableColumnsType<API.FinanceVerificationAllocation> =
    [
      { title: '资金流水号', dataIndex: 'cashflowNo', width: 160 },
      { title: '对账单号', dataIndex: 'billNo', width: 160 },
      {
        title: '原币分摊金额',
        dataIndex: 'amount',
        align: 'right',
        render: (val) => (
          <strong>
            {formatAmount(val)} {detail?.currency}
          </strong>
        ),
      },
      {
        title: '账单账面本币',
        dataIndex: 'billBaseAmount',
        align: 'right',
        render: (val) =>
          val ? `${formatAmount(val)} ${detail?.baseCurrency ?? ''}` : '-',
      },
      {
        title: '资金实收付本币',
        dataIndex: 'cashflowBaseAmount',
        align: 'right',
        render: (val) =>
          val ? `${formatAmount(val)} ${detail?.baseCurrency ?? ''}` : '-',
      },
      {
        title: '分摊汇兑损益',
        dataIndex: 'exchangeGainLoss',
        align: 'right',
        render: (val) => {
          const num = Number(val || 0);
          if (num > 0)
            return <Tag color="green">+{formatAmount(val)} (收益)</Tag>;
          if (num < 0) return <Tag color="red">{formatAmount(val)} (损失)</Tag>;
          return <span style={{ color: '#8c8c8c' }}>0.00</span>;
        },
      },
    ];

  const allocationColumnSettings = useColumnSettings<
    TableColumnsType<API.FinanceVerificationAllocation>[number]
  >({
    tableKey: 'finance:verification-allocation-list',
    columns: allocationColumns,
  });

  return (
    <>
      <FinanceLedgerTemplate<
        API.FinanceVerification,
        VerificationLedgerFilterParams,
        API.FinanceVerificationSummary
      >
        pageTitle="核销管理"
        pageSubTitle="应收/应付账单对账核销与多币种汇差结算"
        headerTitle="核销记录列表"
        actionRef={actionRef}
        exportColumns={verificationExportColumns}
        columns={columns}
        columnSettingsKey="finance:verifications"
        metricCards={metricCards}
        search={false}
        pagination={queryState.pagination}
        customSearch={
          <SearchFilterTemplate<VerificationLedgerFilterParams>
            items={filterItems}
            initialValues={queryState.initial.filters}
            initialLabels={queryState.initial.labels}
            visibleNames={filterSettings.visibleNames}
            extraRight={
              <FilterSettingsEntry
                fields={filterFields}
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
        primaryActionText="新建核销"
        primaryActionIcon={<PlusOutlined />}
        onPrimaryAction={
          access.canCreateFinanceVerifications ? () => setOpen(true) : undefined
        }
        summaryConfig={verificationLedgerSummaryConfig}
        selectionScope={selectionScope}
        onAcceptedSnapshot={(snapshot) => {
          setMetricStats({
            totalCount: snapshot.total,
            amountsByBaseCurrency:
              snapshot.summary?.amountsByBaseCurrency ?? [],
          });
        }}
        request={async (p) => {
          if (!hasCompanyScope) return { data: [], success: false, total: 0 };
          const filters = queryState.snapshotRef.current.filters;
          const r = await settlementServiceListVerifications(
            {
              page: p.current,
              pageSize: p.pageSize,
              keyword: filters.keyword,
              direction: filters.direction || undefined,
              settlementPartyId: filters.settlementPartyId || undefined,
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
      <VerificationWorkbench
        open={open}
        onClose={() => setOpen(false)}
        onCreated={reload}
      />

      <BusinessModal
        title={`核销记录详情 ${detail?.verificationNo || ''}`}
        size="XL"
        open={Boolean(detail)}
        onClose={() => setDetail(undefined)}
      >
        {detail && (
          <>
            <Descriptions
              bordered
              size="small"
              column={2}
              style={{ marginBottom: 16 }}
            >
              <Descriptions.Item label="核销方向">
                {detail.direction === 'RECEIVABLE' ? '应收核销' : '应付核销'}
              </Descriptions.Item>
              <Descriptions.Item label="往来结算单位" span={2}>
                {detail.settlementPartyName}
              </Descriptions.Item>
              <Descriptions.Item label="核销原币总额">
                <strong style={{ color: '#262626' }}>
                  {formatAmount(detail.amount)} {detail.currency}
                </strong>
              </Descriptions.Item>
              <Descriptions.Item label="流水本位币合计">
                <strong style={{ color: '#1677ff' }}>
                  {formatAmount(detail.baseAmount)} {detail.baseCurrency}
                </strong>
              </Descriptions.Item>
              <Descriptions.Item label="账单账面本币">
                {detail.billBaseAmount
                  ? `${formatAmount(detail.billBaseAmount)} ${detail.baseCurrency}`
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="资金折算本币">
                {detail.cashflowBaseAmount
                  ? `${formatAmount(detail.cashflowBaseAmount)} ${detail.baseCurrency}`
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="已实现汇兑损益">
                <ExchangeGainLossTag
                  value={detail.exchangeGainLoss}
                  baseCurrency={detail.baseCurrency}
                />
              </Descriptions.Item>
              <Descriptions.Item label="核销日期">
                {detail.verificationDate}
              </Descriptions.Item>
              <Descriptions.Item label="创建时间">
                {formatDate(detail.createdAt)}
              </Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>
                {detail.note || '-'}
              </Descriptions.Item>
            </Descriptions>

            <SectionCard
              title={`核销分摊明细（${detail.allocations?.length ?? 0} 笔）`}
              extra={allocationColumnSettings.entry}
              className="roncin-section-card--flush"
              style={{ marginTop: 16 }}
            >
              <Table<API.FinanceVerificationAllocation>
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={detail.allocations || []}
                columns={allocationColumnSettings.columns}
              />
            </SectionCard>
          </>
        )}
      </BusinessModal>
    </>
  );
}
