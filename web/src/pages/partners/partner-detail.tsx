import { CheckCircleOutlined } from '@ant-design/icons';
import type { ProFormInstance } from '@ant-design/pro-components';
import { PageContainer, ProForm } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Form,
  Result,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  captureFormDraftSession,
  clearFormDraft,
  getFormDraft,
  getFormDraftKey,
  getFormDraftScope,
  prepareFormDraftClear,
  saveFormDraft,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { useTabCloseGuard } from '@/components/layout/tabCloseGuard';
import {
  PageHeaderShell,
  StickyFooterBar,
  scrollToFirstFormError,
} from '@/components/ui';
import {
  PartnerBusinessType,
  PartnerCustomerType,
  PartnerRoleType,
} from '@/enums.generated';
import {
  splitRegionPath,
  toRegionPath,
  useAdministrativeRegionTree,
} from '@/features/master-data/administrative-regions';
import { formatPersonnelLabel } from '@/features/personnel';
import { history } from '@/router/history';
import { adminServiceListUsers } from '@/services/roncin/adminService';
import {
  partnerServiceCreatePartner,
  partnerServiceGetPartner,
  partnerServiceListPartnerAssignmentOptions,
  partnerServiceListPartnerSettlementRules,
  partnerServiceUpdatePartner,
} from '@/services/roncin/partnerService';
import { ensureListResponse, unwrapList } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount, formatDate } from '@/utils/format';
import AccountsSection from './components/AccountsSection';
import BasicInfoSection from './components/BasicInfoSection';
import type { ContactItem } from './components/ContactCardList';
import ContactsSection from './components/ContactsSection';
import {
  paymentTermsFromForm,
  paymentTermsToForm,
} from './components/PaymentTermsFields';
import { hasInvalidCreditCurrency } from './creditLimit';

/** 识别 antd 表单校验失败异常（validateFields 抛出的 ValidateErrorEntity）。 */
function isFormValidationError(
  error: unknown,
): error is { errorFields: { name: (string | number)[]; errors: string[] }[] } {
  if (typeof error !== 'object' || error === null) return false;
  return Boolean((error as { errorFields?: unknown }).errorFields);
}

import ContractsSection from './components/ContractsSection';
import LogsSection from './components/LogsSection';
import PartnerAnchorNav from './components/PartnerAnchorNav';
import PresetsSection from './components/PresetsSection';
import RemarkSection from './components/RemarkSection';
import SettlementSection from './components/SettlementSection';

const { Text } = Typography;

