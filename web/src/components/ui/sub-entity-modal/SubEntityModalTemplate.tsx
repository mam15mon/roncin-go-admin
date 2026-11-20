import { PlusOutlined } from '@ant-design/icons';
import type {
  ActionType,
  ProColumns,
  ProFormInstance,
} from '@ant-design/pro-components';
import { App, Button, Space } from 'antd';
import React, {
  forwardRef,
  type ReactNode,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { GuardedModalForm } from '@/components/ui/GuardedModalForm';
import { isWriteResponse, toTableRequest } from '@/utils/api';
import { AsyncPopconfirm } from '../async-popconfirm';
import { BusinessModal } from '../business-modal';
import { useColumnSettings } from '../column-settings';
import type { ModalSizeKey } from '../dialog-sizes';
import { ResponsiveProTable } from '../responsive-table';

export type SubEntityModalRef<
  TParent extends { id?: string | number } = { id?: string | number },
> = {
  open: (parent: TParent) => void;
  close: () => void;
  reload: () => void;
};

export interface SubEntityModalTemplateProps<
  TItem extends { id?: string | number },
  TParent extends { id?: string | number } = { id?: string | number },
  TFormValues = Record<string, unknown>,
> {
  entityName: string;
  title?: string | ((parent?: TParent) => ReactNode);
  /** 列表弹窗宽度档位，默认 XL。 */
  size?: ModalSizeKey;
  canCreate?: boolean;
  canUpdate?: boolean;
  canRemove?: boolean;
  columns: ProColumns<TItem>[];
  hideDefaultActions?: boolean;
  actionColumnWidth?: number;
  fetchList: (
    parent: TParent,
  ) => Promise<{ data?: TItem[]; success?: boolean }>;
  createItem?: (values: TFormValues, parent: TParent) => Promise<unknown>;
  updateItem?: (
    item: TItem,
    values: TFormValues,
    parent: TParent,
  ) => Promise<unknown>;
  removeItem?: (item: TItem, parent: TParent) => Promise<unknown>;
  initialValues?: (
    item?: TItem,
    parent?: TParent,
  ) => TFormValues | Promise<TFormValues>;
  renderFormItems: (
    item?: TItem,
    formRef?: React.RefObject<ProFormInstance | undefined>,
    parent?: TParent,
  ) => ReactNode;
  modalWidth?: number;
  onOpen?: (parent: TParent) => void;
  extraToolbar?: (
    parent?: TParent,
    actionRef?: React.RefObject<ActionType | undefined>,
  ) => ReactNode[];
  /** 统一列设置表格标识（业务视图级）；缺省由实体名派生。 */
  columnSettingsKey?: string;
}

export function SubEntityModalTemplateInner<
  TItem extends { id?: string | number },
  TParent extends { id?: string | number } = { id?: string | number },
  TFormValues = Record<string, unknown>,
>(
  {
    entityName,
    title,
    size = 'XL',
    canCreate = true,
    canUpdate = true,
    canRemove = true,
    columns,
    hideDefaultActions = false,
    actionColumnWidth = 120,
    fetchList,
    createItem,
    updateItem: updateItemProp,
    removeItem,
    initialValues,
    renderFormItems,
    modalWidth = 560,
    onOpen,
    extraToolbar,
    columnSettingsKey,
  }: SubEntityModalTemplateProps<TItem, TParent, TFormValues>,
  ref: React.ForwardedRef<SubEntityModalRef<TParent>>,
) {
  const { message } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const formRef = useRef<ProFormInstance | undefined>(undefined);

  const [listOpen, setListOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [parentRecord, setParentRecord] = useState<TParent>();
  const [editingItem, setEditingItem] = useState<TItem>();

  useImperativeHandle(ref, () => ({
    open: (parent: TParent) => {
      setParentRecord(parent);
      setListOpen(true);
      onOpen?.(parent);
    },
    close: () => {
      setListOpen(false);
      setParentRecord(undefined);
    },
    reload: () => {
      actionRef.current?.reload();
    },
  }));

  const openCreate = () => {
    setEditingItem(undefined);
    formRef.current?.resetFields();
    setModalOpen(true);
  };

  const openEdit = (record: TItem) => {
    setEditingItem(record);
    if (initialValues) {
      const initVals = initialValues(record, parentRecord);
      if (initVals instanceof Promise) {
        initVals.then((vals) => formRef.current?.setFieldsValue(vals));
      } else {
        formRef.current?.setFieldsValue(initVals);
      }
    }
    setModalOpen(true);
  };

  const resolvedColumns = React.useMemo(() => {
    if (hideDefaultActions || (!canUpdate && !canRemove)) {
      return columns;
    }

    const actionCol: ProColumns<TItem> = {
      title: '操作',
      key: 'action',
      valueType: 'option',
      width: actionColumnWidth,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          {canUpdate && updateItemProp && (
            <Button type="link" size="small" onClick={() => openEdit(record)}>
              编辑
            </Button>
          )}
          {canRemove && removeItem && (
            <AsyncPopconfirm
              title={`确定移除该${entityName}？`}
              onConfirm={async () => {
                if (!parentRecord) return false;
                const removed = await removeItem(record, parentRecord);
                if (!isWriteResponse(removed)) return false;
                message.success(`移除${entityName}成功`);
                actionRef.current?.reload();
                return true;
              }}
            >
              <Button type="link" danger size="small">
                删除
              </Button>
            </AsyncPopconfirm>
          )}
        </Space>
      ),
    };

    return [...columns, actionCol];
  }, [
    columns,
    hideDefaultActions,
    canUpdate,
    canRemove,
    actionColumnWidth,
    updateItemProp,
    removeItem,
    entityName,
    parentRecord,
    message,
  ]);

  // 统一列设置：同一业务视图在不同订单间共享偏好，不按实体 ID 隔离。
  const columnSettings = useColumnSettings<ProColumns<TItem>>({
    tableKey: columnSettingsKey ?? `orders:sub-entity:${entityName}`,
    columns: resolvedColumns,
    structuralKeys: ['action'],
  });

  const computedTitle = React.useMemo(() => {
    if (typeof title === 'function') {
      return title(parentRecord);
    }
    if (title) return title;
    return `${entityName}管理`;
  }, [title, entityName, parentRecord]);

  return (
    <>
      <BusinessModal
        title={computedTitle}
        open={listOpen}
        size={size}
        onClose={() => {
          setListOpen(false);
          setParentRecord(undefined);
        }}
      >
        {parentRecord && (
          <ResponsiveProTable<TItem>
            actionRef={actionRef}
            rowKey="id"
            columns={columnSettings.columns}
            bordered
            search={false}
            pagination={false}
            options={{
              reload: true,
              density: true,
              setting: false,
            }}
            request={async () => {
              const response = await fetchList(parentRecord);
              return toTableRequest(response);
            }}
            toolBarRender={() => [
              columnSettings.entry,
              ...(extraToolbar ? extraToolbar(parentRecord, actionRef) : []),
              canCreate && createItem && (
                <Button
                  key="create"
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={openCreate}
                >
                  添加{entityName}
                </Button>
              ),
            ]}
          ></ResponsiveProTable>
        )}
      </BusinessModal>

      <GuardedModalForm<TFormValues>
        guardIdentity={editingItem}
        title={editingItem ? `编辑${entityName}` : `添加${entityName}`}
        open={modalOpen}
        formRef={formRef}
        initialValues={
          editingItem && initialValues
            ? (initialValues(editingItem, parentRecord) as Record<
                string,
                unknown
              >)
            : undefined
        }
        modalProps={{
          destroyOnHidden: true,
          width: modalWidth,
          onCancel: () => setModalOpen(false),
        }}
        onOpenChange={setModalOpen}
        onFinish={async (values) => {
          if (!parentRecord) return false;
          if (editingItem && updateItemProp) {
            const response = await updateItemProp(
              editingItem,
              values,
              parentRecord,
            );
            if (!isWriteResponse(response, true)) return false;
            message.success(`更新${entityName}成功`);
          } else if (createItem) {
            const response = await createItem(values, parentRecord);
            if (!isWriteResponse(response, true)) return false;
            message.success(`添加${entityName}成功`);
          }
          setModalOpen(false);
          actionRef.current?.reload();
          return true;
        }}
      >
        {renderFormItems(editingItem, formRef, parentRecord)}
      </GuardedModalForm>
    </>
  );
}

export const SubEntityModalTemplate = forwardRef(
  SubEntityModalTemplateInner,
) as <
  TItem extends { id?: string | number },
  TParent extends { id?: string | number } = { id?: string | number },
  TFormValues = Record<string, unknown>,
>(
  props: SubEntityModalTemplateProps<TItem, TParent, TFormValues> & {
    ref?: React.ForwardedRef<SubEntityModalRef<TParent>>;
  },
) => React.ReactElement;

export default SubEntityModalTemplate;
