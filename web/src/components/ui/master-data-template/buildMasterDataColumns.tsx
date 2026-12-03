import { CopyOutlined, EditOutlined } from '@ant-design/icons';
import type { ProColumns } from '@ant-design/pro-components';
import { type App, Badge, Button, Space, Tag, Tooltip, Typography } from 'antd';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatDate } from '@/utils/format';
import { AsyncPopconfirm } from '../async-popconfirm';
import type { BaseMasterDataItem, MasterDataTemplateProps } from './types';

const { Text } = Typography;

type MasterDataColumnOptions<T extends BaseMasterDataItem> = Pick<
  MasterDataTemplateProps<T>,
  | 'codeWidth'
  | 'extraColumns'
  | 'nameLabel'
  | 'nameWidth'
  | 'renderCode'
  | 'renderStatus'
  | 'canEditRecord'
  | 'onToggleActive'
> & {
  codeLabel: string;
  showUpdatedAt: boolean;
  message: ReturnType<typeof App.useApp>['message'];
  onEdit?: (record: T) => void;
};

export function buildMasterDataColumns<T extends BaseMasterDataItem>({
  codeLabel,
  codeWidth,
  extraColumns,
  nameLabel,
  nameWidth,
  renderCode,
  renderStatus,
  showUpdatedAt,
  canEditRecord,
  message,
  onEdit,
  onToggleActive,
}: MasterDataColumnOptions<T>): ProColumns<T>[] {
  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      message.success(`已复制：${code}`);
    } catch {
      message.error('复制失败，请手动选择复制');
    }
  };

  const toggleActive = async (record: T) => {
    try {
      return (await onToggleActive?.(record)) !== false;
    } catch (error) {
      message.error(getErrorMessage(error, '状态切换失败'));
      return false;
    }
  };

  const columns: ProColumns<T>[] = [
    {
      title: codeLabel,
      dataIndex: 'code',
      key: 'code',
      width: codeWidth ?? 140,
      render: (_, record) => {
        const defaultDom = (
          <Space size={4} wrap={false}>
            <Tag
              style={{
                fontFamily: 'monospace',
                fontWeight: 600,
                color: '#1677ff',
                backgroundColor: '#e6f4ff',
                borderColor: '#91caff',
                margin: 0,
                fontSize: 12,
                padding: '1px 6px',
              }}
            >
              {record.code}
            </Tag>
            <Tooltip title={`复制${codeLabel}`}>
              <Button
                type="text"
                size="small"
                icon={
                  <CopyOutlined style={{ fontSize: 11, color: '#8c8c8c' }} />
                }
                onClick={() => void copyCode(record.code)}
                style={{ width: 20, height: 20, padding: 0 }}
              />
            </Tooltip>
          </Space>
        );
        return renderCode ? renderCode(record, defaultDom) : defaultDom;
      },
    },
    {
      title: nameLabel ?? '名称 (中/英文)',
      dataIndex: 'name',
      key: 'name',
      width: nameWidth ?? (extraColumns?.length ? 240 : undefined),
      render: (_, record) => {
        const primaryName = record.name || record.nameEn || '-';
        const secondaryName = record.name && record.nameEn ? record.nameEn : '';
        return (
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#262626' }}>
              {primaryName}
            </div>
            {secondaryName && (
              <div
                style={{
                  fontSize: 11,
                  color: '#8c8c8c',
                  fontFamily: 'sans-serif',
                }}
              >
                {secondaryName}
              </div>
            )}
          </div>
        );
      },
    },
    ...(extraColumns ?? []),
    {
      title: '状态',
      dataIndex: 'enabled',
      key: 'enabled',
      width: 100,
      render: (_, record) => {
        const defaultDom = (
          <Badge
            status={record.enabled ? 'success' : 'default'}
            text={record.enabled ? '启用' : '停用'}
          />
        );
        return renderStatus ? renderStatus(record, defaultDom) : defaultDom;
      },
    },
    ...(showUpdatedAt
      ? [
          {
            title: '更新时间',
            dataIndex: 'updatedAt',
            key: 'updatedAt',
            width: 160,
            render: (_: unknown, record: T) => (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {formatDate(record.updatedAt)}
              </Text>
            ),
          } as ProColumns<T>,
        ]
      : []),
  ];

  if (!onEdit && !onToggleActive) return columns;

  columns.push({
    title: '操作',
    key: 'action',
    width: 130,
    align: 'right',
    fixed: 'right',
    render: (_, record) => {
      // B 型基线行对非系统管理禁用编辑：不渲染编辑与停用/启用入口。
      const canEditRow = !canEditRecord || canEditRecord(record);
      return (
        <Space size={6}>
          {onEdit && canEditRow && (
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              style={{ padding: 0 }}
              onClick={() => onEdit(record)}
            >
              编辑
            </Button>
          )}
          {onToggleActive && canEditRow && (
            <AsyncPopconfirm
              title={`确定要${record.enabled ? '停用' : '启用'}【${record.name || record.code}】吗？`}
              onConfirm={() => toggleActive(record)}
              okText="确定"
              cancelText="取消"
            >
              <Button
                type="link"
                size="small"
                danger={record.enabled}
                style={{ padding: 0 }}
              >
                {record.enabled ? '停用' : '启用'}
              </Button>
            </AsyncPopconfirm>
          )}
        </Space>
      );
    },
  });
  return columns;
}
