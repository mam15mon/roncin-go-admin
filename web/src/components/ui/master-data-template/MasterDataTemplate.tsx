import type { ProColumns } from '@ant-design/pro-components';
import { paginationSizeChanger } from '@root/config/pagination';
import { Alert, App, Button, Card } from 'antd';
import { useCallback, useMemo, useState } from 'react';
import { getErrorMessage } from '@/utils/errorMessage';
import { matchesSearch } from '@/utils/search';
import { useColumnSettings } from '../column-settings';
import { ResponsiveProTable } from '../responsive-table';
import { buildMasterDataColumns } from './buildMasterDataColumns';
import { MasterDataFormModal } from './MasterDataFormModal';
import { MasterDataStatistics } from './MasterDataStatistics';
import {
  emptyMasterDataFilters,
  MasterDataToolbar,
  renderMasterDataToolbarActions,
} from './MasterDataToolbar';
import type { BaseMasterDataItem, MasterDataTemplateProps } from './types';

export function MasterDataTemplate<
  T extends BaseMasterDataItem = BaseMasterDataItem,
  TFormValues = Record<string, unknown>,
>({
  title,
  columnSettingsKey,
  codeLabel = '代码',
  codeWidth,
  nameLabel,
  items,
  loading = false,
  total,
  activeTotal,
  disabledTotal,
  error,
  errorTitle,
  hasLoadedData,
  query,
  onQueryChange,
  onRefresh,
  searchPlaceholder = '输入代码或名称搜索...',
  filterOptions,
  formFields,
  extraColumns,
  onCreate,
  onUpdate,
  onToggleActive,
  customStats,
  extraStats,
  showStats = true,
  nameWidth,
  renderCode,
  renderStatus,
  notice,
  canEditRecord,
  showUpdatedAt = true,
  style,
  className,
}: MasterDataTemplateProps<T, TFormValues>) {
  const { message } = App.useApp();
  const entityName = title.replace(/管理|维护/g, '');
  const resolvedErrorTitle = errorTitle ?? `${entityName}数据加载失败`;
  const errorMessage = typeof error === 'string' ? error : error?.message;
  const dataLoaded = hasLoadedData ?? Boolean(items?.length);
  const hasActions = Boolean(onUpdate || onToggleActive);
  const serverMode = query !== undefined && onQueryChange !== undefined;
  const [clientFilters, setClientFilters] = useState(emptyMasterDataFilters);
  const { search, enabled, filterValues } = clientFilters;
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20 });
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<T | null>(null);

  const filteredItems = useMemo(() => {
    if (serverMode || !items) return items ?? [];
    return items.filter((item) => {
      if (enabled !== undefined && item.enabled !== enabled) return false;
      if (!matchesSearch(search, ...Object.values(item))) return false;
      return Object.entries(filterValues).every(([key, value]) => {
        if (value === undefined || value === 'all' || value === '') return true;
        const field = item[key];
        return Array.isArray(field) ? field.includes(value) : field === value;
      });
    });
  }, [items, search, enabled, filterValues, serverMode]);
  const { page, pageSize } = serverMode ? query : pagination;
  const dataSource = useMemo(
    () =>
      serverMode
        ? filteredItems
        : filteredItems.slice((page - 1) * pageSize, page * pageSize),
    [serverMode, filteredItems, page, pageSize],
  );
  const filteredTotal = serverMode ? (total ?? 0) : filteredItems.length;

  const openForm = useCallback((record: T | null) => {
    setEditingItem(record);
    setModalOpen(true);
  }, []);
  const handleRefresh = async () => {
    try {
      await onRefresh?.();
    } catch (err) {
      message.error(getErrorMessage(err, '刷新失败'));
    }
  };
  const columns = useMemo(
    () =>
      buildMasterDataColumns({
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
        onEdit: onUpdate ? openForm : undefined,
        onToggleActive,
      }),
    [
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
      onUpdate,
      openForm,
      onToggleActive,
    ],
  );
  const columnSettings = useColumnSettings<ProColumns<T>>({
    tableKey: columnSettingsKey ?? `master-data:${title}`,
    columns,
    structuralKeys: hasActions ? ['action'] : [],
  });

  if (error && !dataLoaded) {
    return (
      <Alert
        type="error"
        showIcon
        title={resolvedErrorTitle}
        description={errorMessage}
        action={
          onRefresh ? (
            <Button onClick={() => void onRefresh()}>重试</Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div style={{ minHeight: '100%' }}>
      {showStats && (
        <MasterDataStatistics
          entityName={entityName}
          items={items ?? []}
          pending={loading && !dataLoaded}
          total={total}
          activeTotal={activeTotal}
          disabledTotal={disabledTotal}
          customStats={customStats}
          extraStats={extraStats}
        />
      )}
      <Card
        variant="borderless"
        className={`roncin-master-data-template ${className || ''}`}
        style={{
          borderRadius: 8,
          border: '1px solid #f0f0f0',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
          ...style,
        }}
        styles={{ body: { padding: '12px 16px' } }}
      >
        <ResponsiveProTable<T>
          rowKey="id"
          columns={columnSettings.columns}
          dataSource={dataSource}
          loading={loading}
          cardProps={false}
          tableAlertRender={false}
          tableAlertOptionRender={false}
          search={false}
          scroll={{ x: 'max-content' }}
          headerTitle={
            <MasterDataToolbar
              notice={notice}
              refreshError={
                error
                  ? errorMessage || '当前显示上次读取的内容，请重试。'
                  : undefined
              }
              query={query}
              onQueryChange={onQueryChange}
              searchPlaceholder={searchPlaceholder}
              clientFilters={clientFilters}
              filterOptions={filterOptions}
              onClientFiltersChange={(next) => {
                setClientFilters(next);
                setPagination((previous) => ({ ...previous, page: 1 }));
              }}
            />
          }
          toolBarRender={() =>
            renderMasterDataToolbarActions({
              entityName,
              columnSettingsEntry: columnSettings.entry,
              onCreate: onCreate ? () => openForm(null) : undefined,
            })
          }
          options={{
            reload: handleRefresh,
            density: true,
            fullScreen: true,
            setting: false,
          }}
          pagination={{
            current: page,
            pageSize,
            total: filteredTotal,
            showSizeChanger: paginationSizeChanger,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (count) => `共 ${count} 条`,
            onChange: (nextPage, nextPageSize) => {
              if (serverMode)
                onQueryChange({
                  ...query,
                  page: nextPage,
                  pageSize: nextPageSize,
                });
              else setPagination({ page: nextPage, pageSize: nextPageSize });
            },
          }}
        />
      </Card>
      <MasterDataFormModal
        entityName={entityName}
        fields={formFields}
        editingItem={editingItem}
        open={modalOpen}
        onOpenChange={setModalOpen}
        onCreate={onCreate}
        onUpdate={onUpdate}
      />
    </div>
  );
}
