import { CheckCircleOutlined, EditOutlined } from '@ant-design/icons';
import {
  Button,
  Descriptions,
  Flex,
  Space,
  type TableColumnsType,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import React from 'react';
import {
  DescriptionsDetailModal,
  DItem,
  ResponsiveTable as Table,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { statusTag } from '@/constants/statusMeta';
import { billBusinessStatusMeta } from '@/features/finance/bill-status';
import { formatAmount, trimDecimal } from '@/utils/format';
import BillFeeMaintenance from './BillFeeMaintenance';
import BillInvoiceExemptionSection, {
  type BillInvoiceExemptionActions,
} from './BillInvoiceExemptionSection';
import BillInvoiceRegistrationSection from './BillInvoiceRegistrationSection';
import BillSettlementHistorySection from './BillSettlementHistorySection';
import { billExchangeRateSourceMeta } from './billRateSource';

const { Text } = Typography;

interface BillDetailModalProps {
  open: boolean;
  loading: boolean;
  detail?: API.FinanceBill;
  onClose: () => void;
  /** 有编辑权限且账单可编辑时提供：修改对账抬头、账期、结算账户、预计开票和备注。 */
  canEdit?: boolean;
  onEdit?: (bill: API.FinanceBill) => void;
  /** 有核销创建权限且账单满足开票/免票及余额条件时提供直达核销按钮。 */
  canVerify?: boolean;
  onVerify?: (bill: API.FinanceBill) => void;
  /** 具备账单编辑权限时提供：在账单行上启用费用增删。 */
  invoiceExemptionActions?: BillInvoiceExemptionActions;
  onRegistrationUpdated?: () => void;
  onSettlementChanged?: () => void;
  feeMaintenance?: {
    onUpdated: (bill: API.FinanceBill) => void;
    onRefresh: () => void;
  };
}

export default function BillDetailModal({
  open,
  loading,
  detail,
  onClose,
  canEdit,
  onEdit,
  canVerify,
  onVerify,
  feeMaintenance,
  invoiceExemptionActions,
  onRegistrationUpdated,
  onSettlementChanged,
}: BillDetailModalProps) {
  const lineColumns: TableColumnsType<API.FinanceBillLine> = [
    { title: '订单编号', dataIndex: 'orderNo', width: 130 },
    { title: '费用代码', dataIndex: 'feeCode', width: 90 },
    { title: '费用名称', dataIndex: 'feeName', ellipsis: true },
    {
      title: '税率',
      dataIndex: 'taxRate',
      align: 'right',
      width: 70,
      render: (value) => (value == null ? '-' : `${Number(value)}%`),
    },
    {
      title: '不含税金额',
      dataIndex: 'netAmount',
      align: 'right',
      width: 120,
      render: (val, row) =>
        val ? `${formatAmount(val)} ${row.currency}` : '-',
    },
    {
      title: '税额',
      dataIndex: 'taxAmount',
      align: 'right',
      width: 100,
      render: (val, row) =>
        val ? `${formatAmount(val)} ${row.currency}` : '-',
    },
    {
      title: '含税金额',
      dataIndex: 'totalAmount',
      width: 130,
      render: (_, row) => (
        <strong>
          {formatAmount(row.totalAmount)} {row.currency}
        </strong>
      ),
      align: 'right',
    },
    {
      title: '已登记金额',
      key: 'invoicedAmount',
      align: 'right',
      width: 110,
      render: (_, row) => formatAmount(row.invoicedAmount ?? '0'),
    },
    {
      title: '可登记余额',
      key: 'invoiceableAmount',
      align: 'right',
      width: 110,
      render: (_, row) => formatAmount(row.invoiceableAmount),
    },
    {
      title: '汇率',
      dataIndex: 'exchangeRate',
      align: 'right',
      width: 115,
      render: (val, row) => {
        if (!val) return '-';
        const meta = billExchangeRateSourceMeta(
          row.exchangeRateSource,
          row.currency,
          row.baseCurrency,
        );
        return (
          <Space size={4}>
            <span>{trimDecimal(val)}</span>
            {row.exchangeRateSource === 'MANUAL' && meta ? (
              <Tag color={meta.color} style={{ margin: 0, fontSize: 10 }}>
                {meta.label}
              </Tag>
            ) : null}
          </Space>
        );
      },
    },
    {
      title: '汇率日期',
      dataIndex: 'exchangeRateDate',
      width: 105,
      render: (val) => val || '-',
    },
    {
      title: '费用折本币',
      key: 'baseCurrencyAmount',
      width: 140,
      render: (_, row) =>
        `${formatAmount(row.baseCurrencyAmount)} ${row.baseCurrency}`,
      align: 'right',
    },
  ];

  const lineColumnSettings = useColumnSettings<
    TableColumnsType<API.FinanceBillLine>[number]
  >({
    tableKey: 'finance:bill-lines',
    columns: lineColumns,
  });

  return (
    <DescriptionsDetailModal
      title={(current) => `账单详情 ${current?.billNo || ''}`}
      open={open}
      detail={detail}
      loading={loading}
      column={3}
      onClose={onClose}
      header={(current) => (
        <Flex
          justify="space-between"
          align="center"
          style={{ marginBottom: 8 }}
        >
          <Text strong>账单信息</Text>
          <Space>
            {canVerify && onVerify ? (
              <Button
                type="primary"
                icon={<CheckCircleOutlined />}
                onClick={() => onVerify(current)}
              >
                去核销
              </Button>
            ) : null}
            {canEdit && onEdit ? (
              <Button icon={<EditOutlined />} onClick={() => onEdit(current)}>
                编辑账单信息
              </Button>
            ) : null}
          </Space>
        </Flex>
      )}
      descriptions={(detail) => (
        <>
          <Descriptions.Item label="状态">
            {statusTag(billBusinessStatusMeta, detail.businessStatus ?? 0)}
          </Descriptions.Item>
          <Descriptions.Item label="方向">
            {detail.direction === 'RECEIVABLE' ? '应收' : '应付'}
          </Descriptions.Item>
          <Descriptions.Item label="结算单位">
            {detail.settlementPartyName}
          </Descriptions.Item>
          <Descriptions.Item label="结算账户">
            {detail.settlementAccountName ||
              detail.settlementAccountHolder ||
              '-'}
          </Descriptions.Item>
          <Descriptions.Item label="账户户名">
            {detail.settlementAccountHolder || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="开户银行">
            {detail.settlementBankName || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="银行账号">
            {detail.settlementBankAccount || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="账户币种">
            {detail.settlementAccountCurrency || '-'}
          </Descriptions.Item>
          {detail.settlementSwiftCode && (
            <Descriptions.Item label="SWIFT Code">
              {detail.settlementSwiftCode}
            </Descriptions.Item>
          )}
          <DItem label="建单批次">{detail.batchNo}</DItem>
          <DItem label="对账抬头">{detail.statementTitle}</DItem>
          <Descriptions.Item label="含税总额">
            <strong style={{ color: '#262626' }}>
              {formatAmount(detail.totalAmount)} {detail.currency}
            </strong>
          </Descriptions.Item>
          <Descriptions.Item label="不含税金额">
            {detail.netAmount
              ? `${formatAmount(detail.netAmount)} ${detail.currency}`
              : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="税额汇总">
            {detail.taxAmount
              ? `${formatAmount(detail.taxAmount)} ${detail.currency}`
              : '0.00'}
          </Descriptions.Item>
          <Descriptions.Item label="账单汇率">
            {detail.exchangeRate ? (
              <Space size={4}>
                <span>{trimDecimal(detail.exchangeRate)}</span>
                {(() => {
                  const meta = billExchangeRateSourceMeta(
                    detail.exchangeRateSource,
                    detail.currency,
                    detail.baseCurrency,
                  );
                  if (!meta) return null;
                  const tagColor =
                    meta.color === 'default' &&
                    detail.exchangeRateSource !== 'BASE_CURRENCY'
                      ? 'blue'
                      : meta.color;
                  const tag = (
                    <Tag color={tagColor} style={{ margin: 0 }}>
                      {meta.label}
                    </Tag>
                  );
                  return meta.tooltip ? (
                    <Tooltip title={meta.tooltip}>{tag}</Tooltip>
                  ) : (
                    tag
                  );
                })()}
              </Space>
            ) : (
              '-'
            )}
          </Descriptions.Item>
          <Descriptions.Item label="折本币总额">
            <strong style={{ color: '#1677ff' }}>
              {formatAmount(detail.baseCurrencyAmount)} {detail.baseCurrency}
            </strong>
          </Descriptions.Item>
          <Descriptions.Item label="汇率生效日期">
            {detail.exchangeRateDate ||
              (detail.exchangeRateSource === 'DERIVED'
                ? '按明细（多日期）'
                : '-')}
          </Descriptions.Item>
          <Descriptions.Item label="创建日期">
            {detail.billDate}
          </Descriptions.Item>
          <Descriptions.Item label="到期日">
            {detail.dueDate || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="账期">
            {detail.paymentTermsDays == null
              ? '-'
              : `${detail.paymentTermsDays} 天`}
          </Descriptions.Item>
          <Descriptions.Item label="费用笔数">
            {detail.feeCount} 笔
          </Descriptions.Item>
          <Descriptions.Item label="预计开票币种">
            {detail.estimatedInvoiceCurrency || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="预计开票汇率">
            {detail.estimatedInvoiceRate
              ? trimDecimal(detail.estimatedInvoiceRate)
              : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="预计开票金额">
            {detail.estimatedInvoiceAmount
              ? `${formatAmount(detail.estimatedInvoiceAmount)} ${detail.estimatedInvoiceCurrency || ''}`.trim()
              : '-'}
          </Descriptions.Item>
          {/* column=3 下「预计开票金额」独占新行首列，备注补满剩余两列，避免行合计超出 column */}
          <DItem label="备注" span={2}>
            {detail.note}
          </DItem>
        </>
      )}
    >
      {(detail) => (
        <>
          {feeMaintenance ? (
            <BillFeeMaintenance
              key={detail.id}
              bill={detail}
              lineColumns={lineColumnSettings.columns}
              toolbarExtra={lineColumnSettings.entry}
              onUpdated={feeMaintenance.onUpdated}
              onRefresh={feeMaintenance.onRefresh}
            />
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  marginBottom: 8,
                }}
              >
                {lineColumnSettings.entry}
              </div>
              <Table<API.FinanceBillLine>
                rowKey="id"
                size="small"
                bordered
                pagination={false}
                dataSource={(detail.lines ?? []).filter(
                  (line) => line.active === true,
                )}
                columns={lineColumnSettings.columns}
              />
            </>
          )}
          <BillInvoiceRegistrationSection
            bill={detail}
            active={open}
            onRefresh={onRegistrationUpdated}
          />
          <BillInvoiceExemptionSection
            bill={detail}
            actions={open ? invoiceExemptionActions : undefined}
          />
          <BillSettlementHistorySection
            bill={detail}
            active={open}
            onChanged={onSettlementChanged}
          />
        </>
      )}
    </DescriptionsDetailModal>
  );
}
