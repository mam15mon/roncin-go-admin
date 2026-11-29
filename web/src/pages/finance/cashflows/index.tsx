import { CloseCircleOutlined, PlusOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { ProFormDatePicker, ProFormText } from '@ant-design/pro-components';
import { App, Button, Form, Space, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import React, { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import {
  AsyncPopconfirm,
  CollapsibleNotesField,
  type FinanceLedgerMetricCard,
  FinanceLedgerTemplate,
  GuardedModalForm,
  ProFormSearchableSelect,
  RowAction,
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
import { FinanceOrganizationPurpose, PartnerRoleType } from '@/enums.generated';
import {
  getPaymentMethodLabel,
  paymentMethodOptions,
} from '@/features/finance/cashflow-entry';
import { useCreditLimitIntervention } from '@/features/finance/credit-control';
import {
  cashflowLedgerSummaryConfig,
  mapMatchedSummary,
  useLedgerSelectionScope,
} from '@/features/finance/ledger-summary';
import { exchangeRateSourceMeta } from '@/features/finance/rate-source';
import { searchFinanceSettlementPartnerOptions } from '@/features/finance/settlement-party-options';
import {
  VerificationWorkbench,
  type VerificationWorkbenchInitialContext,
} from '@/features/finance/verification-workbench';
import {
  fetchCurrencyOptions,
  getCurrencyOptions,
} from '@/features/master-data/currencies';
import {
  PartnerQuickCreateSelect,
  PartnerSelectOptionTags,
  searchPartnerOptions,
} from '@/features/partners';
import {
  settlementServiceCreateCashflow,
  settlementServiceDeleteCashflow,
  settlementServiceListCashflows,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
} from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount, trimDecimal } from '@/utils/format';
import { generateUUID } from '@/utils/uuid';
import { makeVersionActions } from '@/utils/versionActions';
import { buildCashflowCreateIntent } from './cashflowCreateIntent';
import { cashflowExportColumns } from './ledgerExport';

/** 台账内置搜索表单提交的筛选字段（keyword 等分页字段由模板统一注入，不在此声明） */
type CashflowLedgerFilterParams = {
  keyword?: string;
  direction?: string;
  onlyUnverified?: string;
  settlementPartyId?: string;
  currency?: string;
};

type Values = {
  direction: string;
  settlementPartyId: string;
  currency: string;
  amount: string;
  exchangeRate: string;
  baseCurrency: string;
  transactionDate: Dayjs;
  ourAccount: string;
  counterpartyAccount?: string;
  paymentMethod: string;
  bankReferenceNo?: string;
  note?: string;
};
const decimalRule = {
  pattern: /^(0|[1-9][0-9]{0,19})(\.[0-9]{1,8})?$/,
  message: '请输入大于 0 且最多 8 位小数的金额',
};

const exchangeRatePattern = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;

const filterFields: FilterSettingsField[] = [
  { name: 'keyword', label: '综合搜索', defaultVisible: true },
  { name: 'direction', label: '收付方向', defaultVisible: true },
  { name: 'onlyUnverified', label: '待分配状态', defaultVisible: true },
  { name: 'settlementPartyId', label: '结算单位', defaultVisible: true },
  { name: 'currency', label: '原币币种', defaultVisible: false },
];

export default function FinanceCashflowsPage() {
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
    pageKey: 'finance:cashflows',
    fields: filterFields,
  });
  const queryState = useListQueryState<CashflowLedgerFilterParams>({
    tabKey: '/finance/cashflows',
    listId: 'finance:cashflows',
    defaultPageSize: 20,
    defaultFilters: {},
    sanitizeRestored: (filters) =>
      omitHiddenFilterValues(
        filters,
        filterFields,
        filterSettings.visibleNames,
      ),
  });
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [form] = Form.useForm<Values>();
  const [open, setOpen] = useState(false);
  const [verifyContext, setVerifyContext] =
    useState<VerificationWorkbenchInitialContext>();
  const [verifyOpen, setVerifyOpen] = useState(false);
  const verifyAfterSaveRef = useRef(false);
  // 未知结果关闭重开仍保留意图键；只在服务端确认成功后移除对应意图。
  const createIntentKeys = useRef(new Map<string, string>());
  const createSession = useRef(0);
  const { selectionScope, commitFilters } = useLedgerSelectionScope(
    queryState.commit,
    () => queryState.snapshotRef.current.filters,
  );
  const [partyCasualMap, setPartyCasualMap] = useState<Record<string, boolean>>(
    {},
  );
  // 直接干预模式（组织显式关闭「超额后允许选择」）下，超额客户不可被选中。
  const creditInterventionActive = useCreditLimitIntervention();

  const currentDirection = Form.useWatch('direction', form);
  const currentSettlementPartyId = Form.useWatch('settlementPartyId', form);
  const isCasualSupplierPayable =
    currentDirection === 'PAYABLE' &&
    Boolean(partyCasualMap[currentSettlementPartyId]);

  const [metricStats, setMetricStats] = useState({
    totalCount: 0,
    amountsByBaseCurrency: [] as API.FinanceBaseCurrencyAmount[],
  });

  const formatBaseCurrencyAmounts = (
    field:
      | 'receivableBaseAmount'
      | 'payableBaseAmount'
      | 'unverifiedBaseAmount',
  ) =>
    metricStats.amountsByBaseCurrency
      .map(
        (item) =>
          `${formatAmount(item[field] ?? '0')} ${item.baseCurrency ?? '-'}`,
      )
      .join(' / ') || '-';

  const reload = () => actionRef.current?.reload();
  const openVerificationForCashflow = (cashflow: API.FinanceCashflow) => {
    if (
      !organizationId ||
      !hasCompanyScope ||
      cashflow.organizationId !== organizationId
    ) {
      message.warning('所选流水不属于当前公司，不能发起核销');
      return;
    }
    const direction =
      cashflow.direction === 'RECEIVABLE' || cashflow.direction === 'PAYABLE'
        ? cashflow.direction
        : undefined;
    if (!direction || !cashflow.settlementPartyId || !cashflow.currency) {
      message.warning('流水缺少核销所需的方向、结算单位或币种');
      return;
    }
    setVerifyContext({
      direction,
      settlementPartyId: cashflow.settlementPartyId,
      settlementPartyName: cashflow.settlementPartyName,
      currency: cashflow.currency,
      initialCashflows: [cashflow],
    });
    setVerifyOpen(true);
  };
  const cashflowActions = makeVersionActions<API.FinanceCashflow>(
    { modal, message },
    getModalOwnerSignal,
  );
  const deleteCashflow = (r: API.FinanceCashflow) =>
    cashflowActions.run(r, async ({ id, expectedVersion }) => {
      const response = await settlementServiceDeleteCashflow({
        id,
        expectedVersion,
      });
      if (!isWriteResponse(response)) return false;
      message.success('资金流水已删除');
      reload();
      return undefined;
    });

  const metricCards: FinanceLedgerMetricCard[] = [
    {
      key: 'total-cashflows',
      title: '资金流水总笔数',
      value: metricStats.totalCount,
      suffix: '笔',
    },
    {
      key: 'income-cashflows',
      title: '收款折本币',
      value: formatBaseCurrencyAmounts('receivableBaseAmount'),
      valueColor: '#1677ff',
    },
    {
      key: 'payout-cashflows',
      title: '付款折本币',
      value: formatBaseCurrencyAmounts('payableBaseAmount'),
      valueColor: '#fa8c16',
    },
    {
      key: 'unverified-cashflows',
      title: '流水待分配资金',
      value: formatBaseCurrencyAmounts('unverifiedBaseAmount'),
      valueColor: '#fa8c16',
    },
  ];

  const filterItems: SearchFilterFieldItem[] = [
    {
      name: 'keyword',
      label: '综合搜索',
      placeholder: '流水号／结算单位／银行参考号',
    },
    {
      name: 'direction',
      label: '收付方向',
      type: 'select',
      options: [
        { value: 'RECEIVABLE', label: '收款' },
        { value: 'PAYABLE', label: '付款' },
      ],
    },
    {
      name: 'onlyUnverified',
      label: '待分配状态',
      type: 'select',
      placeholder: '全部',
      options: [{ value: 'true', label: '仅看待分配' }],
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
      label: '原币币种',
      type: 'searchable-select',
      placeholder: '全部币种',
      request: ({ signal }) =>
        fetchCurrencyOptions({ signal, skipErrorHandler: true }),
    },
  ];

  const columns: ProColumns<API.FinanceCashflow>[] = [
    {
      title: '序号',
      dataIndex: 'index',
      valueType: 'index',
      width: 55,
      fixed: 'left',
    },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 75,
      fixed: 'left',
      valueType: 'select',
      valueEnum: { RECEIVABLE: { text: '收款' }, PAYABLE: { text: '付款' } },
      render: (_, r) => (
        <Tag
          color={r.direction === 'RECEIVABLE' ? 'green' : 'volcano'}
          style={{ margin: 0 }}
        >
          {r.direction === 'RECEIVABLE' ? '收款' : '付款'}
        </Tag>
      ),
    },

    {
      title: '流水编号',
      dataIndex: 'flowNo',
      width: 170,
      copyable: true,
      search: false,
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyName',
      width: 220,
      ellipsis: true,
      search: false,
    },
    {
      title: '金额',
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
      title: '结算汇率',
      dataIndex: 'exchangeRate',
      width: 140,
      align: 'right',
      search: false,
      render: (_, r) => {
        if (!r.exchangeRate) return '-';
        const meta = exchangeRateSourceMeta(
          r.exchangeRateSource,
          r.currency,
          r.baseCurrency,
        );
        return (
          <Space size={4}>
            <span>{trimDecimal(r.exchangeRate)}</span>
            {meta && (
              <Tag color={meta.color} style={{ margin: 0, fontSize: 10 }}>
                {meta.label}
              </Tag>
            )}
          </Space>
        );
      },
    },
    {
      title: '折本币',
      dataIndex: 'baseAmount',
      width: 140,
      align: 'right',
      search: false,
      render: (_, r) => (
        <strong
          style={{
            color: r.direction === 'RECEIVABLE' ? '#1677ff' : '#fa8c16',
          }}
        >
          {formatAmount(r.baseAmount)} {r.baseCurrency}
        </strong>
      ),
    },
    {
      title: '已核销',
      dataIndex: 'verifiedAmount',
      width: 135,
      align: 'right',
      search: false,
      render: (_, r) =>
        `${formatAmount(r.verifiedAmount ?? '0')} ${r.currency}`,
    },
    {
      title: '待分配资金',
      dataIndex: 'unverifiedAmount',
      width: 135,
      align: 'right',
      search: false,
      render: (_, r) => (
        <strong
          style={{
            color: Number(r.unverifiedAmount || 0) > 0 ? '#cf1322' : '#389e0d',
          }}
        >
          {formatAmount(r.unverifiedAmount ?? '0')} {r.currency}
        </strong>
      ),
    },
    {
      title: '交易日期',
      dataIndex: 'transactionDate',
      width: 110,
      search: false,
    },
    {
      title: '我方账户',
      dataIndex: 'ourAccount',
      width: 180,
      ellipsis: true,
      search: false,
    },
    {
      title: '支付方式',
      dataIndex: 'paymentMethod',
      width: 95,
      search: false,
      renderText: (_, row) => getPaymentMethodLabel(row.paymentMethod),
    },
    {
      title: '银行水单号',
      dataIndex: 'bankReferenceNo',
      width: 150,
      search: false,
      renderText: (v) => v || '-',
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 170,
      render: (_, r) => {
        const inOrg = access.canOperateOrganization(r.organizationId);
        const canVerifyRow =
          Boolean(access.canCreateFinanceVerifications) &&
          inOrg &&
          Number(r.unverifiedAmount || 0) > 0;
        const canDeleteRow = Boolean(access.canUpdateFinanceCashflows) && inOrg;
        return [
          canVerifyRow ? (
            <RowAction
              key="verify"
              onClick={() => openVerificationForCashflow(r)}
            >
              去核销
            </RowAction>
          ) : null,
          canDeleteRow ? (
            <AsyncPopconfirm
              key="delete"
              title={`删除资金流水 ${r.flowNo || ''}？`}
              onConfirm={() => deleteCashflow(r)}
              disabled={!r.canDelete}
            >
              <RowAction
                danger
                icon={<CloseCircleOutlined />}
                disabledReason={
                  r.canDelete
                    ? undefined
                    : r.deleteBlockedReason || '流水已被核销引用'
                }
              >
                删除
              </RowAction>
            </AsyncPopconfirm>
          ) : null,
        ];
      },
    },
  ];

  return (
    <>
      <FinanceLedgerTemplate<
        API.FinanceCashflow,
        CashflowLedgerFilterParams,
        API.FinanceCashflowSummary
      >
        pageTitle="收付管理"
        pageSubTitle="资金收付流水登记与核销跟踪"
        headerTitle="资金流水列表"
        actionRef={actionRef}
        exportColumns={cashflowExportColumns}
        columns={columns}
        columnSettingsKey="finance:cashflows"
        metricCards={metricCards}
        search={false}
        pagination={queryState.pagination}
        customSearch={
          <SearchFilterTemplate<CashflowLedgerFilterParams>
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
        primaryActionText="登记流水"
        primaryActionIcon={<PlusOutlined />}
        onPrimaryAction={
          access.canCreateFinanceCashflows
            ? () => {
                createSession.current += 1;
                setOpen(true);
              }
            : undefined
        }
        summaryConfig={cashflowLedgerSummaryConfig}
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
          const r = await settlementServiceListCashflows(
            {
              page: p.current,
              pageSize: p.pageSize,
              keyword: filters.keyword,
              direction: filters.direction,
              onlyUnverified:
                filters.onlyUnverified === 'true' ? true : undefined,
              settlementPartyId: filters.settlementPartyId || undefined,
              currency: filters.currency || undefined,
              organizationId,
            },
            { skipErrorHandler: true },
          );
          ensureListResponse(r, '财务列表加载失败，请稍后重试');
          return {
            ...toTableRequest(r),
            total: Number(r.total ?? 0),
            summary: r.summary,
            matchedSummary: mapMatchedSummary(r.matchedSummary),
          };
        }}
      />
      <GuardedModalForm<Values>
        name="financeCashflowRegistration"
        title="登记资金流水"
        submitter={{
          searchConfig: { submitText: '保存' },
          render: (_props, dom) => [
            ...dom,
            ...(access.canCreateFinanceVerifications
              ? [
                  <Button
                    key="save-and-verify"
                    onClick={() => {
                      verifyAfterSaveRef.current = true;
                      form.submit();
                    }}
                  >
                    保存并去核销
                  </Button>,
                ]
              : []),
          ],
        }}
        open={open}
        form={form}
        width={760}
        modalProps={{
          destroyOnHidden: true,
          onCancel: () => {
            verifyAfterSaveRef.current = false;
            createSession.current += 1;
            setOpen(false);
          },
        }}
        initialValues={{
          direction: 'RECEIVABLE',
          currency: 'CNY',
          transactionDate: dayjs().startOf('day'),
          paymentMethod: 'BANK_TRANSFER',
        }}
        onFinishFailed={() => {
          verifyAfterSaveRef.current = false;
        }}
        onFinish={async (v) => {
          const shouldVerify = verifyAfterSaveRef.current;
          verifyAfterSaveRef.current = false;
          if (
            !organizationId ||
            !hasCompanyScope ||
            !access.canCreateFinanceCashflows
          ) {
            message.warning('请切换到有登记权限的公司工作区');
            return false;
          }
          const session = createSession.current;
          const owner = getModalOwnerSignal();
          try {
            const intent = buildCashflowCreateIntent(organizationId, v);
            const fingerprint = JSON.stringify(intent);
            const idempotencyKey =
              createIntentKeys.current.get(fingerprint) ?? generateUUID();
            createIntentKeys.current.set(fingerprint, idempotencyKey);
            const response = await settlementServiceCreateCashflow({
              ...intent,
              idempotencyKey,
            });
            if (owner.aborted || session !== createSession.current)
              return false;
            if (!response) return false;
            if (!response.data?.id || response.success === false)
              throw new Error('登记失败，请重试');
            createIntentKeys.current.delete(fingerprint);
            message.success('资金流水已保存并生效，可用于核销');
            setOpen(false);
            reload();
            if (shouldVerify && access.canCreateFinanceVerifications) {
              openVerificationForCashflow(response.data);
            }
            return true;
          } catch (e) {
            if (owner.aborted || session !== createSession.current)
              return false;
            message.error(getErrorMessage(e, '登记失败'));
            return false;
          }
        }}
      >
        <ProFormSearchableSelect
          name="direction"
          label="流水方向"
          rules={[{ required: true }]}
          options={[
            { label: '收款（流入）', value: 'RECEIVABLE' },
            { label: '付款（流出）', value: 'PAYABLE' },
          ]}
        />
        <Form.Item
          name="settlementPartyId"
          label="往来结算单位"
          rules={[{ required: true }]}
        >
          <PartnerQuickCreateSelect
            sessionIdentity={`cashflow:${createSession.current}:${currentDirection ?? 'RECEIVABLE'}`}
            active={open}
            defaultRole={
              currentDirection === 'PAYABLE'
                ? PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER
                : PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER
            }
            disabled={!hasCompanyScope || !access.canCreateFinanceCashflows}
            isOptionDisabled={(option) =>
              creditInterventionActive && option.creditExceeded === true
            }
            request={async (keyword, signal) => {
              if (
                !organizationId ||
                !hasCompanyScope ||
                !access.canCreateFinanceCashflows
              )
                return [];
              const options = await searchFinanceSettlementPartnerOptions(
                {
                  purpose:
                    FinanceOrganizationPurpose.FINANCE_ORGANIZATION_PURPOSE_CASHFLOW_CREATE,
                  organizationId,
                  keyword,
                },
                signal,
              );
              if (signal.aborted) return [];
              setPartyCasualMap((previous) => ({
                ...previous,
                ...Object.fromEntries(
                  options.map((option) => [
                    option.value,
                    Boolean(option.isCasual),
                  ]),
                ),
              }));
              return options;
            }}
            resolveCreatedOption={async (partner, signal) => {
              if (!organizationId || !hasCompanyScope) return undefined;
              const options = await searchFinanceSettlementPartnerOptions(
                {
                  purpose:
                    FinanceOrganizationPurpose.FINANCE_ORGANIZATION_PURPOSE_CASHFLOW_CREATE,
                  organizationId,
                  keyword: partner.legalName,
                },
                signal,
              );
              return options.find((option) => option.value === partner.id);
            }}
            onCreated={(option) =>
              setPartyCasualMap((previous) => ({
                ...previous,
                [option.value]: Boolean(option.isCasual),
              }))
            }
            optionRender={(option) => (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  width: '100%',
                }}
              >
                <span>{option.label}</span>
                <PartnerSelectOptionTags
                  data={
                    option.data as {
                      isCasual?: boolean;
                      creditExceeded?: boolean;
                    }
                  }
                />
              </div>
            )}
          />
        </Form.Item>
        <ProFormSearchableSelect
          name="currency"
          label="原币币种"
          rules={[{ required: true }]}
          request={getCurrencyOptions}
        />
        <ProFormText
          name="amount"
          label="发生金额"
          rules={[{ required: true }, decimalRule]}
        />
        <ProFormText
          name="exchangeRate"
          label="结算汇率（可选）"
          placeholder="留空按交易日期匹配本公司周汇率，或手填银行实际汇率"
          extra="留空默认按交易日期取公司周汇率；如按银行水单折算，可直接填写实际汇率（最多 4 位小数）"
          rules={[
            {
              validator: (_, val) => {
                const text = String(val ?? '').trim();
                if (!text) return Promise.resolve();
                if (!exchangeRatePattern.test(text) || Number(text) <= 0) {
                  return Promise.reject(
                    new Error('请输入大于 0 且最多 4 位小数的汇率'),
                  );
                }
                return Promise.resolve();
              },
            },
          ]}
        />
        <ProFormDatePicker
          name="transactionDate"
          label="交易日期"
          rules={[{ required: true }]}
        />
        <ProFormText
          name="ourAccount"
          label="我方账户"
          rules={[{ required: true }]}
        />
        <ProFormText
          name="counterpartyAccount"
          label="对方账户"
          required={isCasualSupplierPayable}
          rules={
            isCasualSupplierPayable
              ? [
                  {
                    required: true,
                    whitespace: true,
                    message: '向散客供应商出款时，对方收款账户为必填项',
                  },
                ]
              : []
          }
        />
        <ProFormSearchableSelect
          name="paymentMethod"
          label="支付方式"
          rules={[{ required: true }]}
          options={paymentMethodOptions}
        />
        <ProFormText name="bankReferenceNo" label="银行水单号" />
        <CollapsibleNotesField
          name="note"
          label="备注"
          placeholder="请输入备注"
          maxLength={500}
        />
      </GuardedModalForm>

      <VerificationWorkbench
        open={verifyOpen}
        initialContext={verifyContext}
        onClose={() => {
          setVerifyOpen(false);
          setVerifyContext(undefined);
        }}
        onCreated={reload}
      />
    </>
  );
}
