import { ReloadOutlined } from '@ant-design/icons';
import type { ProColumns } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Descriptions,
  Empty,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import Decimal from 'decimal.js';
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
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import {
  HintTip,
  MODAL_SIZE,
  ResponsiveProTable,
  ResponsiveTable as Table,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import { FinanceOrganizationPurpose, PartnerRoleType } from '@/enums.generated';
import { paymentMethodOptions } from '@/features/finance/cashflow-entry';
import {
  disableCreditExceededOptions,
  useCreditLimitIntervention,
} from '@/features/finance/credit-control';
import { searchFinanceSettlementPartnerOptions } from '@/features/finance/settlement-party-options';
import { currencyOptionsQueryOptions } from '@/features/master-data/currencies';
import {
  PartnerQuickCreateSelect,
  PartnerSelectOptionTags,
} from '@/features/partners';
import {
  settlementServiceCreateVerification,
  settlementServiceListFinanceSettlementPartyOptions,
  settlementServiceListVerificationBillCandidates,
  settlementServiceListVerificationCashflowCandidates,
} from '@/services/roncin/settlementService';
import type { SelectOption } from '@/types/select-option';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount } from '@/utils/format';
import { generateUUID } from '@/utils/uuid';
import {
  buildVerificationAllocations,
  isPositiveVerificationAmount,
  sumVerificationAmounts,
  type VerificationAllocationDraft,
} from './verification-allocation';
import {
  verificationCandidatePage,
  verificationSelectedSnapshots,
} from './verification-candidates';

export type VerificationWorkbenchInitialContext = {
  direction: 'RECEIVABLE' | 'PAYABLE';
  settlementPartyId: string;
  settlementPartyName?: string;
  currency: string;
  initialBills?: API.FinanceBill[];
  initialCashflows?: API.FinanceCashflow[];
};

export type VerificationWorkbenchProps = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  initialContext?: VerificationWorkbenchInitialContext;
};

type Props = VerificationWorkbenchProps;

const SHORTFALL_ID = 'new-shortfall-cashflow';
const exchangeRatePattern = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,4})?$/;

type ShortfallDraft = {
  amount: string;
  exchangeRate: string;
  transactionDate: Dayjs;
  ourAccount: string;
  counterpartyAccount: string;
  paymentMethod: string;
  bankReferenceNo: string;
};

type Scope = {
  direction: 'RECEIVABLE' | 'PAYABLE';
  settlementPartyId?: string;
  currency: string;
  verificationDate: Dayjs;
  note?: string;
};

/** 服务端状态域前缀：核销创建工作台查询的统一 key 前缀。 */
const VERIFICATION_WORKBENCH_QUERY_BASE = [
  'finance',
  'verification-workbench',
] as const;

export default function VerificationWorkbench(props: Props) {
  const { initialState } = useInitialState();
  const userId = initialState?.currentUser?.id ?? '';
  const organizationId = initialState?.currentUser?.currentOrganization?.id ?? '';
  if (!props.open) return null;
  const ctxKey = props.initialContext
    ? `${props.initialContext.direction}:${props.initialContext.settlementPartyId}:${props.initialContext.currency}:${(props.initialContext.initialBills ?? []).map((item) => item.id).join(',')}:${(props.initialContext.initialCashflows ?? []).map((item) => item.id).join(',')}`
    : '';
  return (
    <VerificationSession
      key={`${userId}:${organizationId}:${ctxKey}`}
      {...props}
    />
  );
}

