import type { ProFormInstance } from '@ant-design/pro-components';
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  captureFormDraftSession,
  getFormDraft,
  getFormDraftKey,
  getFormDraftScope,
  saveFormDraft,
} from '@/components/layout/formDraft';
import { resolveTabKey } from '@/components/layout/routeUtils';
import { useTabCloseGuard } from '@/components/layout/tabCloseGuard';
import { PartnerBusinessType, PartnerCustomerType } from '@/enums.generated';
import { toRegionPath } from '@/features/master-data/administrative-regions';
import type { ContactItem } from './components/ContactCardList';
import { paymentTermsToForm } from './components/PaymentTermsFields';
import type { usePartnerDetailData } from './partner-detail-data';

export function usePartnerDetailForm({
  baseCurrency,
  canReadSettlementRules,
  identity,
  initialState,
  isForeign,
  message,
  partnerDetailQuery,
  partnerId,
  pathname,
  prefillLegalName,
  roleLabel,
  roleType,
  settlementRuleQuery,
}: ReturnType<typeof usePartnerDetailData>) {
  const formRef = useRef<ProFormInstance | undefined>(undefined);

  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // 联系人编辑状态。
  const [contacts, setContacts] = useState<ContactItem[]>([]);

  // 别名编辑状态。
  const [aliases, setAliases] = useState<string[]>([]);
  const [newAliasInput, setNewAliasInput] = useState('');
  // 表单导航分节错误统计
  const [sectionErrors, setSectionErrors] = useState<Record<string, number>>(
    {},
  );

  const draftScope = getFormDraftScope(
    initialState?.currentUser?.id,
    initialState?.currentUser?.currentOrganization?.id,
  );
  const draftKey = getFormDraftKey(
    resolveTabKey(pathname),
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
  const tabKey = resolveTabKey(pathname);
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

    // 别名
    const loadedAliases = (p.aliases || [])
      .map((a) => a.aliasName || '')
      .filter(Boolean);
    setAliases(loadedAliases);

    // 联系人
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

  // 按公司抬头打开天眼查。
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

  // 添加或移除档案别名。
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

  return {
    aliases,
    contacts,
    dirtyRef,
    draftKey,
    draftSession,
    editRevision,
    formRef,
    handleAddAlias,
    handleRemoveAlias,
    handleTianyanchaVerify,
    identityGenerationRef,
    initializedSettlementRef,
    isDirty,
    markDirty,
    newAliasInput,
    saving,
    sectionErrors,
    setAliases,
    setContacts,
    setIsDirty,
    setNewAliasInput,
    setSaving,
    setSectionErrors,
    snapshotRef,
  };
}
