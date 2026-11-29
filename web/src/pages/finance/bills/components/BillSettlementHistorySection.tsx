import { paginationSizeChanger } from '@root/config/pagination';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  App,
  Button,
  type TableColumnsType,
  type TablePaginationConfig,
  Tag,
} from 'antd';
import Decimal from 'decimal.js';
import { useEffect, useState } from 'react';
import { useAccess } from '@/app/access';
import { useModalOwnerSignal } from '@/components/layout/useModalOwnerSignal';
import {
  AsyncPopconfirm,
  RowAction,
  SectionCard,
  ResponsiveTable as Table,
} from '@/components/ui';
import { ExchangeGainLossTag } from '@/features/finance/exchange-gain-loss';
import {
  settlementServiceDeleteNetting,
  settlementServiceDeleteVerification,
  settlementServiceListNettings,
  settlementServiceListVerifications,
} from '@/services/roncin/settlementService';
import {
  type ApiPageResponse,
  ensureListResponse,
  isWriteResponse,
  unwrapPage,
} from '@/utils/api';
import { formatAmount, formatDate } from '@/utils/format';
import { makeVersionActions } from '@/utils/versionActions';

type Props = {
  bill: API.FinanceBill;
  active: boolean;
  onChanged?: () => void;
};

type BillScope = { billId: string; organizationId: string };
type Page = { page: number; pageSize: number };

function useSettlementHistoryPage<T extends { id?: string }>(
  scope: BillScope,
  resource: 'bill-verifications' | 'bill-nettings',
  enabled: boolean,
  list: (
    params: BillScope & Page,
    options: { signal: AbortSignal; skipErrorHandler: true },
  ) => Promise<ApiPageResponse<T> | undefined>,
  errorMessage: string,
) {
  const [{ page, pageSize }, setPage] = useState<Page>({
    page: 1,
    pageSize: 50,
  });
  const query = useQuery({
    queryKey: ['finance', resource, { ...scope, page, pageSize }],
    enabled,
    meta: { errorMessage },
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const response = await list(
        { ...scope, page, pageSize },
        { signal, skipErrorHandler: true },
      );
      const result = unwrapPage(ensureListResponse(response, errorMessage));
      if (
        !Number.isSafeInteger(result.total) ||
        result.total < result.data.length ||
        result.data.some((row) => !row.id)
      ) {
        throw new Error(errorMessage);
      }
      return result;
    },
  });

  const total = query.data?.total;
  const lastPage = Math.max(1, Math.ceil((total ?? 0) / pageSize));
  const settled =
    query.isSuccess && !query.isPlaceholderData && !query.isFetching;
  // 回退或刷新可能让末页消失，按服务端最新总数切到仍存在的页。
  useEffect(() => {
    if (settled && page > lastPage) {
      setPage({ page: lastPage, pageSize });
    }
  }, [lastPage, page, pageSize, settled]);

  const pagination: TablePaginationConfig | false = total
    ? {
        current: page,
        pageSize,
        total,
        pageSizeOptions: [10, 20, 50, 100, 200],
        showSizeChanger: paginationSizeChanger,
        onChange: (current, size) =>
          setPage({ page: pageSize === size ? current : 1, pageSize: size }),
      }
    : false;
  const retry = query.isError ? (
    <Button type="link" onClick={() => void query.refetch()}>
      加载失败，重试
    </Button>
  ) : undefined;

  return {
    total,
    loading: query.isFetching,
    failed: query.isError,
    tableProps: {
      loading: query.isFetching,
      dataSource: query.isPlaceholderData ? [] : query.data?.data,
      locale: { emptyText: query.isFetching ? false : retry },
      pagination,
    },
  };
}

export default function BillSettlementHistorySection({
  bill,
  active,
  onChanged,
}: Props) {
  const access = useAccess();
  const { id: billId, organizationId } = bill;
  if (
    !active ||
    !billId ||
    !organizationId ||
    !access.canOperateOrganization(organizationId) ||
    (!access.canReadFinanceVerifications && !access.canReadFinanceNettings)
  ) {
    return null;
  }

  return (
    <BillSettlementHistory
      key={`${organizationId}:${billId}`}
      bill={bill}
      scope={{ billId, organizationId }}
      onChanged={onChanged}
    />
  );
}

