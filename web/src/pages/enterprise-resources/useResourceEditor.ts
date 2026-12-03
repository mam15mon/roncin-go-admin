import type { ActionType } from '@ant-design/pro-components';
import type { FormInstance, UploadFile } from 'antd';
import { App, Form } from 'antd';
import React, { useCallback, useState } from 'react';
import { useLatestAsync } from '@/hooks/useLatestAsync';
import { getRequestErrorMessage } from '@/requestErrorConfig';
import {
  enterpriseResourceServiceCreateEnterpriseResource,
  enterpriseResourceServiceGetEnterpriseResourcePartnerPrefill,
  enterpriseResourceServiceUpdateEnterpriseResource,
} from '@/services/roncin/enterpriseResourceService';
import { isWriteResponse } from '@/utils/api';
import {
  type EditorValues,
  partyTypes,
  type ResourceTab,
} from './resourceConstants';
import { useCountryOptions } from './useCountryOptions';
import { useRegionOptions } from './useRegionOptions';
import {
  type CandidateOption,
  toPartnerOptions,
} from './useResourceCandidates';

export function useResourceEditor({
  active,
  form,
  actionRef,
  searchPartners,
  setEditorPartnerOptions,
}: {
  active: ResourceTab;
  form: FormInstance<EditorValues>;
  actionRef: React.RefObject<ActionType | undefined>;
  searchPartners: (keyword?: string) => void;
  setEditorPartnerOptions: React.Dispatch<
    React.SetStateAction<CandidateOption[]>
  >;
}) {
  const { message } = App.useApp();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<API.EnterpriseResource>();
  const [saving, setSaving] = useState(false);
  const [prefillingPartner, setPrefillingPartner] = useState(false);
  const partnerPrefill = useLatestAsync();
  const [imageFiles, setImageFiles] = useState<UploadFile[]>([]);
  const countryCode = Form.useWatch('countryCode', form);
  const provinceCode = Form.useWatch('provinceCode', form);
  const cityCode = Form.useWatch('cityCode', form);
  const { countryOptions, countryLoading, searchCountries } = useCountryOptions(
    {
      enabled: editorOpen && (active.type === 1 || partyTypes.has(active.type)),
      selectedCode: countryCode,
    },
  );
  const { provinceOptions, cityOptions, districtOptions, hasNoCities } =
    useRegionOptions({
      editorOpen,
      isAddressTab: active.type === 1,
      countryCode,
      provinceCode,
      cityCode,
    });

  const setEditorVisibility: React.Dispatch<React.SetStateAction<boolean>> = (
    next,
  ) => {
    const open = typeof next === 'function' ? next(editorOpen) : next;
    if (!open) {
      partnerPrefill.cancel();
      setPrefillingPartner(false);
    }
    setEditorOpen(open);
  };

  const openEditor = useCallback(
    (record?: API.EnterpriseResource, { duplicate = false } = {}) => {
      setEditing(duplicate ? undefined : record);
      setEditorPartnerOptions(toPartnerOptions(record?.partners ?? []));
      setImageFiles([]);
      form.resetFields();
      if (!record) {
        form.setFieldsValue({
          enabled: true,
          sortOrder: 0,
          countryCode: 'CN',
          partnerIds: [],
        });
      } else {
        const name = record.shortName ?? '';
        const suffix = ' - 副本';
        form.setFieldsValue({
          shortName: duplicate
            ? [...name].slice(0, 200 - suffix.length).join('') + suffix
            : name,
          enabled: Boolean(record.enabled),
          sortOrder: duplicate ? 0 : (record.sortOrder ?? 0),
          partnerIds: record.partnerIds ?? [],
          contactName: record.address?.contactName ?? record.party?.contactName,
          contactPhone:
            record.address?.contactPhone ?? record.party?.contactPhone,
          countryCode:
            record.address?.countryCode ?? record.party?.countryCode ?? 'CN',
          provinceCode: record.address?.provinceCode,
          cityCode: record.address?.cityCode,
          districtCode: record.address?.districtCode,
          addressDetail: record.address?.addressDetail,
          addressRemark: record.address?.remark,
          addressTypes: record.addressTypes,
          assigneeIds: record.assigneeIds,
          remarkType: record.remark?.remarkType,
          content: record.remark?.content,
          companyName: record.party?.companyName,
          businessCode: record.party?.businessCode,
          partyAddress: record.party?.address,
          email: record.party?.email,
          taxIdentifier: record.party?.taxIdentifier,
          aeoCode: record.party?.aeoCode,
          customDisplay: record.party?.customDisplay,
          displayContent: record.party?.displayContent,
          partyRemark: record.party?.remark,
        });
        searchPartners();
      }
      setEditorOpen(true);
    },
    [form, searchPartners, setEditorPartnerOptions],
  );

  const prefillFromPartner = async (
    partnerId: string,
    mode: 'fillEmpty' | 'overwrite',
  ) => {
    if (!editorOpen || (active.type !== 1 && !partyTypes.has(active.type))) {
      return;
    }
    const errorMessage = '获取关联企业资料失败';
    setPrefillingPartner(true);
    try {
      await partnerPrefill.run(
        ({ signal }) =>
          enterpriseResourceServiceGetEnterpriseResourcePartnerPrefill(
            { partnerId },
            { signal, skipErrorHandler: true },
          ),
        (response) => {
          setPrefillingPartner(false);
          if (!form.getFieldValue('partnerIds')?.includes(partnerId)) return;

          const partner = response?.data;
          if (!partner || response.success === false) {
            message.error(response?.message || errorMessage);
            return;
          }
          const address = partner.addressDetail || partner.registeredAddress;
          const common = {
            shortName: partner.legalName,
            countryCode: partner.countryCode || 'CN',
            contactName: partner.contactName,
            contactPhone: partner.contactPhone,
          };
          const fields =
            active.type === 1
              ? {
                  ...common,
                  provinceCode: partner.provinceCode,
                  cityCode: partner.cityCode,
                  districtCode: partner.districtCode,
                  addressDetail: address,
                }
              : {
                  ...common,
                  companyName: partner.legalName,
                  businessCode: partner.code,
                  partyAddress: address,
                  taxIdentifier: partner.unifiedSocialCreditCode,
                  email: partner.email,
                };
          const updates = Object.entries(fields).filter(([name, value]) => {
            if (!value?.trim()) return false;
            if (mode === 'overwrite') return true;
            const current = form.getFieldValue(name as keyof EditorValues);
            return (
              current == null ||
              (typeof current === 'string' && current.trim() === '')
            );
          });
          if (updates.length === 0) return;

          const nextValues: Partial<EditorValues> = Object.fromEntries(updates);
          if (
            active.type === 1 &&
            mode === 'overwrite' &&
            nextValues.countryCode !== 'CN'
          ) {
            nextValues.provinceCode = undefined;
            nextValues.cityCode = undefined;
            nextValues.districtCode = undefined;
          }
          form.setFieldsValue(nextValues);
          message.success(
            mode === 'fillEmpty'
              ? '已自动带入关联企业资料'
              : '已带入关联企业资料',
          );
        },
      );
    } catch (error) {
      setPrefillingPartner(false);
      message.error(getRequestErrorMessage(error, errorMessage));
    }
  };

  const toInput = (values: EditorValues): API.EnterpriseResourceInput => {
    const input: API.EnterpriseResourceInput = {
      resourceType: active.type,
      shortName: values.shortName.trim(),
      enabled: values.enabled,
      sortOrder: editing?.sortOrder ?? 0,
      partnerAssociations: { partnerIds: values.partnerIds ?? [] },
    };
    if (active.type === 1) {
      input.address = {
        contactName: values.contactName,
        contactPhone: values.contactPhone,
        countryCode: values.countryCode,
        provinceCode: values.provinceCode,
        cityCode: values.cityCode,
        districtCode: values.districtCode,
        addressDetail: values.addressDetail,
        remark: values.addressRemark,
      };
      input.addressTypes = { values: values.addressTypes ?? [] };
      input.assigneeIds = { values: values.assigneeIds ?? [] };
    } else if (active.type === 2) {
      input.remark = { remarkType: values.remarkType, content: values.content };
    } else if (partyTypes.has(active.type)) {
      input.party = {
        companyName: values.companyName,
        businessCode: values.businessCode,
        address: values.partyAddress,
        countryCode: values.countryCode,
        contactName: values.contactName,
        contactPhone: values.contactPhone,
        email: values.email,
        taxIdentifier: values.taxIdentifier,
        aeoCode: values.aeoCode,
        customDisplay: values.customDisplay,
        displayContent: values.displayContent,
        remark: values.partyRemark,
      };
    } else if (active.type === 3 && imageFiles[0]) {
      const file = imageFiles[0].originFileObj;
      input.image = {
        fileName: file?.name,
        mimeType: file?.type,
        fileSize: String(file?.size ?? 0),
        objectKey: imageFiles[0].response?.objectKey,
        checksum: imageFiles[0].response?.checksum,
      };
    }
    return input;
  };

  const saveResource = async (
    values: EditorValues,
  ): Promise<false | undefined> => {
    setSaving(true);
    try {
      const input = toInput(values);
      if (editing?.id) {
        const writeResponse1 =
          await enterpriseResourceServiceUpdateEnterpriseResource(
            { id: editing.id },
            { id: editing.id, resource: input },
          );
        if (!isWriteResponse(writeResponse1, true)) return false;
      } else {
        const writeResponse2 =
          await enterpriseResourceServiceCreateEnterpriseResource({
            resource: input,
          });
        if (!isWriteResponse(writeResponse2, true)) return false;
      }
      message.success(editing ? '资源已更新' : '资源已创建');
      setEditorVisibility(false);
      actionRef.current?.reload();
    } catch (error) {
      message.error(getRequestErrorMessage(error, '资源保存失败，请稍后重试'));
      return false;
    } finally {
      setSaving(false);
    }

    return undefined;
  };

  return {
    openEditor,
    modalProps: {
      active,
      form,
      open: editorOpen,
      setOpen: setEditorVisibility,
      editing,
      saving,
      onSave: saveResource,
      imageFiles,
      setImageFiles,
      onPrefillFromPartner: prefillFromPartner,
      prefillingPartner,
      provinceOptions,
      cityOptions,
      districtOptions,
      hasNoCities,
      countryOptions,
      countryLoading,
      searchCountries,
      countryCode,
      provinceCode,
      cityCode,
      message,
    },
  };
}