function VerificationSession({
  open,
  onClose,
  onCreated,
  initialContext,
}: Props) {
  const { markDirty, resetDirty } = useUnsavedChangesGuard({ enabled: open });
  const { message } = App.useApp();
  const { initialState } = useInitialState();
  const access = useAccess();
  const organization = initialState?.currentUser?.currentOrganization;
  const organizationId = organization?.id;
  const canOperate =
    Boolean(initialState?.currentUser?.id) &&
    access.canCreateFinanceVerifications &&
    access.canOperateOrganization(organizationId);
  const hasForeignInitialSource = Boolean(
    initialContext &&
      ((initialContext.initialBills ?? []).some(
        (item) => item.organizationId !== organizationId,
      ) ||
        (initialContext.initialCashflows ?? []).some(
          (item) => item.organizationId !== organizationId,
        )),
  );
  const effectiveInitialContext =
    initialContext && !hasForeignInitialSource ? initialContext : undefined;
  const [scope, setScope] = useState<Scope>(() => ({
    direction: effectiveInitialContext?.direction ?? 'RECEIVABLE',
    settlementPartyId: effectiveInitialContext?.settlementPartyId,
    currency:
      effectiveInitialContext?.currency ??
      (organization?.baseCurrency || 'CNY'),
    verificationDate: dayjs(),
  }));
  // 结算单位关键字搜索态：输入即收敛进 queryKey，竞态由库按 key 收敛。
  const [partnerKeyword, setPartnerKeyword] = useState('');
  // 关键字过滤后仍保留在展示列表头的当前选中结算单位（保持 label 可见）。
  const [selectedPartyOption, setSelectedPartyOption] = useState<
    SelectOption | undefined
  >(() =>
    effectiveInitialContext?.settlementPartyId
      ? {
          value: effectiveInitialContext.settlementPartyId,
          label:
            effectiveInitialContext.settlementPartyName ||
            effectiveInitialContext.settlementPartyId,
        }
      : undefined,
  );
  const [selectedCashflows, setSelectedCashflows] = useState<
    API.FinanceCashflow[]
  >(() => effectiveInitialContext?.initialCashflows ?? []);
  const [selectedBills, setSelectedBills] = useState<API.FinanceBill[]>(
    () => effectiveInitialContext?.initialBills ?? [],
  );
  const selectedCashflowIds = selectedCashflows.map(
    (item) => item.id as string,
  );
  const selectedBillIds = selectedBills.map((item) => item.id as string);
  const [allocations, setAllocations] = useState<VerificationAllocationDraft[]>(
    [],
  );
  const [submitting, setSubmitting] = useState(false);
  const canCreateShortfall = canOperate && access.canCreateFinanceCashflows;
  const [shortfallEnabled, setShortfallEnabled] = useState(false);
  const [shortfall, setShortfall] = useState<ShortfallDraft>({
    amount: '',
    exchangeRate: '',
    transactionDate: dayjs(),
    ourAccount: '',
    counterpartyAccount: '',
    paymentMethod: 'BANK_TRANSFER',
    bankReferenceNo: '',
  });
  const intentKeys = useRef(new Map<string, string>());
  const submitSession = useRef(0);
  useLayoutEffect(() => {
    submitSession.current += 1;
    setSubmitting(false);
    return () => {
      submitSession.current += 1;
    };
  }, [
    open,
    organizationId,
    scope.direction,
    scope.settlementPartyId,
    scope.currency,
  ]);
  const invalidateSubmitSession = () => {
    submitSession.current += 1;
    setSubmitting(false);
  };
  const markDraftDirty = () => {
    invalidateSubmitSession();
    markDirty();
  };
  // 直接干预模式下超额客户禁选（标签与禁用都由契约字段渲染）。
  const creditInterventionActive = useCreditLimitIntervention(
    open && canOperate,
  );

  // 币种候选只随当前公司工作台打开加载。
  const bootstrapQuery = useQuery({
    ...currencyOptionsQueryOptions(),
    enabled: open && canOperate,
    meta: { errorMessage: '加载核销创建候选失败' },
  });
  const currencyOptions = bootstrapQuery.data ?? [];

  // 第二段：结算单位候选，依赖已选组织（enabled 门控）与搜索关键字。
  const partnerQuery = useQuery({
    queryKey: [
      ...VERIFICATION_WORKBENCH_QUERY_BASE,
      'settlement-party-options',
      {
        organizationId: organizationId,
        keyword: partnerKeyword || undefined,
      },
    ],
    enabled: open && canOperate && Boolean(organizationId),
    // 关键字搜索期间保留上一批候选，避免下拉闪空。
    placeholderData: (previous) => previous,
    meta: { errorMessage: '加载结算单位失败' },
    queryFn: async () => {
      if (!canOperate || !organizationId) return [] as SelectOption[];
      const response = await settlementServiceListFinanceSettlementPartyOptions(
        {
          purpose:
            FinanceOrganizationPurpose.FINANCE_ORGANIZATION_PURPOSE_VERIFICATION_CREATE,
          organizationId: organizationId,
          keyword: partnerKeyword || undefined,
          page: 1,
          pageSize: 50,
        },
      );
      return (response.data ?? [])
        .filter((item) => item.id)
        .map((item) => ({
          value: item.id as string,
          label:
            item.name && item.code
              ? `${item.name} (${item.code})`
              : item.name || item.code || item.id || '',
          creditExceeded: Boolean(item.creditExceeded),
        }));
    },
  });

  const candidateScope = useMemo(
    () => ({
      organizationId: organizationId as string,
      direction: scope.direction,
      settlementPartyId: scope.settlementPartyId as string,
      currency: scope.currency,
    }),
    [organizationId, scope.direction, scope.settlementPartyId, scope.currency],
  );
  const candidateScopeKey = JSON.stringify(candidateScope);
  const loadCashflowCandidates = useCallback(
    async (params: {
      current?: number;
      pageSize?: number;
      keyword?: string;
    }) => {
      if (
        !open ||
        !canOperate ||
        !candidateScope.organizationId ||
        !candidateScope.settlementPartyId
      )
        return { data: [], success: false, total: 0 };
      const response =
        await settlementServiceListVerificationCashflowCandidates(
          {
            ...candidateScope,
            page: params.current ?? 1,
            pageSize: params.pageSize ?? 20,
            keyword: params.keyword,
          },
          { skipErrorHandler: true },
        );
      return verificationCandidatePage(
        response,
        '加载待核销资金失败，请稍后重试',
      );
    },
    [candidateScope, open, canOperate],
  );
  const loadBillCandidates = useCallback(
    async (params: {
      current?: number;
      pageSize?: number;
      keyword?: string;
    }) => {
      if (
        !open ||
        !canOperate ||
        !candidateScope.organizationId ||
        !candidateScope.settlementPartyId
      )
        return { data: [], success: false, total: 0 };
      const response = await settlementServiceListVerificationBillCandidates(
        {
          ...candidateScope,
          page: params.current ?? 1,
          pageSize: params.pageSize ?? 20,
          keyword: params.keyword,
        },
        { skipErrorHandler: true },
      );
      return verificationCandidatePage(
        response,
        '加载待核销账单失败，请稍后重试',
      );
    },
    [candidateScope, open, canOperate],
  );

  useEffect(() => {
    if (hasForeignInitialSource) {
      message.warning('所选来源不属于当前公司，不能带入核销');
    }
  }, [hasForeignInitialSource, message]);

  const resetScopeSelections = () => {
    setSelectedCashflows([]);
    setSelectedBills([]);
    setAllocations([]);
    setShortfallEnabled(false);
  };

  // 关键字过滤后把当前选中项拼回展示列表头，保持 Select 回显 label 不退化为 ID。
  const partnerOptions = useMemo(() => {
    const options = partnerQuery.data ?? [];
    const merged =
      !selectedPartyOption ||
      options.some((option) => option.value === selectedPartyOption.value)
        ? options
        : [selectedPartyOption, ...options];
    return disableCreditExceededOptions(merged, creditInterventionActive);
  }, [partnerQuery.data, selectedPartyOption, creditInterventionActive]);

  const autoAllocate = () => {
    if (
      !canOperate ||
      selectedCashflows.some(
        (item) => item.organizationId !== organizationId,
      ) ||
      selectedBills.some((item) => item.organizationId !== organizationId)
    ) {
      message.warning('所选资金或账单不属于当前公司，不能核销');
      return;
    }
    const next = buildVerificationAllocations(
      [
        ...selectedCashflows.map((item) => ({
          id: item.id as string,
          balance: item.unverifiedAmount || '0',
        })),
        ...(shortfallEnabled &&
        canCreateShortfall &&
        isPositiveVerificationAmount(shortfall.amount)
          ? [{ id: SHORTFALL_ID, balance: shortfall.amount }]
          : []),
      ],
      selectedBills.map((item) => ({
        id: item.id as string,
        balance: item.unverifiedAmount || '0',
      })),
    );
    if (next.length || allocations.length) markDraftDirty();
    setAllocations(next);
    if (next.length === 0) message.warning('请先选择资金流水和账单');
  };

  const cashflowById = useMemo(
    () => new Map(selectedCashflows.map((item) => [item.id, item])),
    [selectedCashflows],
  );
  const billById = useMemo(
    () => new Map(selectedBills.map((item) => [item.id, item])),
    [selectedBills],
  );
  const allocationAmount = sumVerificationAmounts(
    allocations.map((item) => item.amount),
  );
  const selectedCashAmount = sumVerificationAmounts(
    selectedCashflows.map((item) => item.unverifiedAmount || '0'),
  );
  const selectedBillAmount = sumVerificationAmounts(
    selectedBills.map((item) => item.unverifiedAmount || '0'),
  );
  const validationMessage = useMemo(() => {
    if (allocations.length === 0) return '请选择资金与账单并生成核销分配';
    if (
      shortfallEnabled &&
      (!canCreateShortfall ||
        !isPositiveVerificationAmount(shortfall.amount) ||
        !shortfall.ourAccount.trim() ||
        !shortfall.paymentMethod.trim())
    )
      return '请填写完整的差额收付款资料';
    if (shortfallEnabled && new Decimal(shortfall.amount).decimalPlaces() > 8)
      return '差额金额最多保留 8 位小数';
    if (shortfallEnabled) {
      const trimmedRate = shortfall.exchangeRate.trim();
      if (
        trimmedRate &&
        (!exchangeRatePattern.test(trimmedRate) || new Decimal(trimmedRate).lte(0))
      ) {
        return '差额结算汇率必须大于 0 且最多 4 位小数';
      }
    }
    const pairs = new Set<string>();
    const cashUsed = new Map<string, Decimal>();
    const billUsed = new Map<string, Decimal>();
    for (const allocation of allocations) {
      if (!isPositiveVerificationAmount(allocation.amount))
        return '核销金额必须大于 0';
      const pair = `${allocation.cashflowId}:${allocation.billId}`;
      if (pairs.has(pair)) return '同一资金与账单组合不能重复';
      pairs.add(pair);
      const amount = new Decimal(allocation.amount);
      if (amount.decimalPlaces() > 8) return '核销金额最多保留 8 位小数';
      cashUsed.set(
        allocation.cashflowId,
        (cashUsed.get(allocation.cashflowId) || new Decimal(0)).plus(amount),
      );
      billUsed.set(
        allocation.billId,
        (billUsed.get(allocation.billId) || new Decimal(0)).plus(amount),
      );
    }
    for (const [id, used] of cashUsed) {
      if (id === SHORTFALL_ID) {
        if (!shortfallEnabled || !used.eq(shortfall.amount || 0))
          return '差额流水金额必须等于本次差额核销分配';
        continue;
      }
      if (used.gt(cashflowById.get(id)?.unverifiedAmount || 0))
        return '核销金额超过资金未核销余额';
    }
    for (const [id, used] of billUsed) {
      if (used.gt(billById.get(id)?.unverifiedAmount || 0))
        return '核销金额超过账单未核销余额';
    }
    if (shortfallEnabled && !cashUsed.has(SHORTFALL_ID))
      return '请重新生成包含差额流水的核销分配';
    return undefined;
  }, [
    allocations,
    billById,
    cashflowById,
    shortfallEnabled,
    shortfall,
    canCreateShortfall,
  ]);

  const submit = async (): Promise<false | undefined> => {
    if (
      !canOperate ||
      !organizationId ||
      !scope.settlementPartyId ||
      validationMessage
    ) {
      message.warning(validationMessage || '请在当前公司工作区选择结算单位');
      return;
    }
    if (
      allocations.some(
        (item) =>
          (item.cashflowId !== SHORTFALL_ID &&
            cashflowById.get(item.cashflowId)?.organizationId !==
              organizationId) ||
          billById.get(item.billId)?.organizationId !== organizationId,
      )
    ) {
      message.warning('所选资金或账单不属于当前公司，不能核销');
      return;
    }
    const payload: Omit<API.CreateVerificationRequest, 'idempotencyKey'> = {
      allocations: allocations.map((item) => ({
        ...item,
        cashflowId: item.cashflowId === SHORTFALL_ID ? '' : item.cashflowId,
        amount: new Decimal(item.amount).toFixed(8),
      })),
      verificationDate: scope.verificationDate.format('YYYY-MM-DD'),
      note: scope.note?.trim() || undefined,
      shortfallCashflow: shortfallEnabled
        ? {
            organizationId,
            direction: scope.direction,
            settlementPartyId: scope.settlementPartyId,
            currency: scope.currency,
            amount: new Decimal(shortfall.amount).toFixed(),
            exchangeRate: shortfall.exchangeRate.trim() || undefined,
            transactionDate: shortfall.transactionDate.format('YYYY-MM-DD'),
            ourAccount: shortfall.ourAccount.trim(),
            counterpartyAccount:
              shortfall.counterpartyAccount.trim() || undefined,
            paymentMethod: shortfall.paymentMethod.trim(),
            bankReferenceNo: shortfall.bankReferenceNo.trim() || undefined,
          }
        : undefined,
    };
    // 服务端按资金＋账单组合比较意图，分配顺序不代表新的核销。
    const fingerprint = JSON.stringify({
      ...payload,
      allocations: [...(payload.allocations ?? [])].sort((left, right) =>
        `${left.cashflowId}:${left.billId}`.localeCompare(
          `${right.cashflowId}:${right.billId}`,
        ),
      ),
    });
    const idempotencyKey =
      intentKeys.current.get(fingerprint) ?? generateUUID();
    intentKeys.current.set(fingerprint, idempotencyKey);
    const session = submitSession.current;
    setSubmitting(true);
    try {
      const writeResponse1 = await settlementServiceCreateVerification({
        ...payload,
        idempotencyKey,
      });
      if (
        !isWriteResponse(writeResponse1, true) ||
        session !== submitSession.current
      )
        return false;
      intentKeys.current.delete(fingerprint);
      resetDirty();
      message.success('核销成功，资金与账单余额已同步更新');
      onCreated();
      onClose();
    } catch (error) {
      if (session === submitSession.current)
        message.error(getErrorMessage(error, '核销失败'));
    } finally {
      if (session === submitSession.current) setSubmitting(false);
    }

    return undefined;
  };

  const cashflowColumns: ProColumns<API.FinanceCashflow>[] = [
    { title: '流水号', dataIndex: 'flowNo', width: 150 },
    { title: '交易日', dataIndex: 'transactionDate', width: 105 },
    {
      title: '未核销余额',
      dataIndex: 'unverifiedAmount',
      align: 'right',
      render: (_, record) =>
        `${formatAmount(record.unverifiedAmount)} ${scope.currency}`,
    },
  ];
  const billColumns: ProColumns<API.FinanceBill>[] = [
    { title: '账单号', dataIndex: 'billNo', width: 150 },
    { title: '创建日期', dataIndex: 'billDate', width: 105 },
    {
      title: '未核销余额',
      dataIndex: 'unverifiedAmount',
      align: 'right',
      render: (_, record) =>
        `${formatAmount(record.unverifiedAmount)} ${scope.currency}`,
    },
  ];
  const allocationColumns: ColumnsType<VerificationAllocationDraft> = [
    {
      title: '资金流水',
      dataIndex: 'cashflowId',
      render: (id) =>
        id === SHORTFALL_ID
          ? '本次差额收付款'
          : cashflowById.get(id)?.flowNo || id,
    },
    {
      title: '账单',
      dataIndex: 'billId',
      render: (id) => billById.get(id)?.billNo || id,
    },
    {
      title: '本次核销金额',
      dataIndex: 'amount',
      width: 210,
      render: (value, _record, index) => (
        <Input
          aria-label={`第 ${index + 1} 行核销金额`}
          value={value}
          suffix={scope.currency}
          onChange={(event) => {
            markDraftDirty();
            setAllocations((current) =>
              current.map((item, itemIndex) =>
                itemIndex === index
                  ? { ...item, amount: event.target.value.trim() }
                  : item,
              ),
            );
          }}
        />
      ),
    },
  ];

  const cashflowColumnSettings = useColumnSettings<
    ProColumns<API.FinanceCashflow>
  >({
    tableKey: 'finance:verification-cashflow-candidates',
    columns: cashflowColumns,
  });
  const billColumnSettings = useColumnSettings<ProColumns<API.FinanceBill>>({
    tableKey: 'finance:verification-bill-candidates',
    columns: billColumns,
  });
  const allocationColumnSettings = useColumnSettings<
    ColumnsType<VerificationAllocationDraft>[number]
  >({
    tableKey: 'finance:verification-allocations',
    columns: allocationColumns,
  });

  return (
    <Modal
      title="资金与账单核销工作台"
      open={open}
      width={MODAL_SIZE.XL}
      destroyOnHidden
      mask={{ closable: false }}
      onCancel={onClose}
      footer={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button
            type="primary"
            loading={submitting}
            disabled={Boolean(validationMessage)}
            onClick={() => void submit()}
          >
            提交核销{' '}
            {allocationAmount.isPositive()
              ? formatAmount(allocationAmount.toFixed(2))
              : ''}
          </Button>
        </Space>
      }
    >
      <Card size="small" style={{ marginBottom: 12 }}>
        <Row gutter={12}>
          <Col span={4}>
            <Typography.Text>核销方向</Typography.Text>
            <Select
              aria-label="核销方向"
              value={scope.direction}
              style={{ width: '100%', marginTop: 6 }}
              options={[
                { value: 'RECEIVABLE', label: '应收核销' },
                { value: 'PAYABLE', label: '应付核销' },
              ]}
              onChange={(direction) => {
                invalidateSubmitSession();
                resetScopeSelections();
                setScope((value) => ({ ...value, direction }));
              }}
            />
          </Col>
          <Col span={12}>
            <Typography.Text>结算单位</Typography.Text>
            <PartnerQuickCreateSelect
              sessionIdentity={`verification:${scope.direction}:${scope.currency}`}
              active={open}
              defaultRole={
                scope.direction === 'PAYABLE'
                  ? PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER
                  : PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER
              }
              isOptionDisabled={(option) =>
                creditInterventionActive && option.creditExceeded === true
              }
              resolveCreatedOption={async (partner, signal) => {
                if (!organizationId || !canOperate) return undefined;
                const options = await searchFinanceSettlementPartnerOptions(
                  {
                    purpose:
                      FinanceOrganizationPurpose.FINANCE_ORGANIZATION_PURPOSE_VERIFICATION_CREATE,
                    organizationId,
                    keyword: partner.legalName,
                  },
                  signal,
                );
                return disableCreditExceededOptions(
                  options,
                  creditInterventionActive,
                ).find((option) => option.value === partner.id);
              }}
              onCreated={(option) => setSelectedPartyOption(option)}
              showSearch={{
                filterOption: false,
                onSearch: (keyword) => setPartnerKeyword(keyword),
              }}
              aria-label="结算单位"
              value={scope.settlementPartyId}
              style={{ width: '100%', marginTop: 6 }}
              placeholder={
                canOperate ? '请选择结算单位' : '请在公司工作区办理核销'
              }
              disabled={!canOperate}
              options={partnerOptions}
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
                    data={option.data as { creditExceeded?: boolean }}
                  />
                </div>
              )}
              onChange={(settlementPartyId, selected) => {
                invalidateSubmitSession();
                resetScopeSelections();
                const option = Array.isArray(selected) ? selected[0] : selected;
                setSelectedPartyOption(
                  option ??
                    (partnerQuery.data ?? []).find(
                      (entry) => entry.value === settlementPartyId,
                    ),
                );
                setScope((value) => ({ ...value, settlementPartyId }));
              }}
            />
          </Col>
          <Col span={4}>
            <Typography.Text>币种</Typography.Text>
            <Select
              showSearch={{ filterOption: defaultSelectFilterOption }}
              aria-label="核销币种"
              value={scope.currency}
              options={currencyOptions}
              style={{ width: '100%', marginTop: 6 }}
              onChange={(currency) => {
                invalidateSubmitSession();
                resetScopeSelections();
                setScope((value) => ({ ...value, currency }));
              }}
            />
          </Col>
          <Col span={4}>
            <Typography.Text>核销日期</Typography.Text>
            <DatePicker
              aria-label="核销日期"
              value={scope.verificationDate}
              style={{ width: '100%', marginTop: 6 }}
              onChange={(verificationDate) => {
                if (!verificationDate) return;
                markDraftDirty();
                setScope((value) => ({ ...value, verificationDate }));
              }}
            />
          </Col>
        </Row>
        <Tag
          color={scope.direction === 'RECEIVABLE' ? 'blue' : 'orange'}
          style={{ marginTop: 12 }}
        >
          候选已按所属公司、方向、结算单位和币种隔离
        </Tag>
      </Card>

      {!canOperate ? (
        <Empty description="请在有核销创建权限的公司工作区办理" />
      ) : !scope.settlementPartyId ? (
        <Empty description="请先选择结算单位，再选择同方向、同币种的资金与账单" />
      ) : (
        <Row gutter={12}>
          <Col span={12}>
            <Card size="small" title="待核销资金">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  marginBottom: 8,
                }}
              >
                {cashflowColumnSettings.entry}
              </div>
              <ResponsiveProTable<API.FinanceCashflow, { keyword?: string }>
                key={`cashflow:${candidateScopeKey}`}
                size="small"
                rowKey="id"
                columns={cashflowColumnSettings.columns}
                request={loadCashflowCandidates}
                manualRequest={!open || !canOperate}
                search={false}
                options={{
                  search: {
                    name: 'keyword',
                    placeholder: '搜索流水号／单位／银行参考号',
                  },
                  density: false,
                  setting: false,
                  reload: true,
                }}
                tableAlertRender={false}
                pagination={{
                  defaultPageSize: 20,
                  showSizeChanger: true,
                  pageSizeOptions: [20, 50, 100, 200],
                }}
                onRequestError={(error) =>
                  message.error(getErrorMessage(error, '加载待核销资金失败'))
                }
                rowSelection={{
                  selectedRowKeys: selectedCashflowIds,
                  preserveSelectedRowKeys: true,
                  onChange: (keys, rows) => {
                    invalidateSubmitSession();
                    setSelectedCashflows((previous) =>
                      verificationSelectedSnapshots(keys, rows, previous),
                    );
                  },
                  getCheckboxProps: (record) => ({
                    disabled:
                      !canOperate || record.organizationId !== organizationId,
                  }),
                }}
              />
            </Card>
          </Col>
          <Col span={12}>
            <Card size="small" title="待核销账单">
              <Typography.Text type="secondary">
                仅列出已登记发票（含部分开票）或无需发票且尚有余额的账单。
              </Typography.Text>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  marginBottom: 8,
                }}
              >
                {billColumnSettings.entry}
              </div>
              <ResponsiveProTable<API.FinanceBill, { keyword?: string }>
                key={`bill:${candidateScopeKey}`}
                size="small"
                rowKey="id"
                columns={billColumnSettings.columns}
                request={loadBillCandidates}
                manualRequest={!open || !canOperate}
                search={false}
                options={{
                  search: {
                    name: 'keyword',
                    placeholder: '搜索账单号／单位／订单号',
                  },
                  density: false,
                  setting: false,
                  reload: true,
                }}
                tableAlertRender={false}
                pagination={{
                  defaultPageSize: 20,
                  showSizeChanger: true,
                  pageSizeOptions: [20, 50, 100, 200],
                }}
                onRequestError={(error) =>
                  message.error(getErrorMessage(error, '加载待核销账单失败'))
                }
                rowSelection={{
                  selectedRowKeys: selectedBillIds,
                  preserveSelectedRowKeys: true,
                  onChange: (keys, rows) => {
                    invalidateSubmitSession();
                    setSelectedBills((previous) =>
                      verificationSelectedSnapshots(keys, rows, previous),
                    );
                  },
                  getCheckboxProps: (record) => ({
                    disabled:
                      !canOperate || record.organizationId !== organizationId,
                  }),
                }}
              />
            </Card>
          </Col>
        </Row>
      )}

      {canCreateShortfall && (
        <Card size="small" style={{ marginTop: 12 }}>
          <Checkbox
            checked={shortfallEnabled}
            onChange={(event) => {
              markDraftDirty();
              setShortfallEnabled(event.target.checked);
              setAllocations([]);
            }}
          >
            补录差额收付款（与核销一起保存）
          </Checkbox>
          <HintTip content="最终保存时一起登记并确认流水、完成核销；取消不会产生流水。" />
          {shortfallEnabled && (
            <Space
              orientation="vertical"
              style={{ width: '100%', marginTop: 12 }}
            >
              <Row gutter={[12, 12]}>
                <Col span={8}>
                  <Typography.Text>差额金额</Typography.Text>
                  <Input
                    aria-label="差额金额"
                    value={shortfall.amount}
                    suffix={scope.currency}
                    onChange={(event) => {
                      markDraftDirty();
                      setShortfall((value) => ({
                        ...value,
                        amount: event.target.value,
                      }));
                    }}
                  />
                  <Button
                    size="small"
                    onClick={() => {
                      markDraftDirty();
                      setShortfall((value) => ({
                        ...value,
                        amount: Decimal.max(
                          selectedBillAmount.minus(selectedCashAmount),
                          0,
                        ).toFixed(),
                      }));
                    }}
                  >
                    按已选余额填写差额
                  </Button>
                </Col>
                <Col span={8}>
                  <Typography.Text>交易日期</Typography.Text>
                  <DatePicker
                    aria-label="差额交易日期"
                    value={shortfall.transactionDate}
                    onChange={(date) => {
                      if (date) {
                        markDraftDirty();
                        setShortfall((value) => ({
                          ...value,
                          transactionDate: date,
                        }));
                      }
                    }}
                  />
                </Col>
                <Col span={8}>
                  <Typography.Text>我方账户（必填）</Typography.Text>
                  <Input
                    aria-label="差额我方账户"
                    value={shortfall.ourAccount}
                    onChange={(event) => {
                      markDraftDirty();
                      setShortfall((value) => ({
                        ...value,
                        ourAccount: event.target.value,
                      }));
                    }}
                  />
                </Col>
                <Col span={8}>
                  <Typography.Text>支付方式</Typography.Text>
                  <Select
                    aria-label="差额支付方式"
                    style={{ width: '100%' }}
                    value={shortfall.paymentMethod}
                    options={paymentMethodOptions}
                    onChange={(paymentMethod) => {
                      markDraftDirty();
                      setShortfall((value) => ({ ...value, paymentMethod }));
                    }}
                  />
                </Col>
                <Col span={8}>
                  <Typography.Text>
                    对方账户（散客供应商付款必填）
                  </Typography.Text>
                  <Input
                    aria-label="差额对方账户"
                    value={shortfall.counterpartyAccount}
                    onChange={(event) => {
                      markDraftDirty();
                      setShortfall((value) => ({
                        ...value,
                        counterpartyAccount: event.target.value,
                      }));
                    }}
                  />
                </Col>
                <Col span={8}>
                  <Typography.Text>银行参考号</Typography.Text>
                  <Input
                    aria-label="差额银行参考号"
                    value={shortfall.bankReferenceNo}
                    onChange={(event) => {
                      markDraftDirty();
                      setShortfall((value) => ({
                        ...value,
                        bankReferenceNo: event.target.value,
                      }));
                    }}
                  />
                </Col>
                <Col span={8}>
                  <Typography.Text>结算汇率（可选）</Typography.Text>
                  <Input
                    aria-label="差额结算汇率"
                    placeholder="留空按交易日期匹配周汇率，最多 4 位小数"
                    value={shortfall.exchangeRate}
                    onChange={(event) => {
                      markDraftDirty();
                      setShortfall((value) => ({
                        ...value,
                        exchangeRate: event.target.value,
                      }));
                    }}
                  />
                </Col>
              </Row>
            </Space>
          )}
        </Card>
      )}

      <Card
        size="small"
        title="核销分配"
        style={{ marginTop: 12 }}
        extra={
          <Button icon={<ReloadOutlined />} onClick={autoAllocate}>
            按余额自动分配
          </Button>
        }
      >
        <Descriptions
          size="small"
          column={3}
          items={[
            {
              key: 'cash',
              label: '已选资金余额',
              children: `${formatAmount(selectedCashAmount.toFixed(2))} ${scope.currency}`,
            },
            {
              key: 'allocation',
              label: '本次分配',
              children: `${formatAmount(allocationAmount.toFixed(2))} ${scope.currency}`,
            },
            {
              key: 'bill',
              label: '已选账单余额',
              children: `${formatAmount(selectedBillAmount.toFixed(2))} ${scope.currency}`,
            },
          ]}
        />
        {validationMessage && allocations.length > 0 ? (
          <Alert
            type="error"
            showIcon
            title={validationMessage}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            marginBottom: 8,
          }}
        >
          {allocationColumnSettings.entry}
        </div>
        <Table
          size="small"
          rowKey={(item) => `${item.cashflowId}:${item.billId}`}
          columns={allocationColumnSettings.columns}
          dataSource={allocations}
          pagination={false}
          locale={{ emptyText: '选择资金和账单后，点击“按余额自动分配”' }}
        />
        <Input.TextArea
          aria-label="核销备注"
          value={scope.note}
          maxLength={500}
          placeholder="核销备注（选填）"
          style={{ marginTop: 12 }}
          onChange={(event) => {
            markDraftDirty();
            setScope((value) => ({ ...value, note: event.target.value }));
          }}
        />
      </Card>
    </Modal>
  );
}
