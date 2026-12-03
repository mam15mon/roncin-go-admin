import { Form } from 'antd';
import React from 'react';
import { formatDate } from '@/utils/format';
import AccountsSection from './components/AccountsSection';
import BasicInfoSection from './components/BasicInfoSection';
import ContactsSection from './components/ContactsSection';
import ContractsSection from './components/ContractsSection';
import LogsSection from './components/LogsSection';
import PresetsSection from './components/PresetsSection';
import RemarkSection from './components/RemarkSection';
import type { usePartnerDetailData } from './partner-detail-data';
import type { usePartnerDetailForm } from './partner-detail-form';
import { PartnerDetailSettlement } from './partner-detail-settlement';

export function PartnerDetailSections({
  details,
  form,
  activeCollapseKeys,
  toggleSection,
}: {
  details: ReturnType<typeof usePartnerDetailData>;
  form: ReturnType<typeof usePartnerDetailForm>;
  activeCollapseKeys: string[];
  toggleSection: (key: string, collapsed: boolean) => void;
}) {
  const {
    access,
    canOperate,
    canReadAccounts,
    canReadAudit,
    canReadContracts,
    canReadShippingPresets,
    isCreate,
    partner,
    partnerId,
    roleLabel,
    roleType,
    userSelectOptions,
    users,
  } = details;
  const {
    aliases,
    contacts,
    handleAddAlias,
    handleRemoveAlias,
    handleTianyanchaVerify,
    markDirty,
    newAliasInput,
    setAliases,
    setContacts,
    setNewAliasInput,
  } = form;
  const creatorAssignment = partner?.assignments?.find((a) => a.role === 1);
  const creatorUser = users.find((u) => u.id === creatorAssignment?.userId);
  const creatorName =
    creatorUser?.displayName || creatorUser?.username || '系统';
  const creatorMeta = partner?.createdAt
    ? `创建人: ${creatorName} | 创建时间: ${formatDate(partner.createdAt)}`
    : isCreate
      ? '创建人: 当前用户 (自动关联)'
      : undefined;

  return (
    <>
      {/* 注册档案身份，供人员必填规则监听。 */}
      <Form.Item name="roleTypes" noStyle />
      {/* 基础信息 */}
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

      <PartnerDetailSettlement
        details={details}
        collapsed={!activeCollapseKeys.includes('settlement')}
        onCollapseChange={(collapsed) => toggleSection('settlement', collapsed)}
      />

      {/* 账户信息（依赖已保存档案与读权限，新建模式不展示） */}
      {partnerId && canReadAccounts && (
        <AccountsSection
          key="accounts"
          collapsed={!activeCollapseKeys.includes('accounts')}
          onCollapseChange={(collapsed) => toggleSection('accounts', collapsed)}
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

      {/* 联系方式 */}
      <ContactsSection
        key="contacts"
        collapsed={!activeCollapseKeys.includes('contacts')}
        onCollapseChange={(collapsed) => toggleSection('contacts', collapsed)}
        contacts={contacts}
        onChange={(values) => {
          markDirty();
          setContacts(values);
        }}
      />

      {/* 常用信息（依赖已保存档案与读权限，新建模式不展示） */}
      {partnerId && canReadShippingPresets && (
        <PresetsSection
          key="presets"
          collapsed={!activeCollapseKeys.includes('presets')}
          onCollapseChange={(collapsed) => toggleSection('presets', collapsed)}
          partnerId={partnerId}
          roleLabel={roleLabel}
          canCreate={canOperate && access.canCreatePartnerShippingPresets}
          canUpdate={canOperate && access.canUpdatePartnerShippingPresets}
          canEditShared={canOperate && access.canUpdateEnterpriseResources}
        />
      )}

      {/* 合同管理（依赖已保存档案与读权限，新建模式不展示） */}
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

      {/* 备注 */}
      <RemarkSection
        key="remark"
        collapsed={!activeCollapseKeys.includes('remark')}
        onCollapseChange={(collapsed) => toggleSection('remark', collapsed)}
        roleLabel={roleLabel}
      />

      {/* 操作记录（依赖已保存档案与读权限） */}
      {partnerId && canReadAudit && (
        <LogsSection
          key="logs"
          collapsed={!activeCollapseKeys.includes('logs')}
          onCollapseChange={(collapsed) => toggleSection('logs', collapsed)}
          partnerId={partnerId}
          roleLabel={roleLabel}
        />
      )}
    </>
  );
}