const PARTNER_ROLE_VIEWS = {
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

export default function PartnerDetailPage() {
  const { message } = App.useApp();
  const access = useAccess();
  const { initialState } = useInitialState();
  const baseCurrency =
    initialState?.currentUser?.currentOrganization?.baseCurrency;
  const params = useParams<{ id?: string }>();
  const location = useLocation();
  const formRef = useRef<ProFormInstance | undefined>(undefined);

  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Contacts state for ContactCardList
  const [contacts, setContacts] = useState<ContactItem[]>([]);

  // Aliases state
  const [aliases, setAliases] = useState<string[]>([]);
  const [newAliasInput, setNewAliasInput] = useState('');

  // 操作记录默认收起。
  const [activeCollapseKeys, setActiveCollapseKeys] = useState<string[]>([
    'basic',
    'settlement',
    'accounts',
    'contacts',
    'presets',
    'contracts',
    'remark',
  ]);
  // 表单导航分节错误统计
  const [sectionErrors, setSectionErrors] = useState<Record<string, number>>(
    {},
  );

  // 表单导航浮层折叠状态：展开时内容区按导航宽度与间隙预留右侧空间，避免遮挡控件
  const [navCollapsed, setNavCollapsed] = useState(true);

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
  const draftScope = getFormDraftScope(
    initialState?.currentUser?.id,
    initialState?.currentUser?.currentOrganization?.id,
  );
  const draftKey = getFormDraftKey(
    resolveTabKey(location.pathname),
    identity,
    draftScope,
  );
  const draftSession = useMemo(
    () => captureFormDraftSession(draftKey),
    [draftKey],
  );
  const restoredDraft = useMemo(
    () =>
      getFormDraft<{
        values: Record<string, unknown>;
        contacts: ContactItem[];
        aliases: string[];
        newAliasInput: string;
      }>(draftKey),
    [draftKey],
  );
  const restoredIdentity = useRef<string | undefined>(undefined);
  const editRevision = useRef(0);
  const dirtyRef = useRef(false);
  const identityGenerationRef = useRef(0);
  const initializedIdentityRef = useRef<string | undefined>(undefined);
  const initializedSettlementRef = useRef<string | undefined>(undefined);
  const tabKey = resolveTabKey(location.pathname);
  const markDirty = () => {
    dirtyRef.current = true;
    setIsDirty(true);
    editRevision.current += 1;
  };
  useTabCloseGuard({ tabKey, isDirty: () => dirtyRef.current, draftKey });
  useLayoutEffect(() => {
    restoredIdentity.current = undefined;
    identityGenerationRef.current += 1;
    dirtyRef.current = false;
    setIsDirty(false);
    setSaving(false);
    initializedIdentityRef.current = undefined;
    initializedSettlementRef.current = undefined;
    setContacts([]);
    setAliases([]);
    setNewAliasInput('');
    setSectionErrors({});
    return () => {
      identityGenerationRef.current += 1;
    };
  }, [identity]);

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

  // 创建模式（含非法路由）表单默认值：跟随当前地址重建；携带 legalName
  // 查询参数时预填公司抬头，参数移除或变化时按新地址重建，不残留上一条地址的预填。
  useEffect(() => {
    if (partnerId || restoredDraft) return;
    setContacts([]);
    setAliases([]);
    formRef.current?.resetFields();
    formRef.current?.setFieldsValue({
      isCasual: false,
      nature: roleLabel,
      roleTypes: [roleType],
      customerType: PartnerCustomerType.PARTNER_CUSTOMER_TYPE_DIRECT,
      customerTypes: [PartnerCustomerType.PARTNER_CUSTOMER_TYPE_DIRECT],
      developmentMethod: '自主开发',
      businessTypes: [PartnerBusinessType.PARTNER_BUSINESS_TYPE_SE],
      ...paymentTermsToForm(),
      legalName: prefillLegalName,
    });
  }, [partnerId, prefillLegalName, roleLabel, roleType]);

  // 档案与收款约定分别完成首次回填，规则重试不得覆盖已编辑的档案资料。
  useEffect(() => {
    if (
      !partnerId ||
      restoredDraft ||
      initializedIdentityRef.current === identity ||
      dirtyRef.current
    )
      return;
    const p = partnerDetailQuery.data;
    if (!p) return;
    initializedIdentityRef.current = identity;

    const profile = p.profile || {};
    const assignments = p.assignments || [];

    const findAssignment = (role: number, index = 0) => {
      const item = assignments
        .filter((assignment) => assignment.role === role)
        .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))[
        index
      ];
      return { userId: item?.userId };
    };

    // Aliases
    const loadedAliases = (p.aliases || [])
      .map((a) => a.aliasName || '')
      .filter(Boolean);
    setAliases(loadedAliases);

    // Contacts
    const loadedContacts: ContactItem[] = (p.contacts || []).map((c) => ({
      id: c.id,
      name: c.name || '',
      phone: c.phone,
      email: c.email,
      note: c.note,
      isPrimary: c.isPrimary,
    }));
    setContacts(loadedContacts);

    formRef.current?.setFieldsValue({
      code: p.code,
      legalName: p.legalName,
      unifiedSocialCreditCode: isForeign
        ? undefined
        : p.unifiedSocialCreditCode,
      isCasual: p.isCasual ?? false,
      regionCodes: toRegionPath(profile),
      addressDetail: profile.addressDetail || p.registeredAddress,
      nameEn: profile.nameEn || (isForeign ? p.legalName : undefined),
      addressEn:
        profile.addressEn || (isForeign ? p.registeredAddress : undefined),
      nature: profile.nature || roleLabel,
      roleTypes:
        (p.roles ?? []).filter((r) => r.enabled).map((r) => r.type as number)
          .length > 0
          ? (p.roles ?? [])
              .filter((r) => r.enabled)
              .map((r) => r.type as number)
          : [roleType],
      customerType:
        profile.customerTypes?.[0] ||
        PartnerCustomerType.PARTNER_CUSTOMER_TYPE_DIRECT,
      customerTypes: profile.customerTypes || [1],
      developmentMethod: profile.developmentMethod || '自主开发',
      businessTypes: profile.businessTypes || [1],
      remark: profile.remark,

      // 责任人员只选择人员，归属公司由服务端固定为档案所属公司。
      assignCreatorUser: findAssignment(1).userId,
      assignOperatorUser: findAssignment(2).userId,
      assignSalesUser: findAssignment(3).userId,
      assignServiceUser: findAssignment(4).userId,
      assignFinanceUser: findAssignment(5).userId,
      assignCommercialUser: findAssignment(6).userId,
      assignContactUser: findAssignment(7).userId,
      assignContact2User: findAssignment(7, 1).userId,
      assignDocUser: findAssignment(8).userId,
    });
  }, [
    identity,
    partnerId,
    partnerDetailQuery.data,
    roleType,
    roleLabel,
    isForeign,
  ]);

  useEffect(() => {
    if (
      !partnerId ||
      restoredDraft ||
      !canReadSettlementRules ||
      !settlementRuleQuery.isSuccess ||
      settlementRuleQuery.isFetching ||
      initializedSettlementRef.current === identity
    )
      return;
    formRef.current?.setFieldsValue(
      paymentTermsToForm(settlementRuleQuery.data, baseCurrency),
    );
    initializedSettlementRef.current = identity;
  }, [
    partnerId,
    identity,
    canReadSettlementRules,
    settlementRuleQuery.isSuccess,
    settlementRuleQuery.isFetching,
    settlementRuleQuery.data,
    baseCurrency,
  ]);

  useEffect(() => {
    if (
      !restoredDraft ||
      restoredIdentity.current === identity ||
      !formRef.current
    )
      return;
    restoredIdentity.current = identity;
    formRef.current.setFieldsValue(restoredDraft.values);
    setContacts(restoredDraft.contacts);
    setAliases(restoredDraft.aliases);
    setNewAliasInput(restoredDraft.newAliasInput);
    initializedIdentityRef.current = identity;
    initializedSettlementRef.current = identity;
    dirtyRef.current = true;
    setIsDirty(true);
  });

  const snapshotRef = useMemo<{ current: () => void }>(
    () => ({ current: () => undefined }),
    [draftKey],
  );
  snapshotRef.current = () => {
    if (!dirtyRef.current || !formRef.current) return;
    saveFormDraft(
      draftKey,
      {
        values: formRef.current.getFieldsValue(true),
        contacts,
        aliases,
        newAliasInput,
      },
      draftSession,
    );
  };
  useLayoutEffect(() => {
    snapshotRef.current();
  });
  useLayoutEffect(() => () => snapshotRef.current(), [snapshotRef]);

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

  // Tianyancha Verify
  const handleTianyanchaVerify = () => {
    const legalName = formRef.current?.getFieldValue('legalName');
    if (!legalName?.trim()) {
      message.warning('请先填写公司抬头再进行校验');
      return;
    }
    const targetUrl = `https://www.tianyancha.com/nsearch?key=${encodeURIComponent(
      legalName.trim(),
    )}`;
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  // Alias add/remove
  const handleAddAlias = () => {
    if (!newAliasInput.trim()) return;
    if (aliases.includes(newAliasInput.trim())) {
      message.warning('该别名已存在');
      return;
    }
    markDirty();
    setAliases([...aliases, newAliasInput.trim()]);
    setNewAliasInput('');
  };

  const handleRemoveAlias = (tagToRemove: string) => {
    markDirty();
    setAliases(aliases.filter((t) => t !== tagToRemove));
  };

  // Submit Handler (Atomic Save)
  const handleSubmit = async (): Promise<false | undefined> => {
    const submittedGeneration = identityGenerationRef.current;
    const submittedRevision = editRevision.current;
    if (!canSave) {
      message.error(isCreate ? '暂无创建权限' : '暂无编辑权限');
      return;
    }

    if (
      !isCreate &&
      canReadSettlementRules &&
      canWriteSettlementRules &&
      (!settlementRuleQuery.isSuccess ||
        settlementRuleQuery.isFetching ||
        initializedSettlementRef.current !== identity)
    ) {
      message.error('收款约定尚未成功加载，请重试后保存');
      return false;
    }

    try {
      const values = await formRef.current?.validateFields();
      if (!values || submittedGeneration !== identityGenerationRef.current)
        return;

      if (!isForeign && isRegionTreeLoading && values.regionCodes?.length) {
        message.warning('行政区划数据正在加载，请稍后再保存');
        return false;
      }

      setSaving(true);
      snapshotRef.current();
      const clearSubmittedDraft = prepareFormDraftClear(draftKey, draftSession);

      const { provinceCode, cityCode, districtCode } = splitRegionPath(
        values.regionCodes,
        byCode,
      );

      const isSupplier =
        roleType === PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER;
      const effectiveAddress = isForeign
        ? values.addressEn?.trim()
        : values.addressDetail?.trim();

      const profile: API.PartnerProfile = {
        nameEn: isForeign
          ? values.nameEn?.trim() || values.legalName.trim()
          : values.nameEn?.trim(),
        addressEn: values.addressEn?.trim(),
        provinceCode: isForeign ? '' : provinceCode,
        cityCode: isForeign ? '' : cityCode,
        districtCode: isForeign ? '' : districtCode,
        addressDetail: effectiveAddress,
        nature: values.nature || roleLabel,
        developmentMethod: values.developmentMethod,
        customerTypes:
          isForeign || isSupplier
            ? []
            : values.customerType !== undefined && values.customerType !== null
              ? [Number(values.customerType)]
              : values.customerTypes || [1],
        businessTypes: values.businessTypes || [1],
        remark: values.remark?.trim(),
      };

      const assignments: API.PartnerAssignmentInput[] = [];
      const seenAssignments = new Set<string>();

      const addAssignment = (role: number, userField: string) => {
        const userId = values[userField];
        if (!userId) return;
        const key = `${role}:${userId}`;
        if (!seenAssignments.has(key)) {
          seenAssignments.add(key);
          assignments.push({ role, userId });
        }
      };

      // 注意：Creator (role: 1) 由服务端从会话自动记录，API 显式传入会触发 ErrPartnerInvalidArgument
      addAssignment(2, 'assignOperatorUser');
      addAssignment(3, 'assignSalesUser');
      addAssignment(4, 'assignServiceUser');
      addAssignment(5, 'assignFinanceUser');
      addAssignment(6, 'assignCommercialUser');
      addAssignment(7, 'assignContactUser');
      addAssignment(7, 'assignContact2User'); // 内部联系人2同为 role: 7
      addAssignment(8, 'assignDocUser');

      const contactInputs: API.PartnerContactInput[] = contacts.map((c) => ({
        name: c.name,
        phone: c.phone,
        email: c.email,
        note: c.note,
        isPrimary: c.isPrimary,
      }));

      const aliasInputs: API.PartnerAliasInput[] = aliases.map(
        (aliasName, idx) => ({
          aliasName,
          sortOrder: idx,
        }),
      );

      const settlementRuleInput = canSaveSettlement
        ? paymentTermsFromForm(values, baseCurrency)
        : undefined;

      const selectedRoleTypes: number[] = values.roleTypes || [roleType];
      const roleInputs: API.PartnerRoleInput[] = selectedRoleTypes.map(
        (type) => ({
          type,
          enabled: true,
          settlementRule:
            canSaveSettlement &&
            type === PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER
              ? settlementRuleInput
              : undefined,
        }),
      );

      if (partnerId) {
        const profileUpdate: API.PartnerProfileUpdate = {
          nameEn: isForeign ? undefined : (profile.nameEn ?? ''),
          addressEn: profile.addressEn,
          domesticAddress: isForeign
            ? undefined
            : {
                provinceCode,
                cityCode,
                districtCode,
                addressDetail: effectiveAddress,
              },
          customerTypes:
            isForeign || isSupplier
              ? undefined
              : { values: profile.customerTypes },
          developmentMethod: profile.developmentMethod,
          businessTypes: profile.businessTypes,
          remark: profile.remark,
        };
        const updateRes = await partnerServiceUpdatePartner(
          { id: partnerId },
          {
            id: partnerId,
            code: values.code?.trim() ?? '',
            legalName: values.legalName.trim(),
            unifiedSocialCreditCode: isForeign
              ? undefined
              : (values.unifiedSocialCreditCode?.trim() ?? ''),
            registeredAddress: isForeign ? undefined : (effectiveAddress ?? ''),
            isCasual: Boolean(values.isCasual),
            customerSettlementRule: settlementRuleInput,
            profile: profileUpdate,
            assignments,
            contacts: contactInputs,
            aliases: aliasInputs,
          },
        );
        if (updateRes?.data?.id && updateRes.success !== false)
          clearSubmittedDraft();
        if (submittedGeneration !== identityGenerationRef.current) return;
        if (!updateRes) return;
        if (!updateRes.data?.id || updateRes.success === false)
          throw new Error('保存失败，请重试');
        if (submittedRevision !== editRevision.current) {
          message.success('已保存提交内容，后续修改仍保留在当前页面');
          return;
        }
        dirtyRef.current = false;
        setIsDirty(false);
        clearFormDraft(draftKey, draftSession);
        message.success(`${roleLabel}档案已成功更新`);
      } else {
        const createRes = await partnerServiceCreatePartner({
          code: values.code?.trim() || '',
          legalName: values.legalName.trim(),
          unifiedSocialCreditCode: isForeign
            ? undefined
            : values.unifiedSocialCreditCode?.trim(),
          registeredAddress: effectiveAddress,
          isCasual: Boolean(values.isCasual),
          roles: roleInputs,
          profile,
          assignments,
          contacts: contactInputs,
          aliases: aliasInputs,
        });
        if (createRes?.data?.id && createRes.success !== false)
          clearSubmittedDraft();
        if (submittedGeneration !== identityGenerationRef.current) return;
        if (!createRes) return;
        if (!createRes.data?.id || createRes.success === false)
          throw new Error('保存失败，请重试');
        if (submittedRevision !== editRevision.current) {
          message.success('已保存提交内容，后续修改仍保留在当前页面');
          return;
        }
        dirtyRef.current = false;
        setIsDirty(false);
        clearFormDraft(draftKey, draftSession);
        message.success(`${roleLabel}档案已成功创建`);
        history.push(`${listUrl}/${createRes.data.id}`);
        return;
      }

      history.push(listUrl);
    } catch (err) {
      if (submittedGeneration !== identityGenerationRef.current) return;
      if (isFormValidationError(err)) {
        const res = scrollToFirstFormError({
          errorFields: err.errorFields,
          onExpandSection: (sectionKey) => {
            setActiveCollapseKeys((prev) =>
              Array.from(new Set([...prev, sectionKey])),
            );
          },
          notify: (msg) => message.warning(msg),
        });
        setSectionErrors(res.errorsBySection);
      } else {
        message.error(getErrorMessage(err, '保存失败，请重试'));
      }
    } finally {
      if (submittedGeneration === identityGenerationRef.current)
        setSaving(false);
    }

    return undefined;
  };

  const displayTitle = partner?.legalName
    ? partner.legalName
    : isCreate
      ? `新建${roleLabel}`
      : `${roleLabel}详情`;
  const roleTag = <Tag color={roleColor}>{roleLabel}</Tag>;
  const currentRole = partner?.roles?.find((role) => role.type === roleType);
  const isBlacklisted =
    currentRole?.blacklisted ||
    (partner && 'blacklisted' in partner && partner.blacklisted === true);
  const otherEnabledRoles = Object.values(PARTNER_ROLE_VIEWS).filter(
    (roleView) =>
      roleView.roleType !== roleType &&
      partner?.roles?.some(
        (role) => role.type === roleView.roleType && role.enabled,
      ),
  );

  const visibleSectionKeys = [
    'basic',
    ...(showSettlementFields ? ['settlement'] : []),
    ...(partnerId && canReadAccounts ? ['accounts'] : []),
    'contacts',
    ...(partnerId && canReadShippingPresets ? ['presets'] : []),
    ...(partnerId && canReadContracts ? ['contracts'] : []),
    'remark',
    ...(partnerId && canReadAudit ? ['logs'] : []),
  ];
  const allSectionsExpanded = visibleSectionKeys.every((key) =>
    activeCollapseKeys.includes(key),
  );

  const toggleSection = (key: string, collapsed: boolean) => {
    setActiveCollapseKeys((prev) =>
      collapsed
        ? prev.filter((k) => k !== key)
        : prev.includes(key)
          ? prev
          : [...prev, key],
    );
  };

  const creatorAssignment = partner?.assignments?.find((a) => a.role === 1);
  const creatorUser = users.find((u) => u.id === creatorAssignment?.userId);
  const creatorName =
    creatorUser?.displayName || creatorUser?.username || '系统';
  const creatorMeta = partner?.createdAt
    ? `创建人: ${creatorName} | 创建时间: ${formatDate(partner.createdAt)}`
    : isCreate
      ? '创建人: 当前用户 (自动关联)'
      : undefined;

  if (isInvalidId) {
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
        <div style={{ padding: 48, textAlign: 'center' }}>
          <Spin description="无效的档案标识，正在返回列表..." />
        </div>
      </PageContainer>
    );
  }

  if (partnerId && !partner) {
    return (
      <PageContainer title={false} breadcrumbRender={false}>
        <PageHeaderShell
          title={`${roleLabel}详情`}
          onBack={() => history.push(listUrl)}
          tags={roleTag}
        />
        {loading ? (
          <Spin description="正在加载档案详情..." />
        ) : (
          <Result
            status="error"
            title="加载档案详情失败"
            subTitle="请重试加载档案，已填写的信息不会被清除。"
            extra={
              <Button
                type="primary"
                loading={partnerDetailQuery.isFetching}
                onClick={() => void partnerDetailQuery.refetch()}
              >
                重试
              </Button>
            }
          />
        )}
      </PageContainer>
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
      {/* 1. Page Header Shell */}
      <PageHeaderShell
        title={displayTitle}
        onBack={() => history.push(listUrl)}
        breadcrumbs={[{ label: `${roleLabel}管理`, href: listUrl }]}
        tags={
          <Space size={6} wrap>
            {roleTag}
            {partner?.code && (
              <Tag variant="filled" style={{ fontFamily: 'monospace' }}>
                {partner.code}
              </Tag>
            )}
            {partner?.isCasual && (
              <Tag color="warning">{isCustomer ? '散客' : '单次合作'}</Tag>
            )}
            {partner && (
              <Tag color={partner.enabled ? 'success' : 'default'}>
                {partner.enabled ? '正常启用' : '已停用'}
              </Tag>
            )}
            {isBlacklisted && <Tag color="error">黑名单</Tag>}
            {otherEnabledRoles.map(({ roleType, roleLabel }) => (
              <Tag key={roleType} color="default">
                兼{roleLabel}
              </Tag>
            ))}
          </Space>
        }
        extra={
          <Button
            size="small"
            onClick={() =>
              setActiveCollapseKeys(
                allSectionsExpanded ? ['basic'] : visibleSectionKeys,
              )
            }
          >
            {allSectionsExpanded ? '全部收起' : '全部展开'}
          </Button>
        }
      />

      {/* 2. Main Container */}
      <Spin spinning={loading}>
        <ProForm
          key={identity}
          formRef={formRef}
          onValuesChange={() => {
            markDirty();
            snapshotRef.current();
          }}
          submitter={false}
          disabled={!canOperate}
          layout="horizontal"
          style={{
            paddingRight: navCollapsed
              ? 'calc(var(--roncin-form-navigator-collapsed-width) + var(--roncin-form-navigator-content-gap))'
              : 'calc(var(--roncin-form-navigator-width) + var(--roncin-form-navigator-content-gap))',
            transition: 'padding-right 0.25s ease',
          }}
        >
          {/* 注册档案身份，供人员必填规则监听。 */}
          <Form.Item name="roleTypes" noStyle />
          {/* Section 1: 基础信息 */}
          <BasicInfoSection
            collapsed={!activeCollapseKeys.includes('basic')}
            onCollapseChange={(collapsed) => toggleSection('basic', collapsed)}
            roleLabel={roleLabel}
            roleType={roleType}
            userSelectOptions={userSelectOptions}
            aliases={aliases}
            onAliasesChange={(values) => {
              markDirty();
              setAliases(values);
            }}
            newAliasInput={newAliasInput}
            setNewAliasInput={(value) => {
              markDirty();
              setNewAliasInput(value);
            }}
            onAddAlias={handleAddAlias}
            onRemoveAlias={handleRemoveAlias}
            onTianyanchaVerify={handleTianyanchaVerify}
            creatorMeta={creatorMeta}
          />

          {/* Section 2: 收款约定 */}
          {showSettlement && (
            <>
              {!isCreate && settlementRuleQuery.isError && (
                <Alert
                  type="error"
                  showIcon
                  style={{ marginBottom: 12 }}
                  title={
                    canWriteSettlementRules
                      ? '收款约定加载失败，原资料和输入已保留，请重试后保存'
                      : '收款约定加载失败，可重试查看；普通档案资料仍可保存'
                  }
                  action={
                    <Button
                      loading={settlementRuleQuery.isFetching}
                      onClick={() => void settlementRuleQuery.refetch()}
                    >
                      重新加载收款约定
                    </Button>
                  }
                />
              )}
              {hasInvalidCreditCurrency(
                settlementRuleQuery.data,
                baseCurrency,
              ) && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 12 }}
                  title={`原信用额度为 ${formatAmount(Number(settlementRuleQuery.data?.creditLimitMinor) / 100)} ${settlementRuleQuery.data?.creditCurrency || '币种缺失'}，${canSaveSettlement ? `请重新填写 ${baseCurrency || '公司本币'} 额度` : '请由有收款约定编辑权限的人员维护'}`}
                />
              )}
              {showSettlementFields && (
                <SettlementSection
                  collapsed={!activeCollapseKeys.includes('settlement')}
                  onCollapseChange={(collapsed) =>
                    toggleSection('settlement', collapsed)
                  }
                  baseCurrency={baseCurrency}
                  disabled={!canSaveSettlement}
                  requireCreditLimit={
                    canSaveSettlement &&
                    hasInvalidCreditCurrency(
                      settlementRuleQuery.data,
                      baseCurrency,
                    )
                  }
                />
              )}
            </>
          )}

          {/* Section 3: 账户信息（依赖已保存档案与读权限，新建模式不展示） */}
          {partnerId && canReadAccounts && (
            <AccountsSection
              key="accounts"
              collapsed={!activeCollapseKeys.includes('accounts')}
              onCollapseChange={(collapsed) =>
                toggleSection('accounts', collapsed)
              }
              partner={partner}
              canRead={canReadAccounts}
              canCreate={
                canOperate &&
                (access.canCreatePartnerAccounts || access.canManagePartners)
              }
              canUpdate={
                canOperate &&
                (access.canUpdatePartnerAccounts || access.canManagePartners)
              }
            />
          )}

          {/* Section 4: 联系方式 */}
          <ContactsSection
            key="contacts"
            collapsed={!activeCollapseKeys.includes('contacts')}
            onCollapseChange={(collapsed) =>
              toggleSection('contacts', collapsed)
            }
            contacts={contacts}
            onChange={(values) => {
              markDirty();
              setContacts(values);
            }}
          />

          {/* Section 5: 常用信息 (Shipping Presets，依赖已保存档案与读权限，新建模式不展示) */}
          {partnerId && canReadShippingPresets && (
            <PresetsSection
              key="presets"
              collapsed={!activeCollapseKeys.includes('presets')}
              onCollapseChange={(collapsed) =>
                toggleSection('presets', collapsed)
              }
              partnerId={partnerId}
              roleLabel={roleLabel}
              canCreate={canOperate && access.canCreatePartnerShippingPresets}
              canUpdate={canOperate && access.canUpdatePartnerShippingPresets}
              canEditShared={canOperate && access.canUpdateEnterpriseResources}
            />
          )}

          {/* Section 6: 合同管理（依赖已保存档案与读权限，新建模式不展示） */}
          {partnerId && canReadContracts && (
            <ContractsSection
              key="contracts"
              collapsed={!activeCollapseKeys.includes('contracts')}
              onCollapseChange={(collapsed) =>
                toggleSection('contracts', collapsed)
              }
              partnerId={partnerId}
              roleLabel={roleLabel}
              canCreate={
                canOperate &&
                (access.canCreatePartnerContracts || access.canManagePartners)
              }
              canUpdate={
                canOperate &&
                (access.canUpdatePartnerContracts || access.canManagePartners)
              }
            />
          )}

          {/* Section 7: 备注 */}
          <RemarkSection
            key="remark"
            collapsed={!activeCollapseKeys.includes('remark')}
            onCollapseChange={(collapsed) => toggleSection('remark', collapsed)}
            roleLabel={roleLabel}
          />

          {/* Section 8: 操作记录（依赖已保存档案与读权限） */}
          {partnerId && canReadAudit && (
            <LogsSection
              key="logs"
              collapsed={!activeCollapseKeys.includes('logs')}
              onCollapseChange={(collapsed) => toggleSection('logs', collapsed)}
              partnerId={partnerId}
              roleLabel={roleLabel}
            />
          )}
        </ProForm>
      </Spin>

      {/* 3. Sticky Footer Action Bar */}
      <StickyFooterBar
        info={
          <Space size={12} wrap>
            <Text type="secondary" style={{ fontSize: 13 }}>
              当前档案：
              <Text strong style={{ color: 'rgba(0, 0, 0, 0.88)' }}>
                {isCreate ? `${roleLabel}新建` : displayTitle}
              </Text>
            </Text>
            {isDirty && (
              <Text
                role="status"
                style={{
                  color: '#854d0e',
                  fontSize: 12,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: '#d97706',
                  }}
                />
                有未保存更改
              </Text>
            )}
          </Space>
        }
      >
        <Button onClick={() => history.push(listUrl)} disabled={saving}>
          取消
        </Button>
        {canSave && (
          <Button
            type="primary"
            onClick={handleSubmit}
            loading={saving}
            icon={<CheckCircleOutlined />}
            style={{ minWidth: 120 }}
          >
            {saving ? '保存中...' : `保存${roleLabel}档案`}
          </Button>
        )}
      </StickyFooterBar>

      {/* 4. 楼层大纲与错误定位导航 */}
      {!loading && (
        <PartnerAnchorNav
          sectionErrors={sectionErrors}
          partnerId={partnerId}
          showSettlement={showSettlement}
          canReadAccounts={canReadAccounts}
          canReadShippingPresets={canReadShippingPresets}
          canReadContracts={canReadContracts}
          canReadAudit={canReadAudit}
          roleLabel={roleLabel}
          onActiveCollapseKeysChange={setActiveCollapseKeys}
          onCollapsedChange={setNavCollapsed}
        />
      )}
    </PageContainer>
  );
}
