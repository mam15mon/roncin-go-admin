import { useQuery } from '@tanstack/react-query';
import { App } from 'antd';
import React, { useEffect, useMemo } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { PartnerRoleType } from '@/enums.generated';
import { useAdministrativeRegionTree } from '@/features/master-data/administrative-regions';
import { formatPersonnelLabel } from '@/features/personnel';
import { history } from '@/router/history';
import { adminServiceListUsers } from '@/services/roncin/adminService';
import {
  partnerServiceGetPartner,
  partnerServiceListPartnerAssignmentOptions,
  partnerServiceListPartnerSettlementRules,
} from '@/services/roncin/partnerService';
import { ensureListResponse, unwrapList } from '@/utils/api';

export const PARTNER_ROLE_VIEWS = {
  customers: {
    roleType: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
    roleLabel: '客户',
    roleColor: 'blue',
  },
  suppliers: {
    roleType: PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER,
    roleLabel: '供应商',
    roleColor: 'cyan',
  },
  'foreign-agents': {
    roleType: PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT,
    roleLabel: '国外代理',
    roleColor: 'geekblue',
  },
} as const;

export const UUID_REGEX =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isValidPartnerId(id?: string): boolean {
  return typeof id === 'string' && UUID_REGEX.test(id);
}

export function usePartnerDetailData() {
  const { message } = App.useApp();
  const access = useAccess();
  const { initialState } = useInitialState();
  const baseCurrency =
    initialState?.currentUser?.currentOrganization?.baseCurrency;
  const params = useParams<{ id?: string }>();
  const location = useLocation();
  const roleSegment = location.pathname.split('/')[2];
  const roleView =
    roleSegment === 'suppliers' || roleSegment === 'foreign-agents'
      ? roleSegment
      : 'customers';
  const { roleType, roleLabel, roleColor } = PARTNER_ROLE_VIEWS[roleView];
  const listUrl = `/partners/${roleView}`;

  const rawId = params.id;
  const isCreate = !rawId || rawId === 'create';
  const hasValidUuid = isValidPartnerId(rawId);
  const partnerId = !isCreate && hasValidUuid ? rawId : undefined;
  const identity = `${location.pathname}${location.search}`;
  const isInvalidId = !isCreate && Boolean(rawId) && !hasValidUuid;

  const isForeign =
    roleType === PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT;
  const { byCode, isLoading: isRegionTreeLoading } =
    useAdministrativeRegionTree(!isForeign && !isInvalidId);
  const isCustomer = roleType === PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER;
  const canReadSettlementRules =
    isCustomer && Boolean(access.canReadPartnerSettlementRules);
  const canReadContracts = Boolean(
    access.canReadPartnerContracts || access.canManagePartners,
  );
  const canReadShippingPresets = Boolean(access.canReadPartnerShippingPresets);
  const canReadAudit = Boolean(
    access.canReadPartnerAudit || access.canManagePartners,
  );
  const canReadAccounts = Boolean(
    access.canReadPartnerAccounts || access.canManagePartners,
  );

  // ------------------------------------------------------------------
  // 服务端状态统一由 React Query 管理（state-management.md 唯一模式）
  // ------------------------------------------------------------------

  // 档案详情：仅编辑模式按档案标识拉取；失败提示与旧 catch 文案一致
  const partnerDetailQuery = useQuery({
    queryKey: ['partner-detail', 'profile', { id: partnerId }],
    enabled: Boolean(partnerId),
    queryFn: async () => {
      if (!partnerId) {
        // enabled 已保证；此处仅为类型收窄兜底。
        throw new Error('缺少档案标识');
      }
      const res = await partnerServiceGetPartner(
        { id: partnerId },
        { skipErrorHandler: true },
      );
      if (!res?.data?.id) throw new Error('加载档案详情失败');
      return res.data;
    },
    meta: { errorMessage: '加载档案详情失败' },
  });
  const partner = partnerDetailQuery.data ?? undefined;

  // 收款约定失败不清空已有输入；嵌套保存必须取得明确的成功结果。
  const settlementRuleQuery = useQuery({
    queryKey: ['partner-detail', 'settlement-rule', { partnerId, roleType }],
    enabled: Boolean(partnerId) && canReadSettlementRules,
    queryFn: async () => {
      if (!partnerId) {
        throw new Error('缺少档案标识');
      }
      const res = await partnerServiceListPartnerSettlementRules({
        partnerId,
        roleType,
      });
      ensureListResponse(res, '加载收款约定失败，请重试后保存');
      if (res.success === false)
        throw new Error('加载收款约定失败，请重试后保存');
      return unwrapList(res)[0] ?? null;
    },
    meta: { silent: true },
  });

  // 编辑模式加载态：档案请求进行中时全页 Spin（与旧 loading state 行为一致）
  const loading = Boolean(partnerId) && partnerDetailQuery.isPending;

  // 辅助选项（用户、币种、人员归属）：失败只提示不阻断；
  // 全部结算后合并提示一次，与旧 Promise.allSettled 行为一致。
  const usersQuery = useQuery({
    queryKey: ['partner-detail', 'options', 'users'],
    queryFn: async () => {
      const res = await adminServiceListUsers(
        { page: 1, pageSize: 200 },
        { skipErrorHandler: true },
      );
      return res.data ?? [];
    },
    meta: { silent: true },
  });
  const assignmentOptionsQuery = useQuery({
    queryKey: ['partner-detail', 'options', 'assignments'],
    queryFn: async () => {
      const res = await partnerServiceListPartnerAssignmentOptions({
        skipErrorHandler: true,
      });
      return res.data ?? [];
    },
    meta: { silent: true },
  });
  const users = usersQuery.data ?? [];
  const assignmentOptions = assignmentOptionsQuery.data ?? [];

  const failedOptionLabels = [
    usersQuery.isError ? '用户' : '',
    assignmentOptionsQuery.isError ? '人员归属' : '',
  ].filter(Boolean);
  const failedOptionSummary = failedOptionLabels.join('、');
  const optionsSettled =
    !usersQuery.isPending && !assignmentOptionsQuery.isPending;
  useEffect(() => {
    if (optionsSettled && failedOptionSummary) {
      message.warning(`${failedOptionSummary}选项加载失败`);
    }
  }, [optionsSettled, failedOptionSummary, message]);

  const canOperate = isCreate
    ? access.canOperateBusiness
    : access.canOperateOrganization(partner?.organizationId);

  const canSave =
    canOperate &&
    (isCreate
      ? Boolean(access.canCreatePartners)
      : Boolean(access.canUpdatePartners));

  const canWriteSettlementRules =
    isCustomer &&
    canOperate &&
    Boolean(
      access.canCreatePartnerSettlementRules ||
        access.canUpdatePartnerSettlementRules,
    );
  const canSaveSettlement =
    isCustomer &&
    canOperate &&
    (isCreate
      ? Boolean(access.canCreatePartnerSettlementRules)
      : canReadSettlementRules &&
        settlementRuleQuery.isSuccess &&
        !settlementRuleQuery.isFetching &&
        Boolean(
          settlementRuleQuery.data
            ? access.canUpdatePartnerSettlementRules
            : access.canCreatePartnerSettlementRules,
        ));
  const showSettlement = isCreate ? canSaveSettlement : canReadSettlementRules;
  const showSettlementFields =
    showSettlement &&
    (isCreate ||
      (settlementRuleQuery.isSuccess && !settlementRuleQuery.isFetching));

  useEffect(() => {
    if (isInvalidId) {
      message.error('无效的档案标识，已返回列表');
      history.replace(listUrl);
    }
  }, [isInvalidId, listUrl, message]);

  // 创建模式读取 legalName 查询参数预填（订单表单快捷新增「添加公司详情」携带）；
  // 编辑模式忽略该参数，不覆盖已加载的公司抬头。
  const [searchParams] = useSearchParams();
  const prefillLegalName = isCreate
    ? (searchParams.get('legalName') ?? '').trim()
    : '';
  // 候选资格由服务端限定当前公司；候选为空时不回退管理端用户列表。
  const userSelectOptions = useMemo(
    () =>
      assignmentOptions.flatMap((item) =>
        item.userId
          ? [{ value: item.userId, label: formatPersonnelLabel(item) }]
          : [],
      ),
    [assignmentOptions],
  );

  return {
    access,
    baseCurrency,
    byCode,
    canOperate,
    canReadAccounts,
    canReadAudit,
    canReadContracts,
    canReadSettlementRules,
    canReadShippingPresets,
    canSave,
    canSaveSettlement,
    canWriteSettlementRules,
    identity,
    initialState,
    isCreate,
    isCustomer,
    isForeign,
    isInvalidId,
    isRegionTreeLoading,
    listUrl,
    loading,
    message,
    partner,
    partnerDetailQuery,
    partnerId,
    pathname: location.pathname,
    prefillLegalName,
    roleColor,
    roleLabel,
    roleType,
    settlementRuleQuery,
    showSettlement,
    showSettlementFields,
    userSelectOptions,
    users,
  };
}
