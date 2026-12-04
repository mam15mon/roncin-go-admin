import type { ProFormInstance } from '@ant-design/pro-components';
import { ProFormSwitch, ProFormText } from '@ant-design/pro-components';
import { App, Typography } from 'antd';
import React, { useRef } from 'react';
import { GuardedModalForm, ProFormSearchableSelect } from '@/components/ui';
import { AdminOrganizationKind } from '@/enums.generated';
import { getCurrencyOptions } from '@/features/master-data/currencies';
import { adminServiceUpdateOrganization } from '@/services/roncin/adminService';
import { isWriteResponse } from '@/utils/api';
import CompanyEnglishNameField from './CompanyEnglishNameField';
import type { EditFormValues } from './types';

const { Text } = Typography;

type OrgEditModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingOrg: API.AdminOrganization | null;
  onSuccess: (updatedId?: string) => Promise<void>;
};

export default function OrgEditModal({
  open,
  onOpenChange,
  editingOrg,
  onSuccess,
}: OrgEditModalProps) {
  const { message } = App.useApp();
  const formRef = useRef<ProFormInstance | undefined>(undefined);
  const isSystemOrganization =
    editingOrg?.kind === AdminOrganizationKind.ORGANIZATION_KIND_SYSTEM;
  const isCompany =
    editingOrg?.kind === AdminOrganizationKind.ORGANIZATION_KIND_COMPANY;

  return (
    <GuardedModalForm<EditFormValues>
      guardIdentity={editingOrg?.id}
      title={`编辑组织：${editingOrg?.name ?? ''}`}
      open={open}
      formRef={formRef}
      initialValues={{
        name: editingOrg?.name,
        nameEn: editingOrg?.nameEn,
        enabled: isSystemOrganization || (editingOrg?.enabled ?? false),
        ...(isCompany && { baseCurrency: editingOrg?.baseCurrency }),
      }}
      modalProps={{
        destroyOnHidden: true,
        width: 520,
        onCancel: () => onOpenChange(false),
      }}
      onOpenChange={onOpenChange}
      onFinish={async (values) => {
        if (!editingOrg?.id) return false;
        try {
          const writeResponse1 = await adminServiceUpdateOrganization(
            { id: editingOrg.id },
            {
              id: editingOrg.id,
              name: values.name?.trim() ?? '',
              nameEn: isCompany ? (values.nameEn?.trim() ?? '') : undefined,
              enabled: isSystemOrganization || (values.enabled ?? false),
              ...(isCompany && {
                baseCurrency: values.baseCurrency?.trim().toUpperCase(),
              }),
            },
          );
          if (!isWriteResponse(writeResponse1, true)) return false;
          message.success('组织已成功更新');
          onOpenChange(false);
          await onSuccess(editingOrg.id);
          return true;
        } catch {
          message.error('更新组织失败，请重试');
          return false;
        }
      }}
    >
      <div style={{ marginBottom: 16 }}>
        <Text
          type="secondary"
          style={{ fontSize: 12, display: 'block', marginBottom: 4 }}
        >
          组织编码（不可变更）
        </Text>
        <Text strong style={{ fontFamily: 'monospace', fontSize: 14 }}>
          {editingOrg?.code}
        </Text>
      </div>
      <ProFormText
        name="name"
        label="组织名称"
        rules={[{ required: true, message: '请输入组织名称' }]}
      />
      {isCompany && <CompanyEnglishNameField />}
      <ProFormSwitch
        name="enabled"
        label="启用状态"
        disabled={isSystemOrganization}
        extra={
          isSystemOrganization
            ? '系统管理工作台不可停用'
            : '停用后该组织及其关联成员将无法进行业务操作'
        }
      />
      {isCompany && (
        <ProFormSearchableSelect
          name="baseCurrency"
          label="本币"
          placeholder="请选择组织本币"
          showSearch
          request={getCurrencyOptions}
          rules={[{ required: true, message: '请选择组织本币' }]}
          disabled={Boolean(editingOrg?.baseCurrency)}
          extra={
            editingOrg?.baseCurrency
              ? '组织本币已设定，锁定不可变更'
              : '请选择组织本币，设定后不可更改'
          }
        />
      )}
    </GuardedModalForm>
  );
}
