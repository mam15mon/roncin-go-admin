import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  SendOutlined,
} from '@ant-design/icons';
import React from 'react';
import { useAccess } from '@/app/access';
import {
  type MasterDataListQuery,
  MasterDataTemplate,
  useMasterDataCrud,
} from '@/components/ui/master-data-template';
import {
  masterDataServiceCreateAirport,
  masterDataServiceListAirports,
  masterDataServiceUpdateAirport,
} from '@/services/roncin/masterDataService';
import {
  mapPersistedMasterDataFields,
  type PersistedMasterDataItem,
} from './masterDataMapper';

export interface AirportItem extends PersistedMasterDataItem {
  nameEn: string;
  icaoCode: string;
  cityName: string;
  cityNameEn?: string;
  countryCode: string;
  countryName?: string;
}

interface AirportFormValues {
  code: string;
  name: string;
  nameEn: string;
  icaoCode?: string;
  cityName: string;
  cityNameEn?: string;
  countryCode: string;
}

export const mapAirport = (item: API.Airport): AirportItem => {
  if (!item.iataCode || !item.nameEn || !item.countryCode) {
    throw new Error('机场响应缺少必填字段');
  }
  return {
    ...mapPersistedMasterDataFields(item, '机场'),
    code: item.iataCode,
    icaoCode: item.icaoCode ?? '',
    name: item.nameZh ?? '',
    nameEn: item.nameEn,
    cityName: item.cityNameZh ?? '',
    cityNameEn: item.cityNameEn,
    countryCode: item.countryCode,
  };
};

const codeTextStyle = {
  fontFamily: 'monospace',
  fontWeight: 500,
  color: '#434343',
};

export default function AirportsPanel() {
  const access = useAccess();
  // 公共目录由系统管理工作台统一维护。
  const canCreate =
    access.isSystemWorkspace && access.canCreateMasterDataAirports;
  const canUpdate =
    access.isSystemWorkspace && access.canUpdateMasterDataAirports;
  const fetchAirports = React.useCallback(
    (query: MasterDataListQuery) => masterDataServiceListAirports(query),
    [],
  );
  const {
    data,
    loading,
    error,
    hasData,
    total,
    activeTotal,
    disabledTotal,
    query,
    setQuery,
    reload,
    handleCreate,
    handleUpdate,
    handleToggleActive,
  } = useMasterDataCrud<AirportItem, API.Airport, AirportFormValues>({
    entityName: '机场',
    fetchList: fetchAirports,
    mapItem: mapAirport,
    createItem: (values) =>
      masterDataServiceCreateAirport({
        iataCode: values.code.toUpperCase().trim(),
        nameZh: values.name.trim(),
        nameEn: values.nameEn.trim(),
        icaoCode: values.icaoCode?.toUpperCase().trim() || undefined,
        cityNameZh: values.cityName.trim(),
        cityNameEn: values.cityNameEn?.trim() || undefined,
        countryCode: values.countryCode.toUpperCase().trim(),
        sortOrder: 100,
      }),
    updateItem: (id, values, enabled, record) =>
      masterDataServiceUpdateAirport(
        { id },
        {
          id,
          nameZh: values.name.trim(),
          nameEn: values.nameEn.trim(),
          icaoCode: values.icaoCode?.toUpperCase().trim() || undefined,
          cityNameZh: values.cityName.trim(),
          cityNameEn: values.cityNameEn?.trim() || undefined,
          countryCode: values.countryCode.toUpperCase().trim(),
          sortOrder: record.sortOrder,
          enabled,
        },
      ),
  });

  return (
    <MasterDataTemplate<AirportItem, AirportFormValues>
      title="空运机场管理"
      subtitle="维护全球主要货运/客运机场 IATA 三字码、ICAO 四字码与地理枢纽属性"
      icon={<SendOutlined />}
      codeLabel="IATA 三字码"
      items={data}
      loading={loading}
      error={error}
      errorTitle="空运机场主数据加载失败"
      hasLoadedData={hasData}
      total={total}
      query={query}
      onQueryChange={setQuery}
      onRefresh={reload}
      searchPlaceholder="搜索三字码(如 PVG) / 四字码(如 ZSPD) / 机场中英文名..."
      customStats={[
        { label: '筛选结果机场', value: total, color: '#1677ff' },
        {
          label: '全目录启用中',
          value: activeTotal,
          color: '#52c41a',
          prefix: <CheckCircleOutlined style={{ fontSize: 14 }} />,
        },
        {
          label: '全目录已停用',
          value: disabledTotal,
          color: '#8c8c8c',
          prefix: <CloseCircleOutlined style={{ fontSize: 14 }} />,
        },
      ]}
      extraColumns={[
        {
          title: 'ICAO 四字码',
          dataIndex: 'icaoCode',
          key: 'icaoCode',
          width: 120,
          render: (_, { icaoCode }) =>
            icaoCode ? (
              <span style={codeTextStyle}>{icaoCode}</span>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
        {
          title: '所在城市',
          dataIndex: 'cityName',
          key: 'cityName',
          width: 160,
          render: (_, { cityName, cityNameEn }) => {
            if (!cityName && !cityNameEn) {
              return <span style={{ color: '#8c8c8c' }}>-</span>;
            }

            return (
              <div>
                <div
                  style={{ fontWeight: 600, fontSize: 13, color: '#262626' }}
                >
                  {cityName || cityNameEn}
                </div>
                {cityName && cityNameEn && cityNameEn !== cityName && (
                  <div style={{ fontSize: 11, color: '#8c8c8c' }}>
                    {cityNameEn}
                  </div>
                )}
              </div>
            );
          },
        },
        {
          title: '所属国家',
          dataIndex: 'countryCode',
          key: 'countryCode',
          width: 100,
          render: (_, { countryCode }) =>
            countryCode ? (
              <span style={codeTextStyle}>{countryCode}</span>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
      ]}
      formFields={[
        {
          name: 'code',
          span: 12,
          label: 'IATA 三字码',
          placeholder: '例如：PVG、LAX (3位字母代码)',
          required: true,
          disabledOnEdit: true,
          rules: [
            { required: true, message: '请输入IATA三字码' },
            {
              pattern: /^[A-Za-z]{3}$/,
              message: '请输入标准的3位字母IATA代码',
            },
          ],
        },
        {
          name: 'icaoCode',
          span: 12,
          label: 'ICAO 四字码',
          placeholder: '例如：ZSPD、KLAX (4位民航代码)',
          rules: [
            {
              pattern: /^[A-Za-z]{4}$/,
              message: '请输入标准的4位字母ICAO代码',
            },
          ],
        },
        {
          name: 'name',
          span: 12,
          label: '中文机场名',
          placeholder: '例如：上海浦东国际机场',
          required: true,
          rules: [{ required: true, message: '请输入中文机场名' }],
        },
        {
          name: 'nameEn',
          span: 12,
          label: '英文机场名',
          placeholder: '例如：Shanghai Pudong International Airport',
          required: true,
        },
        {
          name: 'cityName',
          span: 12,
          label: '所在城市中文名',
          placeholder: '例如：上海、洛杉矶',
          required: true,
          rules: [{ required: true, message: '请输入所在城市中文名' }],
        },
        {
          name: 'cityNameEn',
          span: 12,
          label: '所在城市英文名',
          placeholder: '例如：Shanghai、Los Angeles',
        },
        {
          name: 'countryCode',
          span: 12,
          label: '所属国家代码',
          placeholder: '例如：CN、US (2位代码)',
          required: true,
          initialValue: 'CN',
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
