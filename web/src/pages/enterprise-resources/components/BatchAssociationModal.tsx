import { Alert, Form, Modal } from 'antd';
import type { Dispatch, SetStateAction } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { PartnerQuickCreateSelect } from '@/features/partners';

type BatchAssociationModalProps = {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  mode: 'link' | 'unlink';
  partners: string[];
  setPartners: Dispatch<SetStateAction<string[]>>;
  partnerOptions: { label: string; value: string }[];
  searchPartners: (keyword?: string) => void;
  onOk: () => void;
  selectedCount?: number;
  submitting?: boolean;
};

/** 批量关联 / 解除关联企业弹窗。 */
export default function BatchAssociationModal({
  open,
  setOpen,
  mode,
  partners,
  setPartners,
  partnerOptions,
  searchPartners,
  onOk,
  selectedCount,
  submitting,
}: BatchAssociationModalProps) {
  const { markDirty } = useUnsavedChangesGuard({ enabled: open });
  return (
    <Modal
      title={mode === 'link' ? '批量关联企业' : '批量解除企业关联'}
      open={open}
      width={520}
      confirmLoading={submitting}
      okButtonProps={{ disabled: !partners.length }}
      onOk={onOk}
      onCancel={() => setOpen(false)}
    >
      <Alert
        type={mode === 'link' ? 'info' : 'warning'}
        showIcon
        title={`${selectedCount === undefined ? '将' : `已选择 ${selectedCount} 条资源，将`}为其批量${mode === 'link' ? '关联' : '解除关联'}以下企业`}
        style={{ marginBottom: 16 }}
      />
      <Form layout="vertical">
        <Form.Item label="目标企业" extra="搜索并选择需要操作的企业">
          <PartnerQuickCreateSelect<string[]>
            sessionIdentity={`batch-association:${mode}`}
            active={open}
            allowCreate={mode === 'link'}
            createLabel="快捷新增关联企业"
            style={{ width: '100%' }}
            mode="multiple"
            showSearch={{
              filterOption: false,
              onSearch: (value) => void searchPartners(value),
            }}
            options={partnerOptions}
            value={partners}
            onChange={(values) => {
              setPartners(values);
              markDirty();
            }}
            placeholder="搜索并选择企业"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
