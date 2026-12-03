import {
  ProFormCheckbox,
  ProFormDigit,
  ProFormRadio,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { App, Col } from 'antd';
import { GuardedModalForm } from '@/components/ui/GuardedModalForm';
import { ProFormSearchableSelect } from '@/components/ui/searchable-select/SearchableSelect';
import { getErrorMessage } from '@/utils/errorMessage';
import type {
  BaseMasterDataItem,
  MasterDataFieldConfig,
  MasterDataTemplateProps,
} from './types';

function renderField(field: MasterDataFieldConfig, editing: boolean) {
  const choosing =
    field.type === 'select' ||
    field.type === 'radio' ||
    field.type === 'checkboxGroup';
  const prompt = `${choosing ? '请选择' : '请输入'}${field.label}`;
  const shared = {
    name: field.name,
    label: field.label,
    rules:
      field.rules ??
      (field.required ? [{ required: true, message: prompt }] : undefined),
    disabled: editing && field.disabledOnEdit,
    extra: field.extra,
  };
  const placeholder = field.placeholder || prompt;

  switch (field.type) {
    case 'select':
      return (
        <ProFormSearchableSelect
          {...shared}
          options={field.options}
          placeholder={placeholder}
        />
      );
    case 'number':
      return <ProFormDigit {...shared} placeholder={placeholder} />;
    case 'textarea':
      return (
        <ProFormTextArea
          {...shared}
          placeholder={placeholder}
          fieldProps={{ rows: 3 }}
        />
      );
    case 'checkboxGroup':
      return <ProFormCheckbox.Group {...shared} options={field.options} />;
    case 'radio':
      return <ProFormRadio.Group {...shared} options={field.options} />;
    default:
      return <ProFormText {...shared} placeholder={placeholder} />;
  }
}

type MasterDataFormModalProps<TFormValues> = Pick<
  MasterDataTemplateProps<BaseMasterDataItem, TFormValues>,
  'onCreate' | 'onUpdate'
> & {
  entityName: string;
  fields: MasterDataFieldConfig[];
  editingItem: BaseMasterDataItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function MasterDataFormModal<TFormValues>({
  entityName,
  fields,
  editingItem,
  open,
  onOpenChange,
  onCreate,
  onUpdate,
}: MasterDataFormModalProps<TFormValues>) {
  const { message } = App.useApp();
  const initialValues =
    editingItem ??
    Object.fromEntries(
      fields
        .filter((field) => field.initialValue !== undefined)
        .map((field) => [field.name, field.initialValue]),
    );

  const handleFormFinish = async (values: TFormValues) => {
    try {
      if (editingItem && onUpdate) {
        if ((await onUpdate(editingItem.id, values)) === false) return false;
        message.success('更新成功');
      } else if (onCreate) {
        if ((await onCreate(values)) === false) return false;
        message.success('创建成功');
      }
      return true;
    } catch (error) {
      message.error(getErrorMessage(error, '操作失败'));
      return false;
    }
  };

  return (
    <GuardedModalForm<TFormValues>
      guardIdentity={editingItem?.id}
      title={
        editingItem
          ? `编辑${entityName} - ${editingItem.code}`
          : `新增${entityName}`
      }
      open={open}
      initialValues={initialValues}
      onOpenChange={onOpenChange}
      onFinish={handleFormFinish}
      modalProps={{
        destroyOnHidden: true,
        mask: { closable: false },
        width: fields.some((field) => field.span && field.span < 24)
          ? 600
          : 520,
      }}
      layout="vertical"
      grid
      rowProps={{ gutter: [16, 0] }}
    >
      {fields.map((field) => (
        <Col span={field.span || 24} key={field.name}>
          {renderField(field, Boolean(editingItem))}
        </Col>
      ))}
    </GuardedModalForm>
  );
}
