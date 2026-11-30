import { KeyOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { Button, Space, Tag, Tooltip, Typography } from 'antd';
import { useRef, useState } from 'react';
import { ResponsiveProTable as ProTable } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import { adminServiceListPermissions } from '@/services/roncin/adminService';
import { toTableRequest } from '@/utils/api';
import { matchesSearch } from '@/utils/search';
import {
  getPermissionGroupSegments,
  getPermissionWorkspace,
  isSensitivePermission,
  type PermissionWorkspace,
  permissionWorkspaceLabels,
} from './components/permissionGrouping';

const { Text } = Typography;
type Risk = 'regular' | 'sensitive';
type PermissionSearch = {
  keyword?: string;
  module?: string;
  risk?: Risk;
  workspace?: PermissionWorkspace;
};
type PermissionReference = { key: string; name: string };
type PermissionRow = API.AdminPermission & {
  key: string;
  prerequisites: PermissionReference[];
  dependents: PermissionReference[];
  risk: Risk;
  workspace: PermissionWorkspace;
};

function permissionRows(catalog: API.AdminPermission[]): PermissionRow[] {
  const names = new Map(catalog.map(({ key, name }) => [key, name]));
  const reverse = new Map<string, PermissionReference[]>();
  const reference = (key: string) => ({ key, name: names.get(key) || key });
  for (const { key, requires = [] } of catalog) {
    if (!key) continue;
    for (const required of requires) {
      const current = reverse.get(required) ?? [];
      current.push(reference(key));
      reverse.set(required, current);
    }
  }
  return catalog.flatMap((record) =>
    record.key
      ? [
          {
            ...record,
            key: record.key,
            prerequisites: (record.requires ?? []).map(reference),
            dependents: reverse.get(record.key) ?? [],
            risk: isSensitivePermission(record.key, record.name)
              ? 'sensitive'
              : 'regular',
            workspace: getPermissionWorkspace(record.key),
          },
        ]
      : [],
  );
}

function PermissionReferences({ items }: { items: PermissionReference[] }) {
  return items.length ? (
    <Space size={[4, 4]} wrap>
      {items.map(({ key, name }) => (
        <Tooltip title={key} key={key}>
          <Tag variant="filled" style={{ margin: 0, whiteSpace: 'normal' }}>
            {name}
          </Tag>
        </Tooltip>
      ))}
    </Space>
  ) : (
    <Text type="secondary">—</Text>
  );
}

export default function PermissionsPanel() {
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [moduleOptions, setModuleOptions] = useState<
    { label: string; value: string }[]
  >([]);
  const columns: ProColumns<PermissionRow>[] = [
    {
      title: '关键词',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: {
        placeholder: '搜索功能名称、权限码、业务分组或说明',
        allowClear: true,
      },
    },
    {
      title: '业务模块',
      dataIndex: 'module',
      hideInTable: true,
      valueType: 'select',
      fieldProps: {
        'aria-label': '业务模块',
        placeholder: '全部模块',
        filterOption: defaultSelectFilterOption,
        allowClear: true,
        options: moduleOptions,
      },
    },
    {
      title: '功能名称',
      key: 'permissionName',
      search: false,
      width: 225,
      render: (_, record) => (
        <Space orientation="vertical" size={2}>
          <Tooltip title={record.key}>
            <Text strong>{record.name || record.key}</Text>
          </Tooltip>
          {record.description && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {record.description}
            </Text>
          )}
        </Space>
      ),
    },
    {
      title: '业务分组',
      dataIndex: 'group',
      search: false,
      width: 144,
      render: (_, record) => (
        <Text>{getPermissionGroupSegments(record.group).join(' → ')}</Text>
      ),
    },
    {
      title: '风险等级',
      dataIndex: 'risk',
      valueType: 'select',
      width: 88,
      fieldProps: { 'aria-label': '风险等级', placeholder: '全部风险' },
      valueEnum: { regular: '常规', sensitive: '高危' },
      render: (_, record) =>
        record.risk === 'sensitive' ? (
          <Tag color="error" variant="filled">
            高危
          </Tag>
        ) : (
          <Tag variant="filled">常规</Tag>
        ),
    },
    {
      title: '适用工作区',
      dataIndex: 'workspace',
      valueType: 'select',
      width: 100,
      fieldProps: { 'aria-label': '适用工作区', placeholder: '全部工作区' },
      valueEnum: permissionWorkspaceLabels,
      render: (_, record) => (
        <Tag
          color={record.workspace === 'shared' ? 'default' : 'blue'}
          variant="filled"
        >
          {permissionWorkspaceLabels[record.workspace]}
        </Tag>
      ),
    },
    {
      title: '前置依赖',
      dataIndex: 'prerequisites',
      search: false,
      width: 215,
      render: (_, record) => (
        <PermissionReferences items={record.prerequisites} />
      ),
    },
    {
      title: '被依赖项',
      dataIndex: 'dependents',
      search: false,
      width: 215,
      render: (_, record) => <PermissionReferences items={record.dependents} />,
    },
    {
      title: '权限标识码',
      dataIndex: 'key',
      search: false,
      width: 235,
      render: (_, record) => (
        <Text
          copyable
          style={{
            fontFamily: 'monospace',
            fontSize: 12,
            overflowWrap: 'anywhere',
          }}
        >
          {record.key}
        </Text>
      ),
    },
  ];

  const columnSettings = useColumnSettings<ProColumns<PermissionRow>>({
    tableKey: 'admin:permissions',
    columns,
    defaultHiddenKeys: ['key'],
    lockVisibleKeys: ['permissionName'],
  });

  return (
    <ProTable<PermissionRow, PermissionSearch>
      headerTitle={
        <Space size={8}>
          <KeyOutlined style={{ color: '#1677ff' }} />
          系统功能权限字典
        </Space>
      }
      rowKey="key"
      actionRef={actionRef}
      columns={columnSettings.columns}
      bordered
      search={{ labelWidth: 'auto', defaultCollapsed: false }}
      pagination={{ defaultPageSize: 20, showSizeChanger: true }}
      locale={{ emptyText: '未找到匹配的权限，请调整筛选条件' }}
      request={async (params) => {
        const response = await adminServiceListPermissions();
        if (!response) return { data: [], success: false };
        const result = toTableRequest(response);
        const rows = permissionRows(result.data);
        const modules = [
          ...new Set(
            rows.map(({ group }) => getPermissionGroupSegments(group)[0]),
          ),
        ];
        setModuleOptions(modules.map((name) => ({ label: name, value: name })));
        const keyword = (params.keyword ?? '').trim();
        const data = rows.filter((permission) => {
          const segments = getPermissionGroupSegments(permission.group);
          return (
            (!params.module || segments[0] === params.module) &&
            (!params.risk || permission.risk === params.risk) &&
            (!params.workspace || permission.workspace === params.workspace) &&
            matchesSearch(
              keyword,
              permission.name,
              permission.key,
              permission.group,
              segments.join(' → '),
              permission.description,
            )
          );
        });
        // 字典为全量响应，先筛选完整清单，再按 ProTable 页码切片。
        const pageSize = params.pageSize ?? 20;
        const start = ((params.current ?? 1) - 1) * pageSize;
        return {
          ...result,
          data: data.slice(start, start + pageSize),
          total: data.length,
        };
      }}
      options={{ reload: false, density: true, setting: false }}
      toolBarRender={() => [
        columnSettings.entry,
        <Button
          key="refresh"
          icon={<ReloadOutlined />}
          onClick={() => actionRef.current?.reload()}
        >
          刷新
        </Button>,
      ]}
    />
  );
}
