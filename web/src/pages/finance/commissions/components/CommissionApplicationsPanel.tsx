import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, DatePicker, Space } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import React, { useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import {
  BusinessModal,
  ResponsiveProTable as ProTable,
  RemoteSearchSelect,
  SearchFilterTemplate,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { FinanceCommissionApplicationStatus } from '@/enums.generated';
import { MonthlyLines } from '@/features/finance/commission-monthly';
import { getRequestErrorStatus } from '@/requestErrorConfig';
import {
  settlementServiceApproveCommissionApplication,
  settlementServiceExportCommissionApplications,
  settlementServiceGetEmployeeCommissionEstimate,
  settlementServiceListCommissionApplications,
  settlementServiceListCommissionEmployees,
  settlementServiceMarkCommissionApplicationsPaid,
  settlementServiceRejectCommissionApplication,
} from '@/services/roncin/settlementService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
} from '@/utils/api';
import { confirmWithReason } from '@/utils/confirmWithReason';
import { csvAmount, downloadCsv, serializeCsv } from '@/utils/csv';
import { formatDate } from '@/utils/format';
import { decimalText } from '../types';
import {
  APPLICATION_STATUS_FILTER_OPTIONS,
  applicationStatusTag,
  financeApplicationStatusMeta,
} from './applicationStatus';
import CommissionApplicationDetailModal from './CommissionApplicationDetailModal';

const { MonthPicker } = DatePicker;

type Application = API.FinanceCommissionApplication;

type ApplicationFilterValues = {
  employeeId?: string;
  status?: number;
  /** MonthPicker 的表单值：选择后为 Dayjs，提交前统一格式化为 YYYY-MM。 */
  applicationMonth?: Dayjs | string;
};

/** 已提交过滤条件：MonthPicker 值已格式化为 YYYY-MM 字符串，不再含 Dayjs。 */
type CommittedApplicationFilters = {
  employeeId?: string;
  status?: number;
  applicationMonth?: string;
};

/** 版本冲突 / 并发处理：409 统一按「已被处理，请刷新」提示。 */
export function isApplicationConflictError(error: unknown): boolean {
  return getRequestErrorStatus(error) === 409;
}

/**
 * 月度提成申请批次面板：每行一名员工的一张申请批次，支持状态/提交月/员工过滤。
 * 首期只提供整单批准与整单驳回（驳回原因必填），不提供任何部分批准、
 * 剔除明细或拆分入口；批准后另行标记发放，不代表任何付款行为。
 */
export default function CommissionApplicationsPanel() {
  const access = useAccess();
  const { initialState } = useInitialState();
  const currentUser = initialState?.currentUser;
  const organizationId = currentUser?.currentOrganization?.id;
  const hasCompanyScope = Boolean(
    currentUser?.id && access.canOperateOrganization(organizationId),
  );
  const getModalOwnerSignal = useModalOwnerSignal();
  const { message, modal } = App.useApp();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const committedFiltersRef = useRef<CommittedApplicationFilters>({});
  const [detailId, setDetailId] = useState<string>();
  const queryClient = useQueryClient();
  const [exporting, setExporting] = useState(false);
  const [estimateOpen, setEstimateOpen] = useState(false);
  const [estimateEmployeeId, setEstimateEmployeeId] = useState<string>();
  const [selectedRows, setSelectedRows] = useState<Application[]>([]);
  const estimateQuery = useQuery({
    queryKey: [
      'commission-applications',
      'estimate',
      organizationId,
      estimateEmployeeId,
    ],
    enabled: hasCompanyScope && estimateOpen && Boolean(estimateEmployeeId),
    queryFn: async () => {
      const r = await settlementServiceGetEmployeeCommissionEstimate({
        organizationId,
        employeeId: estimateEmployeeId as string,
      });
      if (!r.data) throw new Error('预估加载失败');
      return r.data;
    },
  });

  const canManage =
    hasCompanyScope && access.canManageFinanceCommissions === true;

  const employeeQueryKey = ['commission-employees', organizationId];
  const searchEmployees = async (keyword?: string, signal?: AbortSignal) => {
    if (!hasCompanyScope || !organizationId) return [];
    const response = await settlementServiceListCommissionEmployees(
      { page: 1, pageSize: 20, keyword, organizationId },
      { skipErrorHandler: true, signal },
    );
    return (
      ensureListResponse(response, '员工候选加载失败').data ?? []
    ).flatMap((item) =>
      item.id ? [{ label: item.displayName || item.id, value: item.id }] : [],
    );
  };

  const exportApplications = async () => {
    if (!hasCompanyScope || !access.canExportFinanceCommissions) return;
    setExporting(true);
    try {
      const response = await settlementServiceExportCommissionApplications({
        ...committedFiltersRef.current,
        organizationId,
      });
      const rows = ensureListResponse(response, '提成申请导出失败').data ?? [];
      if (rows.length === 0) {
        message.warning('当前筛选没有可导出的提成申请');
        return;
      }
      const csv = serializeCsv(rows, [
        { header: '员工', value: (r) => r.employeeName },
        { header: '申请月', value: (r) => r.applicationMonth },
        { header: '覆盖截止日', value: (r) => r.coverageTo },
        {
          header: '状态',
          value: (r) => financeApplicationStatusMeta[r.status ?? 0]?.text,
        },
        { header: '币种', value: (r) => r.baseCurrency },
        {
          header: '申请金额',
          kind: 'number',
          value: (r) => csvAmount(r.totalCommissionAmount),
        },
        {
          header: '折合人民币',
          kind: 'number',
          value: (r) => csvAmount(r.totalCnyCommissionAmount),
        },
        {
          header: '提交时间',
          value: (r) => formatDate(r.submittedAt, 'minute'),
        },
        { header: '发放时间', value: (r) => formatDate(r.paidAt, 'minute') },
      ]);
      if (csv)
        downloadCsv(
          csv,
          `提成申请_${formatDate(new Date().toISOString(), 'date')}.csv`,
        );
    } finally {
      setExporting(false);
    }
  };

  const reload = () => actionRef.current?.reload();

  const refreshDetail = () =>
    queryClient.invalidateQueries({ queryKey: ['commission-applications'] });

  const handleDecisionError = (error: unknown, fallback: string) => {
    if (isApplicationConflictError(error)) {
      message.warning('该申请已被处理，请刷新后查看最新状态');
      reload();
      refreshDetail();
      return;
    }
    message.error((error as Error).message || fallback);
  };

  const approve = (record: Application) => {
    if (!record.id || !record.version) return;
    const id = record.id;
    const version = record.version;
    modal
      .confirm({
        title: `批准 ${record.employeeName || '员工'} ${record.applicationMonth || ''} 月度申请？`,
        content: (
          <div>
            <p>
              {`整单共 ${record.lineCount ?? 0} 笔、本位币合计 ${decimalText(record.totalCommissionAmount)} ${record.baseCurrency || ''}；批准后金额固定，等待发放。`}
            </p>
            <p style={{ color: '#faad14' }}>
              任一明细有问题时应整单驳回；批准后另行标记发放。
            </p>
          </div>
        ),
        okText: '整单批准',
        onOk: async () => {
          try {
            const writeResponse1 =
              await settlementServiceApproveCommissionApplication(
                { id },
                { id, expectedVersion: version },
              );
            if (!isWriteResponse(writeResponse1, true)) return Promise.reject();
            message.success('申请已整单批准');
            void refreshDetail();
            reload();
            setDetailId(undefined);
          } catch (error: unknown) {
            handleDecisionError(error, '批准失败');
            throw error;
          }
        },
      })
      .then(
        () => {},
        () => {},
      );
  };

  const reject = (record: Application) => {
    if (!record.id || !record.version) return;
    const id = record.id;
    const version = record.version;
    confirmWithReason(
      { modal, message },
      `驳回 ${record.employeeName || '员工'} ${record.applicationMonth || ''} 月度申请？`,
      async (reason): Promise<false | undefined> => {
        try {
          const writeResponse2 =
            await settlementServiceRejectCommissionApplication(
              { id },
              { id, expectedVersion: version, reason },
            );
          if (!isWriteResponse(writeResponse2, true)) return false;
          message.success('申请已整单驳回，员工可在原申请上重新提交');
          void refreshDetail();
          reload();
          setDetailId(undefined);
        } catch (error: unknown) {
          handleDecisionError(error, '驳回失败');
          return false;
        }

        return undefined;
      },
      {
        danger: true,
        signal: getModalOwnerSignal(),
        placeholder: '请输入驳回原因（必填）',
        requiredMessage: '请输入驳回原因',
      },
    );
  };

  const columns: ProColumns<Application>[] = [
    {
      title: '员工',
      dataIndex: 'employeeName',
      width: 110,
      renderText: (value) => value || '-',
    },
    {
      title: '申请月份',
      dataIndex: 'applicationMonth',
      width: 100,
      renderText: (value) => value || '-',
    },
    {
      title: '覆盖截止日',
      dataIndex: 'coverageTo',
      width: 110,
      renderText: (value) => value || '-',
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
      renderText: (value) => value ?? 0,
    },
    {
      title: '本位币总额',
      dataIndex: 'totalCommissionAmount',
      width: 150,
      align: 'right',
      render: (_, record) => (
        <strong>
          {`${decimalText(record.totalCommissionAmount)} ${record.baseCurrency || ''}`}
        </strong>
      ),
    },
    {
      title: '提交时间',
      dataIndex: 'submittedAt',
      width: 150,
      renderText: (value) => formatDate(value, 'minute'),
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 170,
      render: (_, record) => {
        const actions: React.ReactNode[] = [
          <a key="detail" onClick={() => setDetailId(record.id)}>
            明细
          </a>,
        ];
        if (
          canManage &&
          access.canOperateOrganization(record.organizationId) &&
          record.status ===
            FinanceCommissionApplicationStatus.FINANCE_COMMISSION_APPLICATION_STATUS_PENDING_REVIEW
        ) {
          actions.push(
            <a key="approve" onClick={() => approve(record)}>
              整单批准
            </a>,
            <a key="reject" onClick={() => reject(record)}>
              整单驳回
            </a>,
          );
        }
        if (
          canManage &&
          record.status ===
            FinanceCommissionApplicationStatus.FINANCE_COMMISSION_APPLICATION_STATUS_APPROVED
        )
          actions.push(
            <a
              key="paid"
              onClick={() =>
                modal.confirm({
                  title: '标记该申请已发放？',
                  onOk: async () => {
                    if (!record.id || !record.version) return;
                    const response =
                      await settlementServiceMarkCommissionApplicationsPaid({
                        items: [
                          { id: record.id, expectedVersion: record.version },
                        ],
                      });
                    if (!isWriteResponse(response))
                      throw new Error('标记发放未完成');
                    reload();
                    void refreshDetail();
                  },
                })
              }
            >
              标记已发放
            </a>,
          );
        return actions;
      },
    },
  ];

  const columnSettings = useColumnSettings<ProColumns<Application>>({
    tableKey: 'finance:commission-applications',
    columns,
  });

  return (
    <>
      <SearchFilterTemplate<ApplicationFilterValues>
        layout="grid"
        collapsible={false}
        colSpan={6}
        items={[
          {
            name: 'status',
            label: '状态',
            type: 'select',
            placeholder: '全部状态',
            span: 6,
            options: APPLICATION_STATUS_FILTER_OPTIONS,
          },
          {
            name: 'applicationMonth',
            label: '提交月份',
            type: 'custom',
            span: 6,
            render: () => (
              <MonthPicker
                allowClear
                placeholder="选择提交月份"
                style={{ width: '100%' }}
              />
            ),
          },
          {
            name: 'employeeId',
            label: '员工',
            type: 'searchable-select',
            placeholder: '全部员工',
            span: 6,
            requestKey: employeeQueryKey,
            request: ({ keyWords, signal }) =>
              searchEmployees(keyWords, signal),
          },
        ]}
        extraRight={
          <Space size={8}>
            <a onClick={reload}>刷新</a>
          </Space>
        }
        onSearch={(values) => {
          // MonthPicker 表单值是 Dayjs：服务端 application_month 只接受
          // YYYY-MM 字符串，提交前统一格式化（与资金流水日期提交同一范式）。
          const rawMonth = values.applicationMonth;
          committedFiltersRef.current = {
            status:
              values.status === undefined || values.status === null
                ? undefined
                : Number(values.status),
            applicationMonth: rawMonth
              ? dayjs(rawMonth).format('YYYY-MM')
              : undefined,
            employeeId: values.employeeId || undefined,
          };
          setSelectedRows([]);
          reload();
        }}
        onReset={() => {
          committedFiltersRef.current = {};
          setSelectedRows([]);
          reload();
        }}
      />
      <ProTable<Application>
        headerTitle="月度提成申请批次"
        actionRef={actionRef}
        rowKey="id"
        columns={columnSettings.columns}
        size="small"
        search={false}
        rowSelection={
          canManage
            ? {
                selectedRowKeys: selectedRows.map((r) => r.id as string),
                onChange: (_, rows) => setSelectedRows(rows),
                getCheckboxProps: (r) => ({
                  disabled:
                    r.status !==
                    FinanceCommissionApplicationStatus.FINANCE_COMMISSION_APPLICATION_STATUS_APPROVED,
                }),
              }
            : undefined
        }
        toolBarRender={() => [
          <Button key="estimate" onClick={() => setEstimateOpen(true)}>
            员工本月预估
          </Button>,
          ...(access.canExportFinanceCommissions
            ? [
                <Button
                  key="export"
                  loading={exporting}
                  onClick={() =>
                    void exportApplications().catch((error: unknown) => {
                      message.error(
                        error instanceof Error
                          ? error.message
                          : '提成申请导出失败',
                      );
                    })
                  }
                >
                  导出提成申请
                </Button>,
              ]
            : []),
          ...(canManage
            ? [
                <Button
                  key="paid"
                  disabled={!selectedRows.length}
                  onClick={() =>
                    modal.confirm({
                      title: `标记 ${selectedRows.length} 份申请已发放？`,
                      onOk: async () => {
                        const response =
                          await settlementServiceMarkCommissionApplicationsPaid(
                            {
                              items: selectedRows.flatMap((r) =>
                                r.id && r.version
                                  ? [{ id: r.id, expectedVersion: r.version }]
                                  : [],
                              ),
                            },
                          );
                        if (!isWriteResponse(response))
                          throw new Error('标记发放未完成');
                        setSelectedRows([]);
                        reload();
                      },
                    })
                  }
                >
                  批量标记已发放
                </Button>,
              ]
            : []),
          columnSettings.entry,
        ]}
        options={{ reload: true, density: true, setting: false }}
        cardProps={{
          style: { borderRadius: 8, border: '1px solid #f0f0f0' },
        }}
        request={async (params) => {
          if (!hasCompanyScope || !access.canReadFinanceCommissions)
            return { data: [], success: false, total: 0 };
          const filters = committedFiltersRef.current;
          const response = await settlementServiceListCommissionApplications({
            page: params.current ?? 1,
            pageSize: params.pageSize ?? 20,
            status: filters.status,
            applicationMonth: filters.applicationMonth,
            employeeId: filters.employeeId,
            organizationId,
          });
          return toTableRequest(response);
        }}
      />
      <BusinessModal
        open={estimateOpen}
        onClose={() => setEstimateOpen(false)}
        title="员工本月预估"
        size="XL"
      >
        {estimateOpen && hasCompanyScope ? (
          <RemoteSearchSelect
            queryKey={employeeQueryKey}
            request={(keyword, { signal }) => searchEmployees(keyword, signal)}
            placeholder="选择员工"
            value={estimateEmployeeId}
            onChange={setEstimateEmployeeId}
            style={{ width: 240 }}
          />
        ) : null}
        {estimateQuery.isError ? (
          <p>预估加载失败，请重新选择或稍后重试。</p>
        ) : (
          estimateQuery.data && (
            <>
              <p>
                截至 {estimateQuery.data.coverageTo}，预估{' '}
                {decimalText(estimateQuery.data.totalCommissionAmount)}{' '}
                {estimateQuery.data.baseCurrency}
              </p>
              <MonthlyLines lines={estimateQuery.data.lines || []} />
            </>
          )
        )}
      </BusinessModal>
      <CommissionApplicationDetailModal
        open={detailId !== undefined}
        applicationId={detailId}
        canManage={canManage}
        onClose={() => setDetailId(undefined)}
        onApprove={approve}
        onReject={reject}
      />
    </>
  );
}
