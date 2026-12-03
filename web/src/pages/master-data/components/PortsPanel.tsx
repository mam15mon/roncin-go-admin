import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CompassOutlined,
} from '@ant-design/icons';
import { Space, Tag } from 'antd';
import React from 'react';
import { useAccess } from '@/app/access';
import {
  type MasterDataListQuery,
  MasterDataTemplate,
  useMasterDataCrud,
} from '@/components/ui/master-data-template';
import {
  masterDataServiceCreatePort,
  masterDataServiceListPorts,
  masterDataServiceUpdatePort,
} from '@/services/roncin/masterDataService';
import {
  mapPersistedMasterDataFields,
  type PersistedMasterDataItem,
} from './masterDataMapper';

export interface PortItem extends PersistedMasterDataItem {
  nameEn: string;
  countryCode: string;
  countryName?: string;
  modes: string[];
}

interface PortFormValues {
  code: string;
  name: string;
  nameEn: string;
  countryCode: string;
  modes?: string[];
}

const MODE_LABELS: Record<string, { label: string; color: string }> = {
  SEA: { label: '海港', color: 'blue' },
  RAIL: { label: '铁路枢纽', color: 'volcano' },
  ROAD: { label: '公路集散', color: 'green' },
};

export const mapPort = (item: API.Port): PortItem => {
  if (!item.unLocode || !item.nameEn || !item.countryCode) {
    throw new Error('港口响应缺少必填字段');
  }
  if (item.transportModes?.some((mode) => !MODE_LABELS[mode])) {
    throw new Error('港口响应包含无效运输类型');
  }
  return {
    ...mapPersistedMasterDataFields(item, '港口'),
    code: item.unLocode,
    name: item.nameZh ?? '',
    nameEn: item.nameEn,
    countryCode: item.countryCode,
    modes: item.transportModes ?? [],
  };
};

export default function PortsPanel() {
  const access = useAccess();
  // 公共目录由系统管理工作台统一维护。
  const canCreate = access.isSystemWorkspace && access.canCreateMasterDataPorts;
  const canUpdate = access.isSystemWorkspace && access.canUpdateMasterDataPorts;
  const fetchPorts = React.useCallback(
    (query: MasterDataListQuery) => masterDataServiceListPorts(query),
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
  } = useMasterDataCrud<PortItem, API.Port, PortFormValues>({
    entityName: '港口',
    fetchList: fetchPorts,
    mapItem: mapPort,
    createItem: (values) =>
      masterDataServiceCreatePort({
        unLocode: values.code.toUpperCase().trim(),
        nameZh: values.name.trim(),
        nameEn: values.nameEn.trim().toUpperCase(),
        sortOrder: 100,
        countryCode: values.countryCode.toUpperCase().trim(),
        transportModes: values.modes ?? [],
      }),
    updateItem: (id, values, enabled, record) =>
      masterDataServiceUpdatePort(
        { id },
        {
          id,
          nameZh: values.name.trim(),
          nameEn: values.nameEn.trim().toUpperCase(),
          sortOrder: record.sortOrder,
          enabled,
          countryCode: values.countryCode.toUpperCase().trim(),
          transportModes: values.modes ?? [],
        },
      ),
  });

  return (
    <MasterDataTemplate<PortItem, PortFormValues>
      title="海运港口管理"
      subtitle="维护全球海运港口 UN/LOCODE 五字码及运输枢纽属性"
      icon={<CompassOutlined />}
      codeLabel="UN/LOCODE 五字码"
      items={data}
      loading={loading}
      error={error}
      errorTitle="海运港口主数据加载失败"
      hasLoadedData={hasData}
      total={total}
      query={query}
      onQueryChange={setQuery}
      onRefresh={reload}
      searchPlaceholder="搜索五字码(如 CNSHG) / 港口中英文名..."
      customStats={[
        { label: '筛选结果港口', value: total, color: '#1677ff' },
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
          title: '所属国家',
          dataIndex: 'countryCode',
          key: 'countryCode',
          width: 110,
          render: (_, { countryCode }) =>
            countryCode ? (
              <span
                style={{
                  fontFamily: 'monospace',
                  fontWeight: 500,
                  color: '#434343',
                }}
              >
                {countryCode}
              </span>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
        {
          title: '枢纽运输类型',
          dataIndex: 'modes',
          key: 'modes',
          width: 200,
          render: (modes: string[] = []) => (
            <Space size={4} wrap>
              {modes.map((m) => {
                const conf = MODE_LABELS[m];
                return (
                  <Tag
                    key={m}
                    color={conf.color}
                    variant="filled"
                    style={{ fontSize: 11, padding: '0 4px', margin: 0 }}
                  >
                    {conf.label}
                  </Tag>
                );
              })}
            </Space>
          ),
        },
      ]}
      formFields={[
        {
          name: 'code',
          span: 12,
          label: 'UN/LOCODE 五字码',
          placeholder: '例如：CNSHG、USLAX (5位标准码)',
          required: true,
          disabledOnEdit: true,
          rules: [
            { required: true, message: '请输入五字码' },
            {
              pattern: /^[A-Za-z]{2}[A-Za-z0-9]{3}$/,
              message: 'UN/LOCODE 应为2位国家码加3位地点码',
            },
          ],
        },
        {
          name: 'countryCode',
          span: 12,
          label: '所属国家代码',
          placeholder: '例如：CN、US、NL (2位ISO代码)',
          required: true,
          initialValue: 'CN',
        },
        {
          name: 'name',
          span: 12,
          label: '中文港口名',
          placeholder: '例如：上海港、洛杉矶港',
          required: true,
          rules: [{ required: true, message: '请输入中文港口名' }],
        },
        {
          name: 'nameEn',
          span: 12,
          label: '英文港口名',
          placeholder: '例如：SHANGHAI, LOS ANGELES',
          required: true,
        },
        {
          name: 'modes',
          span: 24,
          label: '枢纽类型',
          type: 'checkboxGroup',
          initialValue: ['SEA'],
          options: [
            { label: '海港 (SEA)', value: 'SEA' },
            { label: '铁路枢纽 (RAIL)', value: 'RAIL' },
            { label: '公路集散 (ROAD)', value: 'ROAD' },
          ],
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
