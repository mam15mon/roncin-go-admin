import { useQuery } from '@tanstack/react-query';
import type { TableColumnsType } from 'antd';
import { Alert, Button, Descriptions, Space, Spin } from 'antd';
import React from 'react';
import { useAccess } from '@/app/access';
import { BusinessModal, ResponsiveTable as Table } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { FinanceCommissionApplicationStatus } from '@/enums.generated';
import { monthlyLineColumns } from '@/features/finance/commission-monthly';
import { settlementServiceGetCommissionApplication } from '@/services/roncin/settlementService';
import { formatDate } from '@/utils/format';
import { decimalText } from '../types';
import { applicationStatusTag } from './applicationStatus';

type Application = API.FinanceCommissionApplication;
type Line = API.FinanceCommissionApplicationLine;

type Props = {
  open: boolean;
  applicationId?: string;
  canManage: boolean;
  onClose: () => void;
  onApprove: (record: Application) => void;
  onReject: (record: Application) => void;
};

/**
 * 申请批次明细下钻抽屉：申请头审计字段 + 明细快照（来源、人员身份、
 * 方案快照与金额）。只读下钻；整单批准/驳回动作由父级面板编排，
 * 页面不提供任何部分批准、剔除明细或拆分入口。
 */
export default function CommissionApplicationDetailModal({
  open,
  applicationId,
  canManage,
  onClose,
  onApprove,
  onReject,
}: Props) {
  const access = useAccess();
  const detailQuery = useQuery({
    queryKey: ['commission-applications', 'detail', { applicationId }],
    enabled: open && Boolean(applicationId),
    meta: { silent: true },
    queryFn: async ({ signal }) => {
      const response = await settlementServiceGetCommissionApplication(
        {
          id: applicationId as string,
        },
        { signal, skipErrorHandler: true },
      );
      if (
        !response?.data?.application?.id ||
        response.success === false ||
        (response.data.lines !== undefined &&
          !Array.isArray(response.data.lines))
      )
        throw new Error('申请批次明细加载失败，请重试');
      return response.data;
    },
  });
  const detail = detailQuery.data;
  const loading = detailQuery.isFetching;

  const application = detail?.application;
  const hasPayment =
    application?.paidAt ||
    application?.paidByName ||
    application?.status ===
      FinanceCommissionApplicationStatus.FINANCE_COMMISSION_APPLICATION_STATUS_PAID;
  const canDecide =
    canManage &&
    access.canOperateOrganization(application?.organizationId) &&
    application?.status ===
      FinanceCommissionApplicationStatus.FINANCE_COMMISSION_APPLICATION_STATUS_PENDING_REVIEW;

  const columns: TableColumnsType<Line> = monthlyLineColumns;

  const columnSettings = useColumnSettings<TableColumnsType<Line>[number]>({
    tableKey: 'finance:commission-application-lines',
    columns,
  });

  return (
    <BusinessModal
      open={open}
      onClose={onClose}
      title="申请批次明细"
      size="XL"
      footer={
        canDecide ? (
          <>
            <Button
              type="primary"
              onClick={() => application && onApprove(application)}
            >
              整单批准
            </Button>
            <Button danger onClick={() => application && onReject(application)}>
              整单驳回
            </Button>
          </>
        ) : null
      }
    >
      {detailQuery.isError && (
        <Alert
          type="error"
          showIcon
          title="申请批次明细加载失败"
          action={
            <Button onClick={() => void detailQuery.refetch()}>重试</Button>
          }
        />
      )}
      <Spin spinning={loading}>
        {detail && (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <Space size={8}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>
                {application?.employeeName || '-'}
              </span>
              {applicationStatusTag(application?.status)}
            </Space>
            <Descriptions
              size="small"
              column={3}
              bordered
              items={[
                {
                  key: 'month',
                  label: '申请月份',
                  children: application?.applicationMonth || '-',
                },
                {
                  key: 'coverageTo',
                  label: '覆盖截止日',
                  children: application?.coverageTo || '-',
                },
                {
                  key: 'count',
                  label: '笔数',
                  children: application?.lineCount ?? 0,
                },
                {
                  key: 'amount',
                  label: '本位币总额',
                  children: `${decimalText(application?.totalCommissionAmount)} ${application?.baseCurrency || ''}`,
                },
                {
                  key: 'cny',
                  label: 'CNY 总额',
                  children: `${decimalText(application?.totalCnyCommissionAmount)} CNY`,
                },
                {
                  key: 'submitted',
                  label: '提交人 / 时间',
                  children: `${application?.submittedByName || '-'} · ${formatDate(application?.submittedAt)}`,
                },
                {
                  key: 'decided',
                  label: '决策人 / 时间',
                  children: `${application?.decidedByName || '-'} · ${formatDate(application?.decidedAt)}`,
                },
                ...(hasPayment
                  ? [
                      {
                        key: 'paid',
                        label: '发放人 / 时间',
                        children: `${application?.paidByName || '-'} · ${formatDate(application?.paidAt)}`,
                      },
                    ]
                  : []),
                {
                  key: 'reason',
                  label: '驳回原因',
                  children: application?.decisionReason || '-',
                },
              ]}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              {columnSettings.entry}
            </div>
            <Table<Line>
              rowKey={(record) => record.id || ''}
              size="small"
              columns={columnSettings.columns}
              dataSource={detail?.lines ?? []}
              pagination={false}
            />
          </Space>
        )}
      </Spin>
    </BusinessModal>
  );
}
