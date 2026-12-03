import {
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Button, Input, Select, Space, Tag, Tooltip, Typography } from 'antd';
import { type ReactNode, useEffect, useEffectEvent, useState } from 'react';
import { HintTip } from '../hint-tip';
import type { MasterDataFilterOption, MasterDataListQuery } from './types';

type StatusFilter = 'all' | 'true' | 'false';

export interface MasterDataClientFilters {
  search: string;
  enabled?: boolean;
  filterValues: Record<string, unknown>;
}

export const emptyMasterDataFilters: MasterDataClientFilters = {
  search: '',
  filterValues: {},
};

interface MasterDataToolbarProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  notice?: string;
  refreshError?: string;
  query?: MasterDataListQuery;
  onQueryChange?: (query: MasterDataListQuery) => void;
  searchPlaceholder: string;
  clientFilters: MasterDataClientFilters;
  filterOptions?: MasterDataFilterOption[];
  onClientFiltersChange: (filters: MasterDataClientFilters) => void;
}

export function MasterDataToolbar({
  title,
  subtitle,
  icon,
  notice,
  refreshError,
  query,
  onQueryChange,
  searchPlaceholder,
  clientFilters,
  filterOptions,
  onClientFiltersChange,
}: MasterDataToolbarProps) {
  const { search, enabled, filterValues } = clientFilters;
  const serverMode = Boolean(query && onQueryChange);
  const serverKeyword = query?.keyword ?? '';
  const [draft, setDraft] = useState({
    committed: serverKeyword,
    value: serverKeyword,
    pending: false,
  });
  // 外部更新关键词时同步输入，包括清空关键词的重置操作。
  if (draft.committed !== serverKeyword) {
    setDraft({
      committed: serverKeyword,
      value: serverKeyword,
      pending: false,
    });
  }

  const serverSearch =
    draft.committed === serverKeyword ? draft.value : serverKeyword;
  const commitSearch = useEffectEvent((keyword: string) => {
    if (query && onQueryChange) {
      onQueryChange({ ...query, page: 1, keyword: keyword || undefined });
    }
  });

  useEffect(() => {
    if (!serverMode || !draft.pending || serverSearch === serverKeyword) return;
    const timer = window.setTimeout(() => commitSearch(serverSearch), 300);
    return () => window.clearTimeout(timer);
  }, [draft.pending, serverMode, serverKeyword, serverSearch]);

  const active = serverMode ? query?.enabled : enabled;

  return (
    <Space wrap size={8} align="center">
      {icon && (
        <span
          style={{
            width: 28,
            height: 28,
            borderRadius: 6,
            backgroundColor: '#e6f4ff',
            color: '#1677ff',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 15,
            flexShrink: 0,
          }}
        >
          {icon}
        </span>
      )}
      <Tooltip title={subtitle}>
        <Typography.Text
          strong
          style={{
            fontSize: 15,
            color: '#1f1f1f',
            marginRight: 4,
            cursor: subtitle ? 'help' : 'default',
          }}
        >
          {title}
        </Typography.Text>
      </Tooltip>
      {notice && <HintTip label="维护范围说明" content={notice} />}
      {refreshError && (
        <HintTip title="数据刷新失败" content={refreshError} tone="warning" />
      )}
      <Input
        placeholder={searchPlaceholder}
        prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
        value={serverMode ? serverSearch : search}
        onChange={(event) => {
          const keyword = event.target.value;
          if (serverMode) {
            setDraft({
              committed: serverKeyword,
              value: keyword,
              pending: true,
            });
          } else {
            onClientFiltersChange({ ...clientFilters, search: keyword });
          }
        }}
        style={{ width: 280 }}
        allowClear
      />
      <Select<StatusFilter>
        value={active === undefined ? 'all' : active ? 'true' : 'false'}
        onChange={(value) => {
          const next = value === 'all' ? undefined : value === 'true';
          if (query && onQueryChange) {
            onQueryChange({ ...query, page: 1, enabled: next });
          } else {
            onClientFiltersChange({ ...clientFilters, enabled: next });
          }
        }}
        options={[
          { label: '全部状态', value: 'all' },
          { label: '仅启用', value: 'true' },
          { label: '仅停用', value: 'false' },
        ]}
        style={{ width: 100 }}
      />
      {!serverMode &&
        filterOptions?.map((option) => (
          <Select
            key={option.key}
            placeholder={option.placeholder || option.label}
            value={filterValues[option.key] ?? 'all'}
            onChange={(value) =>
              onClientFiltersChange({
                ...clientFilters,
                filterValues: { ...filterValues, [option.key]: value },
              })
            }
            options={option.options}
            style={{ width: option.width || 120 }}
            allowClear
          />
        ))}
      <Button
        icon={<ReloadOutlined />}
        onClick={() => {
          if (query && onQueryChange) {
            setDraft({ committed: serverKeyword, value: '', pending: false });
            onQueryChange({ page: 1, pageSize: query.pageSize });
          } else {
            onClientFiltersChange(emptyMasterDataFilters);
          }
        }}
      >
        重置
      </Button>
    </Space>
  );
}

export function renderMasterDataToolbarActions({
  entityName,
  total,
  columnSettingsEntry,
  onCreate,
}: {
  entityName: string;
  total: number;
  columnSettingsEntry: ReactNode;
  onCreate?: () => void;
}) {
  return [
    <Tag
      key="total"
      color="blue"
      style={{
        borderRadius: 10,
        margin: 0,
        padding: '2px 8px',
        fontSize: 12,
        fontWeight: 500,
      }}
    >
      共 {total} 条
    </Tag>,
    columnSettingsEntry,
    onCreate && (
      <Button
        key="create"
        type="primary"
        icon={<PlusOutlined />}
        onClick={onCreate}
        style={{ fontWeight: 500 }}
      >
        新增{entityName}
      </Button>
    ),
  ].filter(Boolean);
}
