import type { ProColumns } from '@ant-design/pro-components';
import { App, Card, Col, Empty, Row, Typography } from 'antd';
import { ResponsiveProTable } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount } from '@/utils/format';
import type { useVerificationAllocations } from './useVerificationAllocations';
import type { useVerificationCandidates } from './useVerificationCandidates';
import { verificationSelectedSnapshots } from './verification-candidates';

export function VerificationCandidateTables({
  open,
  canOperate,
  organizationId,
  settlementPartyId,
  currency,
  candidates: { candidateScopeKey, loadBillCandidates, loadCashflowCandidates },
  selection: {
    selectedBillIds,
    selectedCashflowIds,
    setSelectedBills,
    setSelectedCashflows,
  },
  invalidateSubmitSession,
}: {
  open: boolean;
  canOperate: boolean;
  organizationId?: string;
  settlementPartyId?: string;
  currency: string;
  candidates: Pick<
    ReturnType<typeof useVerificationCandidates>,
    'candidateScopeKey' | 'loadBillCandidates' | 'loadCashflowCandidates'
  >;
  selection: Pick<
    ReturnType<typeof useVerificationAllocations>,
    | 'selectedBillIds'
    | 'selectedCashflowIds'
    | 'setSelectedBills'
    | 'setSelectedCashflows'
  >;
  invalidateSubmitSession: () => void;
}) {
  const { message } = App.useApp();
  const cashflowColumns: ProColumns<API.FinanceCashflow>[] = [
    { title: '流水号', dataIndex: 'flowNo', width: 150 },
    { title: '交易日', dataIndex: 'transactionDate', width: 105 },
    {
      title: '未核销余额',
      dataIndex: 'unverifiedAmount',
      align: 'right',
      render: (_, record) =>
        `${formatAmount(record.unverifiedAmount)} ${currency}`,
    },
  ];
  const billColumns: ProColumns<API.FinanceBill>[] = [
    { title: '账单号', dataIndex: 'billNo', width: 150 },
    { title: '创建日期', dataIndex: 'billDate', width: 105 },
    {
      title: '未核销余额',
      dataIndex: 'unverifiedAmount',
      align: 'right',
      render: (_, record) =>
        `${formatAmount(record.unverifiedAmount)} ${currency}`,
    },
  ];
  const cashflowColumnSettings = useColumnSettings<
    ProColumns<API.FinanceCashflow>
  >({
    tableKey: 'finance:verification-cashflow-candidates',
    columns: cashflowColumns,
  });
  const billColumnSettings = useColumnSettings<ProColumns<API.FinanceBill>>({
    tableKey: 'finance:verification-bill-candidates',
    columns: billColumns,
  });

  return !canOperate ? (
    <Empty description="请在有核销创建权限的公司工作区办理" />
  ) : !settlementPartyId ? (
    <Empty description="请先选择结算单位，再选择同方向、同币种的资金与账单" />
  ) : (
    <Row gutter={12}>
      <Col span={12}>
        <Card size="small" title="待核销资金">
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              marginBottom: 8,
            }}
          >
            {cashflowColumnSettings.entry}
          </div>
          <ResponsiveProTable<API.FinanceCashflow, { keyword?: string }>
            key={`cashflow:${candidateScopeKey}`}
            size="small"
            rowKey="id"
            columns={cashflowColumnSettings.columns}
            request={loadCashflowCandidates}
            manualRequest={!open || !canOperate}
            search={false}
            options={{
              search: {
                name: 'keyword',
                placeholder: '搜索流水号／单位／银行参考号',
              },
              density: false,
              setting: false,
              reload: true,
            }}
            tableAlertRender={false}
            pagination={{
              defaultPageSize: 20,
              showSizeChanger: true,
              pageSizeOptions: [20, 50, 100, 200],
            }}
            onRequestError={(error) =>
              message.error(getErrorMessage(error, '加载待核销资金失败'))
            }
            rowSelection={{
              selectedRowKeys: selectedCashflowIds,
              preserveSelectedRowKeys: true,
              onChange: (keys, rows) => {
                invalidateSubmitSession();
                setSelectedCashflows((previous) =>
                  verificationSelectedSnapshots(keys, rows, previous),
                );
              },
              getCheckboxProps: (record) => ({
                disabled:
                  !canOperate || record.organizationId !== organizationId,
              }),
            }}
          />
        </Card>
      </Col>
      <Col span={12}>
        <Card size="small" title="待核销账单">
          <Typography.Text type="secondary">
            仅列出已登记发票（含部分开票）或无需发票且尚有余额的账单。
          </Typography.Text>
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              marginBottom: 8,
            }}
          >
            {billColumnSettings.entry}
          </div>
          <ResponsiveProTable<API.FinanceBill, { keyword?: string }>
            key={`bill:${candidateScopeKey}`}
            size="small"
            rowKey="id"
            columns={billColumnSettings.columns}
            request={loadBillCandidates}
            manualRequest={!open || !canOperate}
            search={false}
            options={{
              search: {
                name: 'keyword',
                placeholder: '搜索账单号／单位／订单号',
              },
              density: false,
              setting: false,
              reload: true,
            }}
            tableAlertRender={false}
            pagination={{
              defaultPageSize: 20,
              showSizeChanger: true,
              pageSizeOptions: [20, 50, 100, 200],
            }}
            onRequestError={(error) =>
              message.error(getErrorMessage(error, '加载待核销账单失败'))
            }
            rowSelection={{
              selectedRowKeys: selectedBillIds,
              preserveSelectedRowKeys: true,
              onChange: (keys, rows) => {
                invalidateSubmitSession();
                setSelectedBills((previous) =>
                  verificationSelectedSnapshots(keys, rows, previous),
                );
              },
              getCheckboxProps: (record) => ({
                disabled:
                  !canOperate || record.organizationId !== organizationId,
              }),
            }}
          />
        </Card>
      </Col>
    </Row>
  );
}
