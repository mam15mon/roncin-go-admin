import { GlobalOutlined } from '@ant-design/icons';
import React from 'react';
import { useAccess } from '@/app/access';
import {
  MasterDataTemplate,
  useMasterDataAllCrud,
} from '@/components/ui/master-data-template';
import { MasterDataKind } from '@/enums.generated';
import {
  masterDataServiceCreateItem,
  masterDataServiceListAllItems,
  masterDataServiceUpdateItem,
} from '@/services/roncin/masterDataService';
import { isWriteResponse } from '@/utils/api';
import {
  mapPersistedMasterDataItem,
  type PersistedMasterDataItem,
  requireMasterDataResponse,
} from './masterDataMapper';

type ShippingAgentFormValues = {
  code: string;
  name: string;
  nameEn?: string;
  sortOrder: number;
};

const kind = MasterDataKind.MASTER_DATA_KIND_SHIPPING_AGENT;
const queryKey = ['master-data', 'shipping-agents'];

export default function ShippingAgentsPanel() {
  const access = useAccess();
  const canCreate = access.isSystemWorkspace && access.canCreateMasterDataItems;
  const canUpdate = access.isSystemWorkspace && access.canUpdateMasterDataItems;
  const {
    data,
    loading,
    error,
    hasData,
    reload,
    handleCreate,
    handleUpdate,
    handleToggleActive,
  } = useMasterDataAllCrud<
    PersistedMasterDataItem,
    API.MasterDataItem,
    ShippingAgentFormValues
  >({
    entityName: '船代',
    queryKey,
    fetchAll: (signal) =>
      masterDataServiceListAllItems(
        { kind },
        { signal, skipErrorHandler: true },
      ),
    mapItem: mapPersistedMasterDataItem,
    createItem: async (values) => {
      const response = await masterDataServiceCreateItem({
        kind,
        code: values.code.trim(),
        name: values.name.trim(),
        nameEn: values.nameEn?.trim() ?? '',
        source: 'manual',
        sortOrder: values.sortOrder,
      });
      if (!isWriteResponse(response, true)) return undefined;
      return { data: requireMasterDataResponse(response) };
    },
    updateItem: async (id, values, enabled, record) => {
      const response = await masterDataServiceUpdateItem(
        { id },
        {
          id,
          kind,
          name: values.name.trim(),
          nameEn: values.nameEn?.trim() ?? '',
          source: record.source,
          sortOrder: values.sortOrder,
          enabled,
        },
      );
      if (!isWriteResponse(response, true)) return undefined;
      return { data: requireMasterDataResponse(response) };
    },
  });

  return (
    <MasterDataTemplate<PersistedMasterDataItem, ShippingAgentFormValues>
      title="船代管理"
      subtitle="统一维护海运订单使用的船代名称、编码、排序与启用状态"
      icon={<GlobalOutlined />}
      codeLabel="船代编码"
      items={data}
      loading={loading}
      error={error}
      errorTitle="船代主数据加载失败"
      hasLoadedData={hasData}
      onRefresh={reload}
      searchPlaceholder="搜索船代编码 / 中文名称 / 英文名称..."
      extraColumns={[
        { title: '排序', dataIndex: 'sortOrder', key: 'sortOrder', width: 80 },
      ]}
      formFields={[
        {
          name: 'code',
          label: '船代编码',
          required: true,
          disabledOnEdit: true,
          placeholder: '请输入唯一船代编码',
        },
        { name: 'name', label: '中文名称', required: true },
        { name: 'nameEn', label: '英文名称' },
        {
          name: 'sortOrder',
          label: '排序',
          type: 'number',
          required: true,
          initialValue: 100,
        },
      ]}
      onCreate={canCreate ? handleCreate : undefined}
      onUpdate={canUpdate ? handleUpdate : undefined}
      onToggleActive={canUpdate ? handleToggleActive : undefined}
      notice={
        access.isSystemWorkspace ? undefined : '由系统管理员统一维护与共享'
      }
    />
  );
}
