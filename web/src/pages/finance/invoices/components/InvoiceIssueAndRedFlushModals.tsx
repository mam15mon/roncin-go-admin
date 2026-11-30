import { DatePicker, Form, Input } from 'antd';
import type { Dayjs } from 'dayjs';
import React from 'react';
import { GuardedModalForm } from '@/components/ui';

type RedFlushValues = {
  redInvoiceNo: string;
  redInvoiceDate: Dayjs;
  reason: string;
};

interface InvoiceRedFlushModalProps {
  submitting: boolean;
  redFlushTarget: API.FinanceInvoice;
  onCancel: () => void;
  onFinish: (values: RedFlushValues) => Promise<boolean>;
}

export function InvoiceRedFlushModal({
  submitting,
  redFlushTarget,
  onCancel,
  onFinish,
}: InvoiceRedFlushModalProps) {
  return (
    <GuardedModalForm<RedFlushValues>
      name="invoiceRedFlush"
      title={`红冲发票 ${redFlushTarget.taxInvoiceNo || ''}`}
      guardIdentity={redFlushTarget.id}
      open
      disabled={submitting}
      dateFormatter={false}
      modalProps={{
        closable: !submitting,
        keyboard: !submitting,
        mask: { closable: !submitting },
      }}
      submitter={{
        searchConfig: { submitText: '确认红冲' },
        submitButtonProps: { danger: true },
        resetButtonProps: { disabled: submitting },
      }}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      onFinish={onFinish}
    >
      <Form.Item
        name="redInvoiceNo"
        label="红字发票号码"
        rules={[{ required: true, message: '请输入红字发票号码' }]}
      >
        <Input maxLength={100} />
      </Form.Item>
      <Form.Item
        name="redInvoiceDate"
        label="红冲日期"
        rules={[{ required: true, message: '请选择红冲日期' }]}
      >
        <DatePicker />
      </Form.Item>
      <Form.Item
        name="reason"
        label="红冲原因"
        rules={[{ required: true, message: '请输入红冲原因' }]}
      >
        <Input.TextArea maxLength={500} rows={3} />
      </Form.Item>
    </GuardedModalForm>
  );
}
