import { App } from 'antd';
import {
  clearFormDraft,
  prepareFormDraftClear,
} from '@/components/layout/formDraft';
import { scrollToFirstFormError } from '@/components/ui';
import { PartnerRoleType } from '@/enums.generated';
import { splitRegionPath } from '@/features/master-data/administrative-regions';
import { history } from '@/router/history';
import {
  partnerServiceCreatePartner,
  partnerServiceUpdatePartner,
} from '@/services/roncin/partnerService';
import { getErrorMessage } from '@/utils/errorMessage';
import { paymentTermsFromForm } from './components/PaymentTermsFields';
import type { usePartnerDetailData } from './partner-detail-data';
import type { usePartnerDetailForm } from './partner-detail-form';

/** 识别 antd 表单校验失败异常（validateFields 抛出的 ValidateErrorEntity）。 */
function isFormValidationError(
  error: unknown,
): error is { errorFields: { name: (string | number)[]; errors: string[] }[] } {
  if (typeof error !== 'object' || error === null) return false;
  return Boolean((error as { errorFields?: unknown }).errorFields);
}

export function usePartnerDetailSave({
  details,
  form,
  expandSection,
}: {
  details: ReturnType<typeof usePartnerDetailData>;
  form: ReturnType<typeof usePartnerDetailForm>;
  expandSection: (key: string) => void;
}) {
  const { message } = App.useApp();
  const {
    baseCurrency,
    byCode,
    canReadSettlementRules,
    canSave,
    canSaveSettlement,
    canWriteSettlementRules,
    identity,
    isCreate,
    isForeign,
    isRegionTreeLoading,
    listUrl,
    partnerId,
    roleLabel,
    roleType,
    settlementRuleQuery,
  } = details;
  const {
    aliases,
    contacts,
    dirtyRef,
    draftKey,
    draftSession,
    editRevision,
    formRef,
    identityGenerationRef,
    initializedSettlementRef,
    setIsDirty,
    setSaving,
    setSectionErrors,
    snapshotRef,
  } = form;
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
          onExpandSection: expandSection,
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

  return handleSubmit;
}
