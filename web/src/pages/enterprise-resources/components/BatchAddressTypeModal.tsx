import { Alert, Checkbox, Form, Modal, Select } from 'antd';
import type { Dispatch, SetStateAction } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { addressTypes } from '../resourceConstants';

type BatchAddressTypeModalProps = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  mode: 'assign' | 'remove';
  setMode: Dispatch<SetStateAction<'assign' | 'remove'>>;
  batchAddressTypes: number[];
  setBatchAddressTypes: Dispatch<SetStateAction<number[]>>;
  onOk: () => void;
  selectedCount?: number;
  submitting?: boolean;
};

/** 批量维护地址类型弹窗。 */
export default function BatchAddressTypeModal({
  open,
  setOpen,
  mode,
  setMode,
  batchAddressTypes,
  setBatchAddressTypes,
  onOk,
  selectedCount,
  submitting,
}: BatchAddressTypeModalProps) {
  const { markDirty } = useUnsavedChangesGuard({ enabled: open });
  return (
    <Modal
      title="批量维护地址类型"
      open={open}
      width={520}
      confirmLoading={submitting}
      okButtonProps={{ disabled: !batchAddressTypes.length }}
      onOk={onOk}
      onCancel={() => setOpen(false)}
    >
      <Alert
        type={mode === 'remove' ? 'warning' : 'info'}
        showIcon
        title={`${selectedCount === undefined ? '将' : `已选择 ${selectedCount} 条资源，将`}批量${mode === 'remove' ? '移除' : '关联'}所选类型`}
        style={{ marginBottom: 16 }}
      />
      <Form layout="vertical">
        <Form.Item label="操作方式">
          <Select
            style={{ width: '100%' }}
            value={mode}
            onChange={(value) => {
              setMode(value);
              markDirty();
            }}
            options={[
              { label: '分配所选类型', value: 'assign' },
              { label: '移除所选类型', value: 'remove' },
            ]}
          />
        </Form.Item>
        <Form.Item label="地址类型">
          <div
            style={{
              border: '1px solid #f0f0f0',
              borderRadius: 8,
              padding: 12,
            }}
          >
            <Checkbox.Group
              options={addressTypes}
              value={batchAddressTypes}
              onChange={(values) => {
                setBatchAddressTypes(values as number[]);
                markDirty();
              }}
            />
          </div>
        </Form.Item>
      </Form>
    </Modal>
  );
}
