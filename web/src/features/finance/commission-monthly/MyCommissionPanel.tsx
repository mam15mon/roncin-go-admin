import { Alert, Button, Flex, Skeleton, Statistic, Typography } from 'antd';
import { useState } from 'react';
import { BusinessModal, SectionCard } from '@/components/ui';
import {
  amountWithCurrency,
  applicationStatusTag,
  rejectedStatus,
} from './applicationDisplay';
import { CommissionSubmissionConfirm } from './CommissionSubmissionConfirm';
import { MonthlyLines } from './MonthlyLines';
import MyApplicationHistoryModal from './MyApplicationHistoryModal';
import MyReceivablesModal from './MyReceivablesModal';
import {
  previewBlockReason,
  useMyCommission,
  useMyCommissionApplications,
} from './useMyCommission';

const { Text } = Typography;
const latestApplicationParams = { page: 1, pageSize: 1 };
export const latestRejectedParams = {
  ...latestApplicationParams,
  status: rejectedStatus,
};

type View =
  | { kind: 'history'; id?: string }
  | { kind: 'receivables' }
  | { kind: 'estimate' }
  | { kind: 'confirm'; application?: API.WorkbenchMyCommissionApplication };

export function MyCommissionPanel({
  showLines = false,
  compactEmptyState = false,
}: {
  showLines?: boolean;
  compactEmptyState?: boolean;
}) {
  const [view, setView] = useState<View>();
  const [linesOpen, setLinesOpen] = useState(showLines);
  const { enabled, eligible, overview, estimate, preview } = useMyCommission();
  const latest = useMyCommissionApplications(latestApplicationParams, eligible);
  const rejectedQuery = useMyCommissionApplications(
    latestRejectedParams,
    eligible,
  );
  const rejected = rejectedQuery.data?.data[0];
  const month = estimate.data?.coverageTo?.slice(0, 7);
  const latestApplication = latest.data?.data[0];
  const current =
    month && latestApplication?.applicationMonth === month
      ? latestApplication
      : undefined;
  const closeView = () => setView(undefined);
  if (!enabled) return null;

  const error =
    overview.isError ||
    (eligible &&
      (preview.isError ||
        estimate.isError ||
        latest.isError ||
        rejectedQuery.isError));
  const loading =
    overview.isPending ||
    (eligible &&
      (preview.isPending ||
        estimate.isPending ||
        latest.isPending ||
        rejectedQuery.isPending));
  const canSubmit = Boolean(
    month &&
      !current &&
      preview.data?.lines?.length &&
      !previewBlockReason(preview.data) &&
      !preview.isFetching &&
      !latest.isFetching,
  );
  const canResubmit = (application?: API.WorkbenchMyCommissionApplication) =>
    Boolean(application?.id && application.version);

  return (
    <Flex vertical gap={12} style={{ minWidth: 0 }}>
      {error ? (
        <Alert
          showIcon
          type="error"
          title="提成数据加载失败"
          action={
            <Button
              size="small"
              onClick={() => {
                if (overview.isError) void overview.refetch();
                if (preview.isError) void preview.refetch();
                if (estimate.isError) void estimate.refetch();
                if (latest.isError) void latest.refetch();
                if (rejectedQuery.isError) void rejectedQuery.refetch();
              }}
            >
              重试
            </Button>
          }
        />
      ) : loading ? (
        <Skeleton active title paragraph={{ rows: 2 }} />
      ) : !eligible ? (
        <Alert
          type="info"
          showIcon
          title={
            compactEmptyState
              ? '暂未配置岗位提成方案'
              : '当前公司暂未为你配置岗位提成方案'
          }
          description={
            compactEmptyState
              ? undefined
              : '如有疑问请联系财务确认业务员、操作员或客服岗位配置。'
          }
        />
      ) : (
        <>
          {rejected && (
            <Alert
              type="error"
              showIcon
              title={`${rejected.applicationMonth ?? ''}月度提成申请已驳回`}
              description={`驳回原因：${rejected.decisionReason || '-'}`}
              action={
                canResubmit(rejected) && (
                  <Button
                    danger
                    onClick={() =>
                      setView({ kind: 'confirm', application: rejected })
                    }
                  >
                    重新提交
                  </Button>
                )
              }
            />
          )}
          {overview.data?.nextEffectiveDate && (
            <Alert
              type="info"
              showIcon
              title={`你的提成方案将于 ${overview.data.nextEffectiveDate} 生效，生效后核销/对冲的订单将自动计入。`}
            />
          )}
          <Flex gap={16} wrap="wrap" align="center" justify="space-between">
            <Statistic
              title="本次可申请金额（截至上月末）"
              value={amountWithCurrency(
                preview.data?.totalCommissionAmount,
                preview.data?.baseCurrency,
              )}
            />
            {current ? (
              <Flex gap={8} align="center" wrap="wrap">
                {applicationStatusTag(current.status)}
                <Text>
                  {amountWithCurrency(
                    current.totalCommissionAmount,
                    current.baseCurrency,
                  )}
                </Text>
                {current.status !== rejectedStatus && (
                  <Button
                    type="primary"
                    onClick={() => setView({ kind: 'history', id: current.id })}
                  >
                    查看申请进度
                  </Button>
                )}
              </Flex>
            ) : canSubmit ? (
              <Button
                type="primary"
                onClick={() => setView({ kind: 'confirm' })}
              >
                立即申请
              </Button>
            ) : null}
          </Flex>
          <Flex gap={8} wrap="wrap" align="baseline">
            <Text type="secondary">截至今日累计预估</Text>
            <Text strong>
              {amountWithCurrency(
                estimate.data?.totalCommissionAmount,
                estimate.data?.baseCurrency,
              )}
            </Text>
            <Text type="secondary">含本月新增，下月起可申请</Text>
            <Button
              type="link"
              size="small"
              onClick={() => setView({ kind: 'estimate' })}
            >
              查看累计明细
            </Button>
          </Flex>
          {!current && previewBlockReason(preview.data) && (
            <Text type="secondary">{previewBlockReason(preview.data)}</Text>
          )}
          <Flex gap={8} wrap="wrap">
            <Button size="small" onClick={() => setView({ kind: 'history' })}>
              申请记录
            </Button>
            <Button
              size="small"
              onClick={() => setView({ kind: 'receivables' })}
            >
              查看在途回款
            </Button>
            {!showLines && Boolean(preview.data?.lines?.length) && (
              <Button size="small" onClick={() => setLinesOpen(!linesOpen)}>
                {linesOpen ? '收起本次明细' : '查看本次明细'}
              </Button>
            )}
          </Flex>
          {linesOpen && Boolean(preview.data?.lines?.length) && (
            <MonthlyLines lines={preview.data?.lines ?? []} />
          )}
        </>
      )}
      {view?.kind === 'history' && (
        <MyApplicationHistoryModal
          open
          initialDetailId={view.id}
          onClose={closeView}
        />
      )}
      {view?.kind === 'receivables' && (
        <MyReceivablesModal open onClose={closeView} />
      )}
      {view?.kind === 'estimate' && (
        <BusinessModal
          open
          onClose={closeView}
          title="截至今日累计预估明细"
          size="XL"
        >
          <MonthlyLines lines={estimate.data?.lines ?? []} />
        </BusinessModal>
      )}
      {view?.kind === 'confirm' &&
        (view.application?.applicationMonth || month) && (
          <CommissionSubmissionConfirm
            month={view.application?.applicationMonth || month || ''}
            application={view.application}
            preview={preview.data}
            onClose={closeView}
          />
        )}
    </Flex>
  );
}

export function MyCommissionCard() {
  return (
    <SectionCard title="我的提成">
      <MyCommissionPanel compactEmptyState />
    </SectionCard>
  );
}
