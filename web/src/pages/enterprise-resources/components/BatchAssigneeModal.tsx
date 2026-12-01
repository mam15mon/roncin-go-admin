import { Alert, Form, Modal, Select } from 'antd';
import type { Dispatch, SetStateAction } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';

type BatchAssigneeModalProps = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  mode: 'assign' | 'remove';
  setMode: Dispatch<SetStateAction<'assign' | 'remove'>>;
  batchAssignees: string[];
  setBatchAssignees: Dispatch<SetStateAction<string[]>>;
  assigneeOptions: { label: string; value: string }[];
  searchAssignees: (keyword?: string) => void;
  onOk: () => void;
  selectedCount?: number;
  submitting?: boolean;
};

/** 批量维护关联人员弹窗。 */
export default function BatchAssigneeModal({
  open,
  setOpen,
  mode,
  setMode,
  batchAssignees,
  setBatchAssignees,
  assigneeOptions,
  searchAssignees,
  onOk,
  selectedCount,
  submitting,
}: BatchAssigneeModalProps) {
  const { markDirty } = useUnsavedChangesGuard({ enabled: open });
  return (
    <Modal
      title="批量维护关联人员"
      open={open}
      width={520}
      confirmLoading={submitting}
      okButtonProps={{ disabled: !batchAssignees.length }}
      onOk={onOk}
      onCancel={() => setOpen(false)}
    >
      <Alert
        type={mode === 'remove' ? 'warning' : 'info'}
        showIcon
        title={`${selectedCount === undefined ? '将' : `已选择 ${selectedCount} 条资源，将`}批量${mode === 'remove' ? '移除' : '关联'}所选人员`}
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
              { label: '关联所选人员', value: 'assign' },
              { label: '移除所选人员', value: 'remove' },
            ]}
          />
        </Form.Item>
        <Form.Item label="关联人员">
          <Select
            style={{ width: '100%' }}
            mode="multiple"
            showSearch={{
              filterOption: false,
              onSearch: (value) => void searchAssignees(value),
            }}
            options={assigneeOptions}
            value={batchAssignees}
            onChange={(values) => {
              setBatchAssignees(values);
              markDirty();
            }}
            placeholder="搜索并选择当前组织人员"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
