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

export interface CountryItem extends PersistedMasterDataItem {
  continent?: string;
  currencyCode?: string;
}

type CountryFormValues = {
  code: string;
  name: string;
  nameEn: string;
  continent: string;
  currencyCode: string;
};

const kind = MasterDataKind.MASTER_DATA_KIND_COUNTRY;

const mapCountry = (item: API.MasterDataItem): CountryItem => ({
  ...mapPersistedMasterDataItem(item),
  continent: item.attributes?.continent,
  currencyCode: item.attributes?.currencyCode,
});

export default function CountriesPanel() {
  const access = useAccess();
  // A 型全局主数据（master_data_items）：仅系统管理组织可写，与后端
  // RequireGlobalMasterDataWrite 同口径；非系统管理只读并提示由系统管理统一维护。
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
  } = useMasterDataAllCrud<CountryItem, API.MasterDataItem, CountryFormValues>({
    entityName: '国家',
    queryKey: ['master-data', 'countries'],
    fetchAll: (signal) =>
      masterDataServiceListAllItems(
        { kind },
        { signal, skipErrorHandler: true },
      ),
    mapItem: mapCountry,
    createItem: async (values) => {
      const res = await masterDataServiceCreateItem({
        kind,
        code: values.code.toUpperCase().trim(),
        name: values.name.trim(),
        nameEn: values.nameEn.trim(),
        source: 'manual',
        sortOrder: 100,
        attributes: {
          continent: values.continent,
          currencyCode: values.currencyCode.toUpperCase().trim(),
        },
      });
      if (!isWriteResponse(res, true)) return undefined;
      return { data: requireMasterDataResponse(res) };
    },
    updateItem: async (id, values, enabled, record) => {
      const res = await masterDataServiceUpdateItem(
        { id },
        {
          id: record.id,
          kind,
          name: values.name.trim(),
          nameEn: values.nameEn?.trim(),
          source: record.source,
          sortOrder: record.sortOrder,
          enabled,
          attributes: {
            continent: values.continent,
            currencyCode: values.currencyCode?.toUpperCase().trim(),
          },
        },
      );
      if (!isWriteResponse(res, true)) return undefined;
      return { data: requireMasterDataResponse(res) };
    },
  });

  return (
    <MasterDataTemplate<CountryItem, CountryFormValues>
      title="国家与地区管理"
      subtitle="维护全球国家/地区 ISO 二字码、所属大洲、官方货币及单证对应属性"
      icon={<GlobalOutlined />}
      codeLabel="ISO 二字码"
      items={data}
      loading={loading}
      error={error}
      errorTitle="国家与地区主数据加载失败"
      hasLoadedData={hasData}
      onRefresh={reload}
      searchPlaceholder="搜索国家代码(如 CN) / 国家中英文名称..."
      extraStats={[
        {
          label: '亚洲国家与地区',
          value: data.filter((c) => c.continent === '亚洲').length,
          color: '#1677ff',
        },
        {
          label: '欧美国家与地区',
          value: data.filter((c) =>
            ['欧洲', '北美洲'].includes(c.continent || ''),
          ).length,
          color: '#722ed1',
        },
        {
          label: '其他大洲与岛屿',
          value: data.filter(
            (c) => !['亚洲', '欧洲', '北美洲'].includes(c.continent || ''),
          ).length,
          color: '#13c2c2',
        },
      ]}
      filterOptions={[
        {
          key: 'continent',
          label: '大洲筛选',
          placeholder: '所属大洲',
          options: [
            { label: '全部大洲', value: 'all' },
            { label: '亚洲', value: '亚洲' },
            { label: '欧洲', value: '欧洲' },
            { label: '北美洲', value: '北美洲' },
            { label: '南美洲', value: '南美洲' },
            { label: '大洋洲', value: '大洋洲' },
            { label: '非洲', value: '非洲' },
          ],
          width: 130,
        },
      ]}
      extraColumns={[
        {
          title: '所属大洲',
          dataIndex: 'continent',
          key: 'continent',
          width: 110,
          render: (continent: string | undefined) =>
            continent || <span style={{ color: '#8c8c8c' }}>-</span>,
        },
        {
          title: '官方货币',
          dataIndex: 'currencyCode',
          key: 'currencyCode',
          width: 100,
          render: (currencyCode: string | undefined) =>
            currencyCode ? (
              <span style={{ fontFamily: 'monospace', color: '#595959' }}>
                {currencyCode}
              </span>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
      ]}
      formFields={[
        {
          name: 'code',
          label: 'ISO 二字码',
          span: 12,
          placeholder: '例如：CN、US、DE (2位字母代码)',
          required: true,
          disabledOnEdit: true,
          rules: [
            { required: true, message: '请输入ISO二字码' },
            {
              pattern: /^[A-Za-z]{2}$/,
              message: '请输入标准的2位字母ISO国家代码',
            },
          ],
        },
        {
          name: 'continent',
          label: '所属大洲',
          span: 12,
          type: 'select',
          required: true,
          initialValue: '亚洲',
          options: [
            { label: '亚洲', value: '亚洲' },
            { label: '欧洲', value: '欧洲' },
            { label: '北美洲', value: '北美洲' },
            { label: '南美洲', value: '南美洲' },
            { label: '大洋洲', value: '大洋洲' },
            { label: '非洲', value: '非洲' },
          ],
        },
        {
          name: 'name',
          label: '中文国名',
          span: 12,
          placeholder: '例如：中国、美国、德国',
          required: true,
        },
        {
          name: 'nameEn',
          label: '英文国名',
          span: 12,
          placeholder: '例如：China, United States, Germany',
          required: true,
        },
        {
          name: 'currencyCode',
          label: '主要结算货币',
          span: 12,
          placeholder: '例如：CNY, USD, EUR (3位货币代码)',
          required: true,
          initialValue: 'USD',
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
