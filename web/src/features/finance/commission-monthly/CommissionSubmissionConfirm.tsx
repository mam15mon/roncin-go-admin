import { useMutation } from '@tanstack/react-query';
import { Alert, App, Button, Descriptions } from 'antd';
import { BusinessModal } from '@/components/ui';
import {
  workbenchServiceResubmitMyCommissionApplication,
  workbenchServiceSubmitMyCommissionApplication,
} from '@/services/roncin/workbenchService';
import { isWriteResponse } from '@/utils/api';
import { formatDate } from '@/utils/format';
import { amountWithCurrency } from './applicationDisplay';
import {
  previewBlockReason,
  useRefreshMyCommission,
  useResubmissionPreview,
} from './useMyCommission';

type Props = {
  month: string;
  application?: API.WorkbenchMyCommissionApplication;
  preview?: API.FinanceCommissionEstimate;
  onClose: () => void;
};

export function CommissionSubmissionConfirm({
  month,
  application,
  preview,
  onClose,
}: Props) {
  const { message } = App.useApp();
  const refresh = useRefreshMyCommission();
  const recalculation = useResubmissionPreview(
    application?.id,
    application?.version,
  );
  const estimate = application ? recalculation.data : preview;
  const loading = Boolean(application && recalculation.isFetching);
  const error = Boolean(application && recalculation.isError);
  const blockReason = previewBlockReason(estimate);
  const submit = useMutation({
    mutationFn: async () => {
      if (application && (!application.id || !application.version))
        throw new Error('申请信息不完整');
      const response = application
        ? await workbenchServiceResubmitMyCommissionApplication({
            applicationId: application.id ?? '',
            expectedVersion: application.version ?? '',
          })
        : await workbenchServiceSubmitMyCommissionApplication({});
      if (!isWriteResponse(response, true)) throw new Error('提交未完成');
    },
    meta: { silent: true },
    onSuccess: async () => {
      message.success(
        application ? '申请已重新提交，等待财务审批' : '申请已提交',
      );
      await refresh();
      onClose();
    },
    onError: () => {
      void refresh();
    },
  });
  const canSubmit =
    estimate?.lines?.length && !blockReason && !error && !loading;

  return (
    <BusinessModal
      open
      size="SM"
      title={application ? '确认重新提交提成申请' : '确认提成申请'}
      closeText="取消"
      onClose={() => {
        if (!submit.isPending) onClose();
      }}
      footer={
        <Button
          type="primary"
          loading={submit.isPending}
          disabled={!canSubmit}
          onClick={() => submit.mutate()}
        >
          {application ? '确认重新提交' : '确认提交'}
        </Button>
      }
    >
      {error ? (
        <Alert
          showIcon
          type="error"
          title="重提预览加载失败"
          action={
            <Button size="small" onClick={() => void recalculation.refetch()}>
              重试
            </Button>
          }
        />
      ) : (
        <>
          <Descriptions
            size="small"
            column={1}
            items={[
              { key: 'month', label: '申请月份', children: month },
              {
                key: 'amount',
                label: application ? '重算后申请金额' : '申请金额',
                children: loading
                  ? '正在重算…'
                  : estimate &&
                    amountWithCurrency(
                      estimate.totalCommissionAmount,
                      estimate.baseCurrency,
                    ),
              },
              {
                key: 'coverage',
                label: '计提截止日',
                children: formatDate(estimate?.coverageTo, 'date'),
              },
            ]}
          />
          {submit.isError && (
            <Alert type="error" showIcon title="提交未完成，请核对后重试。" />
          )}
          {!loading && blockReason && (
            <Alert type="info" showIcon title={blockReason} />
          )}
        </>
      )}
    </BusinessModal>
  );
}