function BillSettlementHistory({
  bill,
  scope,
  onChanged,
}: Pick<Props, 'bill' | 'onChanged'> & { scope: BillScope }) {
  const access = useAccess();
  const { message, modal } = App.useApp();
  const getModalOwnerSignal = useModalOwnerSignal();
  const queryClient = useQueryClient();
  const verifications = useSettlementHistoryPage(
    scope,
    'bill-verifications',
    access.canReadFinanceVerifications,
    settlementServiceListVerifications,
    '加载账单核销记录失败',
  );
  const nettings = useSettlementHistoryPage(
    scope,
    'bill-nettings',
    access.canReadFinanceNettings,
    settlementServiceListNettings,
    '加载账单对冲记录失败',
  );

  const refreshAfterRollback = async () => {
    // 核销和对冲共用结算顺序，回退后两张表都要重读可删除状态。
    const refresh = queryClient.invalidateQueries({ queryKey: ['finance'] });
    onChanged?.();
    await refresh;
  };

  const verificationActions = makeVersionActions<API.FinanceVerification>(
    { modal, message },
    getModalOwnerSignal,
  );
  const nettingActions = makeVersionActions<API.FinanceNetting>(
    { modal, message },
    getModalOwnerSignal,
  );

  const deleteVerification = (record: API.FinanceVerification) =>
    verificationActions.run(record, async ({ id, expectedVersion }) => {
      const response = await settlementServiceDeleteVerification({
        id,
        expectedVersion,
      });
      if (!isWriteResponse(response)) return false;
      message.success('核销已删除，资金与账单余额已恢复');
      await refreshAfterRollback();
      return undefined;
    });

  const deleteNetting = (record: API.FinanceNetting) =>
    nettingActions.run(record, async ({ id, expectedVersion }) => {
      const response = await settlementServiceDeleteNetting({
        id,
        expectedVersion,
      });
      if (!isWriteResponse(response)) return false;
      message.success('对冲已删除，账单余额已恢复');
      await refreshAfterRollback();
      return undefined;
    });

  const verificationColumns: TableColumnsType<API.FinanceVerification> = [
    { title: '核销编号', dataIndex: 'verificationNo', width: 160 },
    { title: '核销日期', dataIndex: 'verificationDate', width: 110 },
    {
      title: '本账单核销金额',
      key: 'billAmount',
      align: 'right',
      width: 150,
      render: (_, record) => {
        const sum = (record.allocations ?? [])
          .filter((item) => item.billId === bill.id)
          .reduce((acc, item) => acc.plus(item.amount ?? '0'), new Decimal(0));
        return (
          <strong>
            {formatAmount(sum.toString())} {record.currency ?? bill.currency}
          </strong>
        );
      },
    },
    {
      title: '关联流水',
      key: 'cashflows',
      ellipsis: true,
      render: (_, record) =>
        [
          ...new Set(
            (record.allocations ?? [])
              .filter((item) => item.billId === bill.id)
              .map((item) => item.cashflowNo)
              .filter(Boolean),
          ),
        ].join('、') || '-',
    },
    {
      title: '汇兑损益',
      key: 'exchangeGainLoss',
      align: 'right',
      width: 150,
      render: (_, record) => (
        <ExchangeGainLossTag
          value={record.exchangeGainLoss}
          baseCurrency={record.baseCurrency}
        />
      ),
    },
    ...(access.canDeleteFinanceVerifications
      ? [
          {
            title: '操作',
            key: 'action',
            width: 90,
            render: (_: unknown, record: API.FinanceVerification) => (
              <AsyncPopconfirm
                title="删除该核销并恢复资金与账单余额？"
                disabled={!record.canDelete}
                onConfirm={() => deleteVerification(record)}
              >
                <RowAction
                  danger
                  disabledReason={
                    record.canDelete
                      ? undefined
                      : record.deleteBlockedReason || '存在后续结算'
                  }
                >
                  删除
                </RowAction>
              </AsyncPopconfirm>
            ),
          },
        ]
      : []),
  ];

  const nettingColumns: TableColumnsType<API.FinanceNetting> = [
    { title: '对冲单号', dataIndex: 'nettingNo', width: 160 },
    {
      title: '生效时间',
      dataIndex: 'effectiveAt',
      width: 150,
      render: (value) => formatDate(value, 'minute'),
    },
    {
      title: '本账单抵销金额',
      key: 'billAmount',
      align: 'right',
      width: 150,
      render: (_, record) => {
        const sum = (record.allocations ?? [])
          .filter((item) => item.billId === bill.id)
          .reduce((acc, item) => acc.plus(item.amount ?? '0'), new Decimal(0));
        return (
          <strong>
            {formatAmount(sum.toString())} {record.currency ?? bill.currency}
          </strong>
        );
      },
    },
    {
      title: '关联批次',
      dataIndex: 'batchNo',
      width: 160,
      render: (value) => value || '-',
    },
    {
      title: '对冲汇差',
      key: 'exchangeGainLoss',
      align: 'right',
      width: 150,
      render: (_, record) => {
        const val = Number(record.exchangeGainLoss || 0);
        if (val > 0) {
          return (
            <Tag color="green" style={{ margin: 0 }}>
              +{formatAmount(record.exchangeGainLoss)} {record.baseCurrency}
            </Tag>
          );
        }
        if (val < 0) {
          return (
            <Tag color="red" style={{ margin: 0 }}>
              {formatAmount(record.exchangeGainLoss)} {record.baseCurrency}
            </Tag>
          );
        }
        return (
          <span style={{ color: '#8c8c8c' }}>0.00 {record.baseCurrency}</span>
        );
      },
    },
    ...(access.canDeleteFinanceNettings
      ? [
          {
            title: '操作',
            key: 'action',
            width: 90,
            render: (_: unknown, record: API.FinanceNetting) => (
              <AsyncPopconfirm
                title="删除该对冲并恢复账单余额？"
                disabled={!record.canDelete}
                onConfirm={() => deleteNetting(record)}
              >
                <RowAction
                  danger
                  disabledReason={
                    record.canDelete
                      ? undefined
                      : record.deleteBlockedReason || '存在后续结算'
                  }
                >
                  删除
                </RowAction>
              </AsyncPopconfirm>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      {access.canReadFinanceVerifications && (
        <SectionCard
          title={`已有核销记录${verifications.total === undefined ? '' : `（${verifications.total}）`}`}
          style={{ marginTop: 16 }}
        >
          <Table<API.FinanceVerification>
            rowKey="id"
            size="small"
            bordered
            {...verifications.tableProps}
            columns={verificationColumns}
          />
        </SectionCard>
      )}
      {access.canReadFinanceNettings &&
        (Boolean(nettings.total) || nettings.loading || nettings.failed) && (
          <SectionCard
            title={`已有对冲记录${nettings.total === undefined ? '' : `（${nettings.total}）`}`}
            style={{ marginTop: 16 }}
          >
            <Table<API.FinanceNetting>
              rowKey="id"
              size="small"
              bordered
              {...nettings.tableProps}
              columns={nettingColumns}
            />
          </SectionCard>
        )}
    </>
  );
}
