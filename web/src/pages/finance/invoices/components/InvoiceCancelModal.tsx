import { Alert, Form, type FormInstance, Input, Modal } from 'antd';
import React from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { FinanceInvoiceStatus } from '@/enums.generated';
import {
  invoiceVoidTaxConditionNotice,
  invoiceVoidTitle,
} from './invoiceConstants';

type CancelValues = { reason: string };

interface InvoiceCancelModalProps {
  open: boolean;
  submitting: boolean;
  cancelForm: FormInstance<CancelValues>;
  cancelTarget?: API.FinanceInvoice;
  onCancel: () => void;
  onOk: () => Promise<unknown>;
}

/** 已开具发票作废前确认线下税务条件。 */
export default function InvoiceCancelModal({
  open,
  submitting,
  cancelForm,
  cancelTarget,
  onCancel,
  onOk,
}: InvoiceCancelModalProps) {
  const { markDirty } = useUnsavedChangesGuard({
    enabled: open,
    identity: cancelTarget?.id,
  });
  const issued =
    cancelTarget?.status === FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED;
  return (
    <Modal
      title={invoiceVoidTitle(cancelTarget?.direction)}
      open={open}
      confirmLoading={submitting}
      okButtonProps={{ danger: true, disabled: !issued }}
      okText="确认作废"
      cancelText="再想想"
      onCancel={onCancel}
      onOk={() => {
        if (issued) void onOk();
      }}
    >
      <Alert
        type="warning"
        showIcon
        title="线下税务条件确认"
        description={invoiceVoidTaxConditionNotice}
        style={{ marginBottom: 16 }}
      />
      <Form form={cancelForm} layout="vertical" onValuesChange={markDirty}>
        <Form.Item
          name="reason"
          label="作废原因"
          rules={[{ required: true, message: '请输入作废原因' }]}
        >
          <Input.TextArea
            autoFocus
            maxLength={500}
            showCount
            rows={3}
            placeholder="请输入作废原因（必填）"
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
