import { ProFormTextArea } from '@ant-design/pro-components';
import { useMutation } from '@tanstack/react-query';
import { Alert, App } from 'antd';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import { GuardedModalForm } from '@/components/ui';
import { getRequestErrorMessage } from '@/requestErrorConfig';
import { orderServiceDeleteOrder } from '@/services/roncin/orderService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { DEFAULT_REQUEST_TIMEOUT } from '@/utils/requestTimeout';
import type { OrderKind } from '../order-kinds/types';

export type OrderDeleteDraftSnapshot = {
  id: string;
  orderNo: string;
  version: string;
  kind: OrderKind;
  organizationId: string;
};

type Props = {
  snapshot: OrderDeleteDraftSnapshot;
  submitDisabled: boolean;
  onClose: () => void;
  onDeleted: () => void;
};

const deleteFailureMessage = '删除草稿订单失败';

export function OrderDeleteDraftModal({
  snapshot,
  submitDisabled,
  onClose,
  onDeleted,
}: Props) {
  const { message } = App.useApp();
  const getOwnerSignal = useModalOwnerSignal();
  const deletion = useMutation({
    meta: { silent: true },
    mutationFn: ({ reason, signal }: { reason: string; signal: AbortSignal }) =>
      orderServiceDeleteOrder(
        { id: snapshot.id },
        { id: snapshot.id, expectedVersion: snapshot.version, reason },
        { skipErrorHandler: true, signal },
      ),
  });

  return (
    <GuardedModalForm<{ reason: string }>
      title="删除草稿订单"
      open
      submitTimeout={DEFAULT_REQUEST_TIMEOUT}
      modalProps={{ mask: { closable: false } }}
      submitter={{
        searchConfig: { submitText: '确认删除' },
        submitButtonProps: { danger: true, disabled: submitDisabled },
      }}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onFinish={async ({ reason }) => {
        const signal = getOwnerSignal();
        if (submitDisabled || signal.aborted) return false;

        try {
          const response = await deletion.mutateAsync({
            reason: reason.trim(),
            signal,
          });
          if (signal.aborted) return false;
          if (!isWriteResponse(response)) {
            message.error(response?.message || deleteFailureMessage);
            return false;
          }
        } catch (error) {
          if (!signal.aborted) {
            message.error(
              getRequestErrorMessage(
                error ?? {},
                getErrorMessage(error, deleteFailureMessage),
              ),
            );
          }
          return false;
        }

        onDeleted();
        return true;
      }}
    >
      <Alert
        type="warning"
        showIcon
        title={`确认永久删除草稿订单 ${snapshot.orderNo}？`}
        description="此操作不可撤销；若该主单仅被本订单引用，将同步释放主单号和分单号。已产生费用、附件、流转、放货、异常或锁定的订单无法删除。"
        style={{ marginBottom: 16 }}
      />
      <ProFormTextArea
        name="reason"
        label="删除原因"
        placeholder="请填写误建或删除原因（如：录错客户、主单号填错、重复建单）"
        rules={[
          {
            required: true,
            transform: (value?: string) => value?.trim(),
            max: 500,
            message: '请输入 1 至 500 字的删除原因',
          },
        ]}
      />
    </GuardedModalForm>
  );
}
