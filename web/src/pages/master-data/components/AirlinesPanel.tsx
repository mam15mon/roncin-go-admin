import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  RocketOutlined,
} from '@ant-design/icons';
import { Tag } from 'antd';
import React from 'react';
import { useAccess } from '@/app/access';
import {
  type MasterDataListQuery,
  MasterDataTemplate,
  useMasterDataCrud,
} from '@/components/ui/master-data-template';
import {
  masterDataServiceCreateAirline,
  masterDataServiceListAirlines,
  masterDataServiceUpdateAirline,
} from '@/services/roncin/masterDataService';
import {
  mapPersistedMasterDataFields,
  type PersistedMasterDataItem,
} from './masterDataMapper';

export interface AirlineItem extends PersistedMasterDataItem {
  nameEn: string;
  awbPrefix?: string;
  icaoCode?: string;
  countryCode: string;
  countryName?: string;
  isCargoOnly?: boolean;
}

interface AirlineFormValues {
  code: string;
  name?: string;
  nameEn: string;
  awbPrefix?: string;
  icaoCode?: string;
  countryCode: string;
  isCargoOnly?: boolean;
}

export const mapAirline = (item: API.Airline): AirlineItem => {
  if (!item.iataCode || !item.nameEn || !item.countryCode) {
    throw new Error('航司响应缺少必填字段');
  }
  return {
    ...mapPersistedMasterDataFields(item, '航司'),
    code: item.iataCode,
    icaoCode: item.icaoCode,
    awbPrefix: item.awbPrefix,
    name: item.nameZh || item.nameEn,
    nameEn: item.nameEn,
    countryCode: item.countryCode,
    isCargoOnly: item.cargoOnly ?? false,
  };
};

const codeTextStyle = {
  fontFamily: 'monospace',
  fontWeight: 500,
  color: '#434343',
};

export default function AirlinesPanel() {
  const access = useAccess();
  // A 型全局主数据（阶段一起后端写路径仅系统管理放行）：前端按钮同步收敛，
  // 非系统管理组织只读并提示由系统管理统一维护。
  const canCreate =
    access.isSystemWorkspace && access.canCreateMasterDataAirlines;
  const canUpdate =
    access.isSystemWorkspace && access.canUpdateMasterDataAirlines;
  const fetchAirlines = React.useCallback(
    (query: MasterDataListQuery) => masterDataServiceListAirlines(query),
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
  } = useMasterDataCrud<AirlineItem, API.Airline, AirlineFormValues>({
    entityName: '航司',
    fetchList: fetchAirlines,
    mapItem: mapAirline,
    createItem: (values) =>
      masterDataServiceCreateAirline({
        iataCode: values.code.toUpperCase().trim(),
        icaoCode: values.icaoCode?.toUpperCase().trim() || undefined,
        nameZh: values.name?.trim() || undefined,
        nameEn: values.nameEn.trim(),
        awbPrefix: values.awbPrefix?.trim() || undefined,
        countryCode: values.countryCode.toUpperCase().trim(),
        cargoOnly: values.isCargoOnly === true,
        source: 'manual',
        sortOrder: 100,
      }),
    updateItem: (id, values, enabled, record) =>
      masterDataServiceUpdateAirline(
        { id },
        {
          id,
          icaoCode: values.icaoCode?.toUpperCase().trim() || undefined,
          nameZh: values.name?.trim() || undefined,
          nameEn: values.nameEn.trim(),
          awbPrefix: values.awbPrefix?.trim() || undefined,
          countryCode: values.countryCode.toUpperCase().trim(),
          cargoOnly: values.isCargoOnly === true,
          source: record.source,
          sortOrder: record.sortOrder,
          enabled,
        },
      ),
  });

  return (
    <MasterDataTemplate<AirlineItem, AirlineFormValues>
      title="航空公司管理"
      subtitle="维护空运承运人 IATA 二字码、3位运单结算代码前缀(AWB Prefix)及全货机属性"
      icon={<RocketOutlined />}
      codeLabel="IATA 二字码"
      items={data}
      loading={loading}
      error={error}
      errorTitle="航空公司主数据加载失败"
      hasLoadedData={hasData}
      total={total}
      query={query}
      onQueryChange={setQuery}
      onRefresh={reload}
      searchPlaceholder="搜索二字码(如 CA) / 运单前缀(如 999) / 航司中英文名..."
      customStats={[
        { label: '筛选结果航司', value: total, color: '#1677ff' },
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
          title: 'ICAO 三字码',
          dataIndex: 'icaoCode',
          key: 'icaoCode',
          width: 110,
          render: (_, { icaoCode }) =>
            icaoCode ? (
              <span style={codeTextStyle}>{icaoCode}</span>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
        {
          title: '运单前缀 (AWB Prefix)',
          dataIndex: 'awbPrefix',
          key: 'awbPrefix',
          width: 160,
          render: (_, { awbPrefix }) =>
            awbPrefix ? (
              <span style={codeTextStyle}>{awbPrefix}-</span>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
        {
          title: '类型',
          dataIndex: 'isCargoOnly',
          key: 'isCargoOnly',
          width: 100,
          render: (isCargo: boolean) =>
            isCargo ? (
              <Tag color="orange" variant="filled">
                全货机 (Cargo)
              </Tag>
            ) : (
              <Tag color="blue" variant="filled">
                客货混装 (Pax/Cargo)
              </Tag>
            ),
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
          label: 'IATA 二字码',
          placeholder: '例如：CA、MU、LH (2位字母/数字代码)',
          required: true,
          disabledOnEdit: true,
          rules: [
            { required: true, message: '请输入IATA二字码' },
            {
              pattern: /^[A-Za-z0-9]{2}$/,
              message: '请输入标准的2位IATA代码',
            },
          ],
        },
        {
          name: 'icaoCode',
          span: 12,
          label: 'ICAO 三字码',
          placeholder: '例如：CCA、CES、DLH',
          rules: [
            {
              pattern: /^[A-Za-z0-9]{3}$/,
              message: '请输入标准的3位 ICAO 航司代码',
            },
          ],
        },
        {
          name: 'awbPrefix',
          span: 12,
          label: '运单结算前缀 (3位)',
          placeholder: '例如：999 (国航)、112 (东航)、784 (南航)（可选）',
          required: false,
          rules: [{ pattern: /^\d{3}$/, message: '运单前缀必须为3位纯数字' }],
        },
        {
          name: 'countryCode',
          span: 12,
          label: '所属国家代码',
          placeholder: '例如：CN、DE (2位代码)',
          required: true,
          initialValue: 'CN',
        },
        {
          name: 'name',
          span: 12,
          label: '航司中文简称',
          placeholder: '例如：中国国际航空、德国汉莎航空（可选）',
          required: false,
        },
        {
          name: 'nameEn',
          span: 12,
          label: '航司英文全称',
          placeholder: '例如：Air China, Lufthansa Cargo',
          required: true,
        },
        {
          name: 'isCargoOnly',
          span: 24,
          label: '承运类型',
          type: 'radio',
          initialValue: false,
          options: [
            { label: '客货混装', value: false },
            { label: '全货机', value: true },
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
