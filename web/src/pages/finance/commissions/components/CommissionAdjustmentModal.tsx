import type { ProFormInstance } from '@ant-design/pro-components';
import { ProFormDigit, ProFormTextArea } from '@ant-design/pro-components';
import { Alert, App } from 'antd';
import React, { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  CollapsibleNotesField,
  GuardedModalForm,
  MODAL_SIZE,
  ProFormSearchableSelect,
} from '@/components/ui';
import { settlementServiceCreateCommissionAdjustment } from '@/services/roncin/settlementService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { generateUUID } from '@/utils/uuid';
import { type AdjustmentValues, decimalText } from '../types';

type CommissionAdjustmentModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail?: API.FinanceCommission;
  onSuccess: () => void;
};

export default function CommissionAdjustmentModal({
  open,
  onOpenChange,
  detail,
  onSuccess,
}: CommissionAdjustmentModalProps) {
  const { message } = App.useApp();
  const { initialState } = useInitialState();
  const access = useAccess();
  const canManage = Boolean(
    initialState?.currentUser?.id &&
      access.canManageFinanceCommissions &&
      access.canOperateOrganization(detail?.organizationId),
  );
  const formRef = useRef<ProFormInstance | undefined>(undefined);
  const [adjustmentIdempotencyKey] = useState(() => generateUUID());

  return (
    <GuardedModalForm<AdjustmentValues>
      guardIdentity={detail?.id}
      formRef={formRef}
      title={`新增提成调整${detail?.commissionNo ? ` · ${detail.commissionNo}` : ''}`}
      open={open}
      width={MODAL_SIZE.MD}
      disabled={!canManage}
      initialValues={{ direction: 'INCREASE' }}
      modalProps={{
        destroyOnHidden: true,
        onCancel: () => onOpenChange(false),
      }}
      onFinish={async (values) => {
        if (!detail?.id || !canManage) return false;
        try {
          const writeResponse1 =
            await settlementServiceCreateCommissionAdjustment(
              { commissionId: detail.id },
              {
                commissionId: detail.id,
                orderId: values.orderId,
                direction: values.direction,
                amount: String(values.amount),
                reason: values.reason,
                note: values.note,
                idempotencyKey: adjustmentIdempotencyKey,
              },
            );
          if (!isWriteResponse(writeResponse1, true)) return false;
          message.success('提成调整草稿已创建');
          onOpenChange(false);
          onSuccess();
          return true;
        } catch (error) {
          message.error(getErrorMessage(error, '提成调整创建失败'));
          return false;
        }
      }}
    >
      <Alert
        type="warning"
        showIcon
        title="原始提成不会被修改"
        description="请选择产生差异的具体订单。增提或冲减会形成独立编号，并保留确认、发放/扣回和取消轨迹。冲减金额不能使有效提成小于零。"
        style={{ marginBottom: 16 }}
      />
      <ProFormSearchableSelect
        name="orderId"
        label="归属订单"
        rules={[{ required: true, message: '请选择调整归属订单' }]}
        options={(detail?.lines || []).map((line) => ({
          label: `${line.orderNo}｜原始提成 ${decimalText(line.commissionAmount)} ${line.baseCurrency}`,
          value: line.orderId,
        }))}
      />
      <ProFormSearchableSelect
        name="direction"
        label="调整方向"
        rules={[{ required: true }]}
        options={[
          { label: '增提（增加应发提成）', value: 'INCREASE' },
          { label: '冲减（减少应发提成）', value: 'DECREASE' },
        ]}
      />
      <ProFormDigit
        name="amount"
        label={`调整金额（${detail?.baseCurrency || ''}）`}
        min={0.00000001}
        fieldProps={{
          precision: 8,
          stringMode: true,
        }}
        rules={[{ required: true, message: '请输入大于 0 的调整金额' }]}
      />
      <ProFormTextArea
        name="reason"
        label="调整原因"
        fieldProps={{ maxLength: 500, showCount: true }}
        rules={[{ required: true, message: '请输入调整原因' }]}
      />
      <CollapsibleNotesField
        name="note"
        label="补充备注"
        placeholder="请输入补充备注"
        maxLength={500}
      />
    </GuardedModalForm>
  );
}
