import { paginationSizeChanger } from '@root/config/pagination';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { TableColumnsType } from 'antd';
import {
  App,
  Button,
  Descriptions,
  Empty,
  Flex,
  Select,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import React, { useState } from 'react';
import { useAccess } from '@/app/access';
import { BusinessModal, ResponsiveTable as Table } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import {
  workbenchServiceDeleteMyCommissionApplication,
  workbenchServiceGetMyCommissionApplication,
} from '@/services/roncin/workbenchService';
import { isWriteResponse } from '@/utils/api';
import { formatDate } from '@/utils/format';
import {
  amountWithCurrency,
  applicationStatusOptions,
  applicationStatusTag,
  pendingStatus,
  reasonLabel,
  rejectedStatus,
} from './applicationDisplay';
import { CommissionSubmissionConfirm } from './CommissionSubmissionConfirm';
import { monthlyLineColumns } from './MonthlyLines';
import {
  applicationsKey,
  myCommissionApplicationsOptions,
  useRefreshMyCommission,
} from './useMyCommission';

const { Text } = Typography;

type Application = API.WorkbenchMyCommissionApplication;
type ApplicationLine = API.FinanceCommissionApplicationLine;

type HistoryQuery = {
  page: number;
  pageSize: number;
  status?: number;
};

const DEFAULT_PAGE_SIZE = 20;

type Props = {
  open: boolean;
  initialDetailId?: string;
  onClose: () => void;
};

/** 本人提成申请的服务端分页、快照明细与重提入口。 */
export default function MyApplicationHistoryModal({
  open,
  initialDetailId,
  onClose,
}: Props) {
  const { canOperateBusiness } = useAccess();
  const refresh = useRefreshMyCommission();
  const [query, setQuery] = useState<HistoryQuery>({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  });
  const [detailId, setDetailId] = useState(initialDetailId);
  const [resubmission, setResubmission] = useState<Application>();
  const { modal } = App.useApp();

  const {
    data: listData,
    isFetching: listFetching,
    isError: listError,
    refetch: refetchList,
  } = useQuery({
    ...myCommissionApplicationsOptions(query),
    enabled: open && detailId === undefined,
    placeholderData: keepPreviousData,
  });

  const {
    data: detailData,
    isFetching: detailFetching,
    isError: detailError,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: [...applicationsKey, 'detail', detailId],
    queryFn: async () => {
      const response = await workbenchServiceGetMyCommissionApplication({
        id: detailId ?? '',
      });
      if (!response?.data) throw new Error('申请详情加载失败');
      return response.data;
    },
    enabled: open && detailId !== undefined,
    meta: { silent: true },
  });

  const items = listData?.data ?? [];
  const total = Number(listData?.total ?? 0);
  const detail = detailData;

  const openDetail = (record: Application) => {
    if (record.id) setDetailId(record.id);
  };

  const backToList = () => {
    setDetailId(undefined);
  };

  const resubmit = (record: Application) => {
    if (canOperateBusiness && record.id && record.version)
      setResubmission(record);
  };

  const deleteApplication = (record: Application) => {
    if (!canOperateBusiness || !record.id || !record.version) return;
    modal.confirm({
      title: '删除该申请？',
      content: '申请明细将释放，可按最新事实重新申请。',
      onOk: async () => {
        const response = await workbenchServiceDeleteMyCommissionApplication({
          id: record.id as string,
          expectedVersion: record.version,
        });
        if (!isWriteResponse(response)) throw new Error('删除未完成');
        backToList();
        await refresh();
      },
    });
  };
  const application = detail?.application;
  const isRejected = application?.status === rejectedStatus;
  const canDeleteApplication =
    canOperateBusiness && (application?.status === pendingStatus || isRejected);

  const lineColumns: TableColumnsType<ApplicationLine> = monthlyLineColumns;

  const lineSettings = useColumnSettings<
    TableColumnsType<ApplicationLine>[number]
  >({
    tableKey: 'workbench:application-history-lines',
    columns: lineColumns,
  });

  const columns: TableColumnsType<Application> = [
    {
      title: '申请月份',
      dataIndex: 'applicationMonth',
      width: 100,
      render: (_, record) => record.applicationMonth || '-',
    },
    {
      title: '覆盖截止日',
      dataIndex: 'coverageTo',
      width: 110,
      render: (_, record) => formatDate(record.coverageTo, 'date'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (_, record) => applicationStatusTag(record.status),
    },
    {
      title: '笔数',
      dataIndex: 'lineCount',
      width: 70,
      align: 'right',
      render: (_, record) => record.lineCount ?? 0,
    },
    {
      title: '总额',
      dataIndex: 'totalCommissionAmount',
      width: 140,
      align: 'right',
      render: (_, record) =>
        amountWithCurrency(record.totalCommissionAmount, record.baseCurrency),
    },
    {
      title: '提交时间',
      dataIndex: 'submittedAt',
      width: 150,
      render: (_, record) => formatDate(record.submittedAt, 'minute'),
    },
    {
      title: '决策时间',
      dataIndex: 'decidedAt',
      width: 150,
      render: (_, record) => formatDate(record.decidedAt, 'minute'),
    },
    {
      title: '发放时间',
      dataIndex: 'paidAt',
      width: 150,
      render: (_, record) => formatDate(record.paidAt, 'minute'),
    },
    {
      title: '操作',
      key: 'actions',
      width: 175,
      render: (_, record) => (
        <Space size={4}>
          <Button type="link" size="small" onClick={() => openDetail(record)}>
            明细
          </Button>
          {canOperateBusiness &&
            (record.status === pendingStatus ||
              record.status === rejectedStatus) && (
              <Button
                type="link"
                size="small"
                onClick={() => deleteApplication(record)}
              >
                删除
              </Button>
            )}
          {canOperateBusiness && record.status === rejectedStatus ? (
            <Button type="link" size="small" onClick={() => resubmit(record)}>
              重新提交
            </Button>
          ) : null}
        </Space>
      ),
    },
  ];

  const listSettings = useColumnSettings<TableColumnsType<Application>[number]>(
    {
      tableKey: 'workbench:application-history',
      columns,
      structuralKeys: ['actions'],
    },
  );

  return (
    <BusinessModal
      open={open}
      onClose={onClose}
      title="我的月度申请历史"
      size="XL"
    >
      {detailId ? (
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Space size={8} wrap>
            <Button size="small" onClick={backToList}>
              返回列表
            </Button>
            {application && (
              <Text strong>{application.applicationMonth} 月度申请</Text>
            )}
            {application && applicationStatusTag(application.status)}
            {canOperateBusiness && isRejected && application ? (
              <Button
                type="primary"
                size="small"
                onClick={() => resubmit(application)}
                data-testid="resubmit-application-button"
              >
                重新提交
              </Button>
            ) : null}
          </Space>
          {canDeleteApplication && (
            <Button
              danger
              onClick={() => application && deleteApplication(application)}
            >
              删除申请
            </Button>
          )}
          {!detail ? (
            detailError ? (
              <Empty description="申请详情加载失败">
                <Button onClick={() => void refetchDetail()}>重试</Button>
              </Empty>
            ) : (
              <Skeleton active />
            )
          ) : (
            <>
              <Descriptions
                size="small"
                column={{ xs: 1, sm: 2 }}
                bordered
                items={[
                  {
                    key: 'coverageTo',
                    label: '覆盖截止日',
                    children: formatDate(application?.coverageTo, 'date'),
                  },
                  {
                    key: 'count',
                    label: '笔数',
                    children: application?.lineCount ?? 0,
                  },
                  {
                    key: 'amount',
                    label: '总额',
                    children: amountWithCurrency(
                      application?.totalCommissionAmount,
                      application?.baseCurrency,
                    ),
                  },
                  {
                    key: 'submittedAt',
                    label: '提交时间',
                    children: formatDate(application?.submittedAt, 'datetime'),
                  },
                  {
                    key: 'decidedAt',
                    label: '决策时间',
                    children: formatDate(application?.decidedAt, 'datetime'),
                  },
                  {
                    key: 'paidAt',
                    label: '发放时间',
                    children: formatDate(application?.paidAt, 'datetime'),
                  },
                ]}
              />
              {application?.decisionReason ? (
                <Tag
                  color={isRejected ? 'error' : undefined}
                  style={{ whiteSpace: 'normal' }}
                >
                  {`${reasonLabel(application.status)}：${application.decisionReason}`}
                </Tag>
              ) : null}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  marginBottom: 8,
                }}
              >
                {lineSettings.entry}
              </div>
              <Table<ApplicationLine>
                rowKey={(record) => record.id || ''}
                size="small"
                loading={detailFetching}
                columns={lineSettings.columns}
                dataSource={detail.lines ?? []}
                pagination={false}
              />
            </>
          )}
        </Space>
      ) : (
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Flex gap={8} wrap="wrap" justify="space-between">
            <Space size={8}>
              <span style={{ fontSize: 13 }}>申请状态</span>
              <Select
                allowClear
                placeholder="全部状态"
                style={{ width: 140 }}
                value={query.status}
                options={applicationStatusOptions}
                aria-label="申请状态"
                onChange={(value) =>
                  setQuery((prev) => ({ ...prev, page: 1, status: value }))
                }
              />
            </Space>
            <span style={{ fontSize: 12, color: '#64748b' }}>
              金额与明细为提交时固化的快照；被驳回的申请可在原申请上按最新上游数据重新提交。
            </span>
          </Flex>
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              marginBottom: 8,
            }}
          >
            {listSettings.entry}
          </div>
          {listError ? (
            <Empty description="申请记录加载失败">
              <Button onClick={() => void refetchList()}>重试</Button>
            </Empty>
          ) : (
            <Table<Application>
              rowKey={(record) => record.id || record.applicationMonth || ''}
              size="small"
              loading={listFetching}
              columns={listSettings.columns}
              dataSource={items}
              pagination={{
                current: query.page,
                pageSize: query.pageSize,
                total,
                showSizeChanger: paginationSizeChanger,
                showTotal: (count) => `共 ${count} 条`,
                onChange: (page, pageSize) =>
                  setQuery((prev) => ({ ...prev, page, pageSize })),
              }}
            />
          )}
        </Space>
      )}
      {resubmission && (
        <CommissionSubmissionConfirm
          application={resubmission}
          month={resubmission.applicationMonth || ''}
          onClose={() => setResubmission(undefined)}
        />
      )}
    </BusinessModal>
  );
}
