import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Space, Statistic } from 'antd';
import Decimal from 'decimal.js';
import { useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { BusinessModal, SectionCard } from '@/components/ui';
import { MonthlyLines } from '@/features/finance/commission-monthly';
import {
  workbenchServiceGetMyCommissionEstimate,
  workbenchServicePreviewMyCommissionApplication,
  workbenchServiceSubmitMyCommissionApplication,
} from '@/services/roncin/workbenchService';
import { isWriteResponse } from '@/utils/api';
import { formatAmount } from '@/utils/format';
import MyApplicationHistoryModal from './MyApplicationHistoryModal';

type Props = { onOverviewRefresh: () => Promise<void> };
export default function MyApplicationCard({ onOverviewRefresh }: Props) {
  const { initialState } = useInitialState();
  const access = useAccess();
  const { message, modal } = App.useApp();
  const client = useQueryClient();
  const org = initialState?.currentUser?.currentOrganization?.id;
  const enabled = Boolean(
    initialState?.currentUser?.id && access.canOperateOrganization(org),
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [estimateOpen, setEstimateOpen] = useState(false);
  const estimate = useQuery({
    queryKey: ['monthly-commission', 'estimate', org],
    enabled,
    queryFn: async () => {
      const r = await workbenchServiceGetMyCommissionEstimate();
      if (!r.data) throw new Error('预估加载失败');
      return r.data;
    },
  });
  const preview = useQuery({
    queryKey: ['monthly-commission', 'preview', org],
    enabled: enabled && previewOpen,
    queryFn: async () => {
      const r = await workbenchServicePreviewMyCommissionApplication();
      if (!r.data) throw new Error('申请预览失败');
      return r.data;
    },
  });
  const negative = new Decimal(
    preview.data?.totalCommissionAmount || 0,
  ).isNegative();
  const submit = useMutation({
    mutationFn: async () => {
      const r = await workbenchServiceSubmitMyCommissionApplication({});
      if (!isWriteResponse(r, true)) throw new Error('申请提交失败');
    },
    onSuccess: async () => {
      message.success('申请已提交');
      setPreviewOpen(false);
      await client.invalidateQueries({ queryKey: ['monthly-commission'] });
      await onOverviewRefresh();
    },
  });
  return (
    <SectionCard
      title="我的提成"
      extra={
        <Space>
          <Button onClick={() => setHistoryOpen(true)}>申请记录</Button>
          <Button
            type="primary"
            disabled={!enabled}
            onClick={() => setPreviewOpen(true)}
          >
            预览本次申请
          </Button>
        </Space>
      }
    >
      {estimate.isError ? (
        <Alert
          type="error"
          title="预估加载失败"
          action={<Button onClick={() => void estimate.refetch()}>重试</Button>}
        />
      ) : (
        <Statistic
          title={`本月预估（${estimate.data?.baseCurrency || '-'}）`}
          value={formatAmount(estimate.data?.totalCommissionAmount)}
          loading={estimate.isPending}
        />
      )}
      <Button type="link" onClick={() => setEstimateOpen(true)}>
        查看累计明细
      </Button>
      <BusinessModal
        open={estimateOpen}
        onClose={() => setEstimateOpen(false)}
        title="本月提成预估"
        size="XL"
      >
        <MonthlyLines lines={estimate.data?.lines || []} />
      </BusinessModal>
      <BusinessModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="提交月度提成申请"
        size="XL"
        footer={
          <Button
            type="primary"
            loading={submit.isPending}
            disabled={
              !preview.isSuccess || !preview.data?.lines?.length || negative
            }
            onClick={() =>
              modal.confirm({
                title: '按当前金额提交申请？',
                content: `截止 ${preview.data?.coverageTo || '-'}，合计 ${formatAmount(preview.data?.totalCommissionAmount)} ${preview.data?.baseCurrency || ''}`,
                onOk: () => submit.mutateAsync(),
              })
            }
          >
            提交申请
          </Button>
        }
      >
        {preview.isError ? (
          <Alert
            type="error"
            title="申请预览失败"
            action={
              <Button onClick={() => void preview.refetch()}>重试</Button>
            }
          />
        ) : (
          <>
            <p>
              截至 {preview.data?.coverageTo || '-'}，本次合计{' '}
              {formatAmount(preview.data?.totalCommissionAmount)}{' '}
              {preview.data?.baseCurrency}。负数会抵扣其他订单提成。
            </p>
            {negative && (
              <Alert type="info" title="本期应发为负，将在以后的申请中抵扣" />
            )}
            <MonthlyLines lines={preview.data?.lines || []} />
          </>
        )}
      </BusinessModal>
      {historyOpen && (
        <MyApplicationHistoryModal
          open
          onClose={() => setHistoryOpen(false)}
          baseCurrency={estimate.data?.baseCurrency}
          onResubmitted={async () => {
            await client.invalidateQueries({
              queryKey: ['monthly-commission'],
            });
            await onOverviewRefresh();
          }}
        />
      )}
    </SectionCard>
  );
}
