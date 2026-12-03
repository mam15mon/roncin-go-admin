import { ProFormTextArea } from '@ant-design/pro-components';
import { Alert, Form } from 'antd';
import React from 'react';
import { GuardedModalForm } from '@/components/ui';
import { PartnerRoleType } from '@/enums.generated';
import { PartnerQuickCreateSelect } from '@/features/partners';
import { PAYABLE, RECEIVABLE } from './feeConstants';
import type { OrderFeeTableTabsProps } from './orderFeeTableTypes';
import type { OrderFeeBulkActions } from './useOrderFeeBulkActions';

export function OrderFeeBulkModals({
  orderId,
  feeWritesDisabled,
  settlementParties,
  actions: {
    bulkActionContext,
    closeBulkAction,
    getSelectedIds,
    removeFees,
    updateSettlementParty,
  },
}: Pick<
  OrderFeeTableTabsProps,
  'orderId' | 'feeWritesDisabled' | 'settlementParties'
> & {
  actions: OrderFeeBulkActions;
}) {
  const direction = bulkActionContext?.direction;
  const count = getSelectedIds(direction ?? PAYABLE).length;
  const label = direction === RECEIVABLE ? '应收' : '应付';

  return (
    <>
      {/* 批量修改结算单位 */}
      <GuardedModalForm<{ settlementPartyId: string }>
        open={bulkActionContext?.type === 'settlementParty'}
        onOpenChange={(open) => !open && closeBulkAction()}
        title={`批量修改结算单位（已选 ${count} 笔${label}费用）`}
        width={480}
        modalProps={{ destroyOnHidden: true }}
        submitter={{
          searchConfig: { submitText: '确定修改', resetText: '取消' },
        }}
        onFinish={updateSettlementParty}
      >
        <Form.Item
          name="settlementPartyId"
          label="结算单位"
          rules={[{ required: true, message: '请选择结算单位' }]}
        >
          <PartnerQuickCreateSelect
            sessionIdentity={`${orderId}:bulk-settlement:${bulkActionContext?.direction}`}
            active={bulkActionContext?.type === 'settlementParty'}
            disabled={feeWritesDisabled}
            defaultRole={
              bulkActionContext?.direction === RECEIVABLE
                ? PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER
                : PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER
            }
            placeholder="请选择新的结算单位"
            options={(settlementParties || []).map((p) => ({
              label: p.name ?? '',
              value: p.id ?? '',
              code: p.code,
            }))}
          />
        </Form.Item>
      </GuardedModalForm>

      {/* 批量删除费用 */}
      <GuardedModalForm<{ reason?: string }>
        open={bulkActionContext?.type === 'remove'}
        onOpenChange={(open) => !open && closeBulkAction()}
        title={`批量删除费用（已选 ${count} 笔${label}费用）`}
        width={520}
        modalProps={{ destroyOnHidden: true }}
        submitter={{
          searchConfig: { submitText: '删除', resetText: '取消' },
          submitButtonProps: { danger: true },
        }}
        onFinish={removeFees}
      >
        <Alert
          type="warning"
          showIcon
          title={`将删除 ${count} 笔${label}费用`}
          description="删除为物理删除且整批原子执行，任一笔失败则全部回滚；已进入账单的费用需先删除对应账单。"
        />
        <ProFormTextArea
          name="reason"
          label="删除原因（选填）"
          placeholder="请输入删除原因，仅写入审计明细（最长 500 字）"
          fieldProps={{ rows: 3, maxLength: 500, showCount: true }}
        />
      </GuardedModalForm>
    </>
  );
}
