import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { FinanceOrganizationPurpose } from '@/enums.generated';
import {
  disableCreditExceededOptions,
  useCreditLimitIntervention,
} from '@/features/finance/credit-control';
import { searchFinanceSettlementPartnerOptions } from '@/features/finance/settlement-party-options';
import { currencyOptionsQueryOptions } from '@/features/master-data/currencies';
import {
  settlementServiceListFinanceSettlementPartyOptions,
  settlementServiceListVerificationBillCandidates,
  settlementServiceListVerificationCashflowCandidates,
} from '@/services/roncin/settlementService';
import type { SelectOption } from '@/types/select-option';
import { verificationCandidatePage } from './verification-candidates';
import type {
  VerificationScope,
  VerificationWorkbenchInitialContext,
} from './verification-draft';

/** 服务端状态域前缀：核销创建工作台查询的统一 key 前缀。 */
const VERIFICATION_WORKBENCH_QUERY_BASE = [
  'finance',
  'verification-workbench',
] as const;

export function useVerificationCandidates({
  open,
  canOperate,
  organizationId,
  scope,
  initialContext,
}: {
  open: boolean;
  canOperate: boolean;
  organizationId?: string;
  scope: VerificationScope;
  initialContext?: VerificationWorkbenchInitialContext;
}) {
  // 结算单位关键字搜索态：输入即收敛进 queryKey，竞态由库按 key 收敛。
  const [partnerKeyword, setPartnerKeyword] = useState('');
  // 关键字过滤后仍保留在展示列表头的当前选中结算单位（保持 label 可见）。
  const [selectedPartyOption, setSelectedPartyOption] = useState<
    SelectOption | undefined
  >(() =>
    initialContext?.settlementPartyId
      ? {
          value: initialContext.settlementPartyId,
          label:
            initialContext.settlementPartyName ||
            initialContext.settlementPartyId,
        }
      : undefined,
  );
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

  const resolveCreatedOption = async (
    partner: API.Partner,
    signal: AbortSignal,
  ) => {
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
    return disableCreditExceededOptions(options, creditInterventionActive).find(
      (option) => option.value === partner.id,
    );
  };

  return {
    candidateScopeKey,
    creditInterventionActive,
    currencyOptions,
    loadBillCandidates,
    loadCashflowCandidates,
    partnerOptions,
    resolveCreatedOption,
    selectPartyOption(settlementPartyId: string, option?: SelectOption) {
      setSelectedPartyOption(
        option ??
          (partnerQuery.data ?? []).find(
            (entry) => entry.value === settlementPartyId,
          ),
      );
    },
    setPartnerKeyword,
    setSelectedPartyOption,
  };
}
