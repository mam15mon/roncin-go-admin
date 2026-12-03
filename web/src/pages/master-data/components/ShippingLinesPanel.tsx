import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClusterOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import { Button, Space, Tag, Tooltip } from 'antd';
import React from 'react';
import { useAccess } from '@/app/access';
import {
  type MasterDataListQuery,
  MasterDataTemplate,
  useMasterDataCrud,
} from '@/components/ui/master-data-template';
import {
  masterDataServiceCreateShippingLine,
  masterDataServiceListShippingLines,
  masterDataServiceUpdateShippingLine,
} from '@/services/roncin/masterDataService';
import {
  mapPersistedMasterDataFields,
  type PersistedMasterDataItem,
} from './masterDataMapper';

export interface ShippingLineItem extends PersistedMasterDataItem {
  nameEn: string;
  containerPrefixes: string[];
  containerPrefixesText: string;
  trackingUrl?: string;
  countryCode: string;
  countryName?: string;
  alliance?: string;
}

interface ShippingLineFormValues {
  code: string;
  name: string;
  nameEn: string;
  countryCode: string;
  alliance: string;
  trackingUrl?: string;
  containerPrefixesText?: string;
}

export const mapShippingLine = (item: API.ShippingLine): ShippingLineItem => {
  if (!item.scacCode || !item.nameZh || !item.nameEn || !item.countryCode) {
    throw new Error('船司响应缺少必填字段');
  }
  const containerPrefixes = item.containerPrefixes ?? [];
  return {
    ...mapPersistedMasterDataFields(item, '船司'),
    code: item.scacCode,
    name: item.nameZh,
    nameEn: item.nameEn,
    trackingUrl: item.trackingUrl,
    countryCode: item.countryCode,
    alliance: item.alliance,
    containerPrefixes,
    containerPrefixesText: containerPrefixes.join(', '),
  };
};

const parseContainerPrefixes = (value?: string) =>
  value
    ?.split(/[,，\s]+/)
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean) ?? [];

const visiblePrefixLimit = 3;
const prefixTagStyle = {
  fontFamily: 'monospace',
  fontSize: 11,
  lineHeight: '18px',
  color: '#262626',
  backgroundColor: '#f5f5f5',
  paddingInline: 4,
  margin: 0,
};

