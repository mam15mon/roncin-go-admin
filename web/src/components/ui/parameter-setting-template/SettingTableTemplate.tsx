import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { App, Button, Card } from 'antd';
import React, { useMemo, useRef, useState } from 'react';
import { GuardedModalForm } from '@/components/ui/GuardedModalForm';
import { toTableRequest } from '@/utils/api';
import { useColumnSettings } from '../column-settings';
import { HintTip } from '../hint-tip';
import { ResponsiveProTable } from '../responsive-table';
import type { SettingTableTemplateProps } from './types';

export function SettingTableTemplate<
  TRecord extends Record<string, unknown> = Record<string, unknown>,
  TFormValues extends Record<string, unknown> = Record<string, unknown>,
>({
  entityName,
  rowKey = 'id',
  columns,
  renderFormItems,
  query,
  createItem,
  updateItem,
  canCreate = true,
  canUpdate = true,
  canEditRecord,
  initialValues,
  beforeSubmit,
  modalWidth = 520,
  grid = false,
  layout = 'horizontal',
  labelWidth,
  labelCol,
  wrapperCol,
  rowProps,
  modalProps,
  search = false,
  pagination = false,
  rowSelection,
  scroll,
  extraToolBarButtons = [],
  cardStyle,
  actionRef: externalActionRef,
  hint,
  columnSettingsKey,
}: SettingTableTemplateProps<TRecord, TFormValues>) {
  const { message } = App.useApp();
  const internalActionRef = useRef<ActionType | undefined>(undefined);
  const actionRef = externalActionRef || internalActionRef;

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<TRecord | undefined>(
    undefined,
  );

  // 1. 处理操作列（若未自定义 option 列且具备修改权限，自动追加标准编辑列）
  const tableColumns = useMemo<ProColumns<TRecord>[]>(() => {
    const hasOptionColumn = columns.some((col) => col.valueType === 'option');
    if (hasOptionColumn || !canUpdate || !updateItem) {
      return columns;
    }

    const actionColumn: ProColumns<TRecord> = {
      title: '操作',
      key: 'action',
      valueType: 'option',
      width: 90,
      fixed: 'right',
      render: (_, record) =>
        canEditRecord && !canEditRecord(record) ? null : (
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => {
              setEditingRecord(record);
              setModalOpen(true);
            }}
          >
            编辑
          </Button>
        ),
    };

    return [...columns, actionColumn];
  }, [columns, canUpdate, canEditRecord, updateItem]);

  // 统一列设置：表格标识默认由实体名派生（业务视图级，不含实体 ID）。
  const columnSettings = useColumnSettings<ProColumns<TRecord>>({
    tableKey: columnSettingsKey ?? `setting:${entityName}`,
    columns: tableColumns,
    structuralKeys: ['action'],
  });

  // 2. 初始表单值
  const currentInitialValues = useMemo<Partial<TFormValues>>(() => {
    if (initialValues) {
      return initialValues(editingRecord);
    }
    return {} as Partial<TFormValues>;
  }, [initialValues, editingRecord]);

  // 3. 计算对齐的 Label 宽度（确保 '货物或应税劳务名称' 等长文本不会被截断或挤压）
  const defaultLabelWidth = labelWidth ?? (grid ? 145 : 140);
  const resolvedLabelCol = useMemo(() => {
    if (layout === 'vertical') return undefined;
    if (labelCol) return labelCol;
    return {
      flex:
        typeof defaultLabelWidth === 'number'
          ? `0 0 ${defaultLabelWidth}px`
          : defaultLabelWidth,
    };
  }, [layout, labelCol, defaultLabelWidth]);

  const resolvedWrapperCol = useMemo(() => {
    if (layout === 'vertical') return undefined;
    if (wrapperCol) return wrapperCol;
    return { flex: '1' };
  }, [layout, wrapperCol]);

  // 4. 提交处理
  const handleFinish = async (values: TFormValues) => {
    try {
      const submitData = beforeSubmit
        ? beforeSubmit(values, editingRecord)
        : values;

      if (editingRecord) {
        if (updateItem) {
          await updateItem(editingRecord, submitData);
          message.success(`${entityName}更新成功`);
        }
      } else {
        if (createItem) {
          await createItem(submitData);
          message.success(`${entityName}创建成功`);
        }
      }

      setModalOpen(false);
      actionRef.current?.reload();
      return true;
    } catch {
      // 错误由全局拦截器或底层抛出处理
      return false;
    }
  };

  return (
    <Card
      variant="borderless"
      style={{
        borderRadius: 8,
        border: '1px solid #f0f0f0',
        backgroundColor: '#ffffff',
        ...cardStyle,
      }}
      styles={{ body: { padding: '12px 16px' } }}
    >
      <ResponsiveProTable<TRecord>
        cardProps={false}
        tableAlertRender={false}
        tableAlertOptionRender={false}
        actionRef={actionRef}
        rowKey={rowKey}
        columns={columnSettings.columns}
        search={search ? undefined : false}
        options={{
          reload: true,
          density: true,
          setting: false,
        }}
        pagination={
          pagination === false
            ? false
            : typeof pagination === 'object'
              ? pagination
              : undefined
        }
        rowSelection={rowSelection || undefined}
        scroll={scroll}
        request={async (params) => {
          const res = await query(params);
          return toTableRequest(res);
        }}
        toolBarRender={() => [
          ...(hint
            ? [
                <HintTip
                  key="hint"
                  label={`${entityName}说明`}
                  content={hint}
                />,
              ]
            : []),
          columnSettings.entry,
          ...extraToolBarButtons,
          ...(canCreate && createItem
            ? [
                <Button
                  key="create-btn"
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => {
                    setEditingRecord(undefined);
                    setModalOpen(true);
                  }}
                >
                  新建{entityName}
                </Button>,
              ]
            : []),
        ]}
      />

      <GuardedModalForm<TFormValues>
        guardIdentity={editingRecord}
        title={editingRecord ? `编辑${entityName}` : `新建${entityName}`}
        open={modalOpen}
        initialValues={currentInitialValues}
        layout={layout}
        labelAlign="right"
        labelCol={resolvedLabelCol}
        wrapperCol={resolvedWrapperCol}
        grid={grid}
        rowProps={{ gutter: [24, 0], ...rowProps }}
        modalProps={{
          destroyOnHidden: true,
          width: modalWidth,
          onCancel: () => setModalOpen(false),
          ...modalProps,
        }}
        onOpenChange={setModalOpen}
        onFinish={handleFinish}
      >
        {renderFormItems(editingRecord)}
      </GuardedModalForm>
    </Card>
  );
}

export default SettingTableTemplate;
