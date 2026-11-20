import {
  type ActionType,
  ModalForm,
  ProFormSelect,
  ProFormText,
  ProFormTextArea,
} from '@ant-design/pro-components';
import { App, Button, Popconfirm } from 'antd';
import { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { ResponsiveProTable } from '@/components/ui';
import {
  settlementServiceCreateCommissionManualAdjustment,
  settlementServiceDeleteCommissionManualAdjustment,
  settlementServiceListCommissionEmployees,
  settlementServiceListCommissionManualAdjustments,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
} from '@/utils/api';
import { formatAmount, formatDate } from '@/utils/format';
import { generateUUID } from '@/utils/uuid';

export default function CommissionManualAdjustments() {
  const access = useAccess();
  const { initialState } = useInitialState();
  const { message } = App.useApp();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const enabled = Boolean(
    initialState?.currentUser?.id &&
      access.canOperateOrganization(organizationId),
  );
  const canManage = enabled && access.canManageFinanceCommissions;
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(generateUUID);
  return (
    <>
      <ResponsiveProTable<API.FinanceCommissionManualAdjustment>
        actionRef={actionRef}
        rowKey="id"
        search={false}
        headerTitle="手工奖惩"
        toolBarRender={() =>
          canManage
            ? [
                <Button
                  key="create"
                  type="primary"
                  onClick={() => setOpen(true)}
                >
                  登记奖惩
                </Button>,
              ]
            : []
        }
        request={async (p) =>
          enabled
            ? toTableRequest(
                await settlementServiceListCommissionManualAdjustments({
                  organizationId,
                  page: p.current,
                  pageSize: p.pageSize,
                }),
              )
            : { data: [], success: false, total: 0 }
        }
        columns={[
          { title: '员工', dataIndex: 'employeeName' },
          {
            title: '方向',
            dataIndex: 'direction',
            renderText: (v) => (v === 'DECREASE' ? '扣减' : '奖励'),
          },
          {
            title: '金额',
            dataIndex: 'amount',
            align: 'right',
            renderText: (v) => formatAmount(v),
          },
          { title: '币种', dataIndex: 'baseCurrency' },
          { title: '原因', dataIndex: 'reason' },
          {
            title: '登记时间',
            dataIndex: 'createdAt',
            renderText: (v) => formatDate(v, 'minute'),
          },
          {
            title: '操作',
            valueType: 'option',
            render: (_, r) =>
              canManage ? (
                <Popconfirm
                  title="删除这笔奖惩？"
                  disabled={!r.canDelete}
                  onConfirm={async () => {
                    if (!r.id) return;
                    const response =
                      await settlementServiceDeleteCommissionManualAdjustment({
                        id: r.id,
                        expectedVersion: r.version,
                      });
                    if (!isWriteResponse(response))
                      throw new Error('删除未完成');
                    actionRef.current?.reload();
                  }}
                >
                  <Button
                    type="link"
                    danger
                    disabled={!r.canDelete}
                    title={r.canDelete ? undefined : '已纳入申请，请先处理申请'}
                  >
                    删除
                  </Button>
                </Popconfirm>
              ) : null,
          },
        ]}
      />
      <ModalForm<{
        employeeId: string;
        direction: string;
        amount: string;
        reason: string;
      }>
        title="登记手工奖惩"
        open={open}
        onOpenChange={setOpen}
        initialValues={{ direction: 'INCREASE' }}
        modalProps={{ destroyOnHidden: true }}
        onFinish={async (values) => {
          if (!canManage || !organizationId) return false;
          const r = await settlementServiceCreateCommissionManualAdjustment({
            ...values,
            organizationId,
            idempotencyKey: key,
          });
          if (!isWriteResponse(r, true)) return false;
          setKey(generateUUID());
          message.success('奖惩已登记');
          actionRef.current?.reload();
          return true;
        }}
      >
        <ProFormSelect
          name="employeeId"
          label="员工"
          showSearch={{ filterOption: false }}
          debounceTime={300}
          params={{ organizationId }}
          request={async ({ keyWords }) => {
            if (!open || !canManage || !organizationId) return [];
            const response = await settlementServiceListCommissionEmployees({
              page: 1,
              pageSize: 20,
              keyword: keyWords,
              organizationId,
            });
            return (
              ensureListResponse(response, '员工加载失败').data ?? []
            ).map((e) => ({
              label: e.displayName,
              value: e.id,
            }));
          }}
          rules={[{ required: true }]}
        />
        <ProFormSelect
          name="direction"
          label="方向"
          options={[
            { label: '奖励', value: 'INCREASE' },
            { label: '扣减', value: 'DECREASE' },
          ]}
          rules={[{ required: true }]}
        />
        <ProFormText
          name="amount"
          label="金额"
          rules={[
            { required: true },
            { pattern: /^\d+(\.\d{1,8})?$/, message: '请输入正数金额' },
          ]}
        />
        <ProFormTextArea
          name="reason"
          label="原因"
          rules={[{ required: true }]}
        />
      </ModalForm>
    </>
  );
}