export default function ShippingLinesPanel() {
  const access = useAccess();
  // A 型全局主数据（阶段一起后端写路径仅系统管理放行）：前端按钮同步收敛，
  // 非系统管理组织只读并提示由系统管理统一维护。
  const canCreate =
    access.isSystemWorkspace && access.canCreateMasterDataShippingLines;
  const canUpdate =
    access.isSystemWorkspace && access.canUpdateMasterDataShippingLines;
  const fetchShippingLines = React.useCallback(
    (query: MasterDataListQuery) => masterDataServiceListShippingLines(query),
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
  } = useMasterDataCrud<
    ShippingLineItem,
    API.ShippingLine,
    ShippingLineFormValues
  >({
    entityName: '船司',
    fetchList: fetchShippingLines,
    mapItem: mapShippingLine,
    createItem: (values) =>
      masterDataServiceCreateShippingLine({
        scacCode: values.code.toUpperCase().trim(),
        nameZh: values.name.trim(),
        nameEn: values.nameEn.trim(),
        countryCode: values.countryCode.toUpperCase().trim(),
        trackingUrl: values.trackingUrl?.trim() || undefined,
        alliance: values.alliance || undefined,
        containerPrefixes: parseContainerPrefixes(values.containerPrefixesText),
        source: 'manual',
        sortOrder: 100,
      }),
    updateItem: (id, values, enabled, record) =>
      masterDataServiceUpdateShippingLine(
        { id },
        {
          id,
          nameZh: values.name.trim(),
          nameEn: values.nameEn.trim(),
          countryCode: values.countryCode.toUpperCase().trim(),
          trackingUrl: values.trackingUrl?.trim() || undefined,
          alliance: values.alliance || undefined,
          containerPrefixes: parseContainerPrefixes(
            values.containerPrefixesText,
          ),
          source: record.source,
          sortOrder: record.sortOrder,
          enabled,
        },
      ),
  });

  return (
    <MasterDataTemplate<ShippingLineItem, ShippingLineFormValues>
      title="船公司管理"
      subtitle="维护全球主要班轮船公司 SMDG / SCAC 代码、联盟分类与官方货柜轨迹追踪入口"
      icon={<ClusterOutlined />}
      codeLabel="SMDG / SCAC 代码"
      items={data}
      loading={loading}
      error={error}
      errorTitle="船公司主数据加载失败"
      hasLoadedData={hasData}
      total={total}
      query={query}
      onQueryChange={setQuery}
      onRefresh={reload}
      searchPlaceholder="搜索 SMDG / SCAC（如 G2O、MAEU）/ BIC 箱主前缀（如 MSKU）/ 船司中英文名称..."
      customStats={[
        { label: '筛选结果船司', value: total, color: '#1677ff' },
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
          title: 'BIC 箱主前缀',
          dataIndex: 'containerPrefixes',
          key: 'containerPrefixes',
          width: 180,
          render: (_, { containerPrefixes: prefixes }) => {
            if (prefixes.length === 0) {
              return <span style={{ color: '#8c8c8c' }}>-</span>;
            }

            const remainingCount = prefixes.length - visiblePrefixLimit;
            return (
              <Space size={4}>
                {prefixes.slice(0, visiblePrefixLimit).map((prefix) => (
                  <Tag key={prefix} variant="filled" style={prefixTagStyle}>
                    {prefix}
                  </Tag>
                ))}
                {remainingCount > 0 && (
                  <Tooltip
                    title={prefixes.join(', ')}
                    trigger={['hover', 'focus']}
                  >
                    <Tag tabIndex={0} variant="filled" style={prefixTagStyle}>
                      +{remainingCount}
                    </Tag>
                  </Tooltip>
                )}
              </Space>
            );
          },
        },
        {
          title: '航运联盟',
          dataIndex: 'alliance',
          key: 'alliance',
          width: 140,
          render: (_, { alliance }) =>
            alliance ? (
              <Tag variant="filled">{alliance}</Tag>
            ) : (
              <span style={{ color: '#8c8c8c' }}>-</span>
            ),
        },
        {
          title: '所属国家',
          dataIndex: 'countryCode',
          key: 'countryCode',
          width: 100,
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
          title: '轨迹追踪',
          dataIndex: 'trackingUrl',
          key: 'trackingUrl',
          width: 100,
          render: (url: string) =>
            url ? (
              <Tooltip title={`打开官网跟踪: ${url}`}>
                <Button
                  type="link"
                  size="small"
                  icon={<LinkOutlined />}
                  onClick={() => window.open(url, '_blank')}
                  style={{ padding: 0 }}
                >
                  去查箱
                </Button>
              </Tooltip>
            ) : (
              <span style={{ color: '#bfbfbf' }}>-</span>
            ),
        },
      ]}
      formFields={[
        {
          name: 'code',
          span: 12,
          label: 'SMDG / SCAC 代码',
          placeholder: '例如：COS、G2O、TI2、MAEU',
          required: true,
          disabledOnEdit: true,
          rules: [
            { required: true, message: '请输入 SMDG / SCAC 代码' },
            {
              pattern: /^([A-Za-z]{2,4}|[A-Za-z0-9]{3})$/,
              message: 'SMDG 为3位字母或数字，SCAC 为2至4位字母',
            },
          ],
        },
        {
          name: 'countryCode',
          span: 12,
          label: '总部国家代码',
          placeholder: '例如：DK、CN、FR、CH (2位代码)',
          required: true,
          initialValue: 'CN',
        },
        {
          name: 'name',
          span: 12,
          label: '船司中文简称',
          placeholder: '例如：马士基航运、中远海运集运',
          required: true,
        },
        {
          name: 'nameEn',
          span: 12,
          label: '船司英文全称',
          placeholder: '例如：Maersk Line, COSCO SHIPPING Lines',
          required: true,
        },
        {
          name: 'alliance',
          span: 12,
          label: '所属联盟',
          type: 'select',
          required: true,
          initialValue: 'Independent',
          options: [
            {
              label: 'Ocean Alliance (海洋联盟 - 中远/达飞/长荣)',
              value: 'Ocean Alliance',
            },
            {
              label: 'Gemini (双子星联盟 - 马士基/赫伯罗特)',
              value: 'Gemini',
            },
            {
              label: 'Premier Alliance (卓越联盟 - ONE/HMM/阳明)',
              value: 'Premier Alliance',
            },
            {
              label: 'Independent (独立运营/近洋船司)',
              value: 'Independent',
            },
          ],
        },
        {
          name: 'containerPrefixesText',
          span: 12,
          label: 'BIC 箱主前缀',
          placeholder: '例如：MSKU, MRSU（多个使用逗号分隔）',
          rules: [
            {
              pattern:
                /^\s*$|^[A-Za-z]{3}[UJZujz](\s*[,，]\s*[A-Za-z]{3}[UJZujz])*$/,
              message: '每个箱主前缀应为3位字母加 U/J/Z，并用逗号分隔',
            },
          ],
        },
        {
          name: 'trackingUrl',
          span: 24,
          label: '官方追踪网址',
          placeholder: '例如：https://www.maersk.com/tracking/',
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
