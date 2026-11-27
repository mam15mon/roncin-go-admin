import { useQuery } from '@tanstack/react-query';
import { App, type TableColumnsType, Tag } from 'antd';
import Decimal from 'decimal.js';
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
import { ensureListResponse, isWriteResponse, unwrapList } from '@/utils/api';
import { formatAmount, formatDate } from '@/utils/format';
import { makeVersionActions } from '@/utils/versionActions';

type Props = {
  bill: API.FinanceBill;
  active: boolean;
  onChanged?: () => void;
};

export default function BillSettlementHistorySection({
  bill,
  active,
  onChanged,
}: Props) {
  const access = useAccess();
  const { message, modal } = App.useApp();
  const getModalOwnerSignal = useModalOwnerSignal();
  const canOperateBillOrg =
    active &&
    Boolean(bill.id) &&
    access.canOperateOrganization(bill.organizationId);
  const canReadVerifications =
    canOperateBillOrg && Boolean(access.canReadFinanceVerifications);
  const canReadNettings =
    canOperateBillOrg && Boolean(access.canReadFinanceNettings);

  const verificationsQuery = useQuery({
    queryKey: ['finance', 'bill-verifications', bill.organizationId, bill.id],
    enabled: canReadVerifications,
    meta: { errorMessage: '加载账单核销记录失败' },
    queryFn: async ({ signal }) => {
      const response = await settlementServiceListVerifications(
        {
          organizationId: bill.organizationId,
          billId: bill.id,
          page: 1,
          pageSize: 50,
        },
        { signal, skipErrorHandler: true },
      );
      ensureListResponse(response, '加载账单核销记录失败');
      return unwrapList(response);
    },
  });

  const nettingsQuery = useQuery({
    queryKey: ['finance', 'bill-nettings', bill.organizationId, bill.id],
    enabled: canReadNettings,
    meta: { errorMessage: '加载账单对冲记录失败' },
    queryFn: async ({ signal }) => {
      const response = await settlementServiceListNettings(
        {
          organizationId: bill.organizationId,
          billId: bill.id,
          page: 1,
          pageSize: 50,
        },
        { signal, skipErrorHandler: true },
      );
      ensureListResponse(response, '加载账单对冲记录失败');
      return unwrapList(response);
    },
  });

  if (!access.canReadFinanceVerifications && !access.canReadFinanceNettings) {
    return null;
  }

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
      await verificationsQuery.refetch();
      onChanged?.();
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
      await nettingsQuery.refetch();
      onChanged?.();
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
          .reduce(
            (acc, item) => acc.plus(item.amount ?? '0'),
            new Decimal(0),
          );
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
    ...(access.canDeleteFinanceVerifications && canOperateBillOrg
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
          .reduce(
            (acc, item) => acc.plus(item.amount ?? '0'),
            new Decimal(0),
          );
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
    ...(access.canDeleteFinanceNettings && canOperateBillOrg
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

  const verifications = verificationsQuery.data ?? [];
  const nettings = nettingsQuery.data ?? [];

  return (
    <>
      {access.canReadFinanceVerifications && (
        <SectionCard
          title={`已有核销记录（${verifications.length}）`}
          style={{ marginTop: 16 }}
        >
          <Table<API.FinanceVerification>
            rowKey="id"
            size="small"
            bordered
            loading={verificationsQuery.isFetching}
            pagination={false}
            dataSource={verifications}
            columns={verificationColumns}
          />
        </SectionCard>
      )}
      {access.canReadFinanceNettings &&
        (nettings.length > 0 || nettingsQuery.isFetching) && (
          <SectionCard
            title={`已有对冲记录（${nettings.length}）`}
            style={{ marginTop: 16 }}
          >
            <Table<API.FinanceNetting>
              rowKey="id"
              size="small"
              bordered
              loading={nettingsQuery.isFetching}
              pagination={false}
              dataSource={nettings}
              columns={nettingColumns}
            />
          </SectionCard>
        )}
    </>
  );
}
