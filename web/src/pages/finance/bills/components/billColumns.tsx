import { DeleteOutlined, EyeOutlined } from '@ant-design/icons';
import type { ProColumns } from '@ant-design/pro-components';
import { Space, Tag, Tooltip } from 'antd';
import dayjs from 'dayjs';
import { statusTag } from '@/constants/statusMeta';
import {
  billFeeLockFactLabels,
  billInvoiceProgressMeta,
  billSettlementProgressMeta,
} from '@/features/finance/bill-status';
import { formatAmount, trimDecimal } from '@/utils/format';
import { getBillProgressStatus } from './billProgressStatus';

interface GetFinanceBillColumnsParams {
  access: {
    canOperateOrganization: (organizationId?: string) => boolean;
    canUpdateFinanceBills?: boolean;
  };
  onOpenDetail: (bill: API.FinanceBill) => void;
  onDeleteBill: (bill: API.FinanceBill) => void;
}

export function getFinanceBillColumns({
  access,
  onOpenDetail,
  onDeleteBill,
}: GetFinanceBillColumnsParams): ProColumns<API.FinanceBill>[] {
  return [
    {
      title: '序号',
      dataIndex: 'index',
      valueType: 'index',
      width: 55,
      fixed: 'left',
    },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 75,
      fixed: 'left',
      valueType: 'select',
      valueEnum: { RECEIVABLE: { text: '应收' }, PAYABLE: { text: '应付' } },
      render: (_, row) => (
        <Tag
          color={row.direction === 'RECEIVABLE' ? 'green' : 'volcano'}
          style={{ margin: 0 }}
        >
          {row.direction === 'RECEIVABLE' ? '应收' : '应付'}
        </Tag>
      ),
    },
    {
      title: '账单用途',
      dataIndex: 'purpose',
      width: 115,
      search: false,
      render: (_, row) =>
        row.purpose === 'CORRECTION_REVERSAL' ? (
          <Tag color="orange">更正冲回</Tag>
        ) : (
          '正常费用'
        ),
    },
    {
      title: '状态',
      dataIndex: 'businessStatus',
      width: 100,
      search: false,
      render: (_, row) => {
        const status = getBillProgressStatus(row);
        return status ? (
          <Tag color={status.color} style={{ margin: 0 }}>
            {status.text}
          </Tag>
        ) : (
          '-'
        );
      },
    },
    {
      title: '账单编号',
      dataIndex: 'billNo',
      width: 170,
      copyable: true,
      search: false,
      render: (val, row) => (
        <a style={{ fontWeight: 500 }} onClick={() => void onOpenDetail(row)}>
          {val}
        </a>
      ),
    },
    {
      title: '建单批次',
      dataIndex: 'batchNo',
      width: 175,
      copyable: true,
      search: false,
      renderText: (value) => value || '-',
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyName',
      width: 220,
      ellipsis: true,
      search: false,
    },
    {
      title: '对账抬头',
      dataIndex: 'statementTitle',
      width: 200,
      ellipsis: true,
      search: false,
      renderText: (value) => value || '-',
    },
    {
      title: '账单金额',
      dataIndex: 'totalAmount',
      width: 140,
      align: 'right',
      search: false,
      render: (_, row) => (
        <strong style={{ color: '#262626' }}>
          {formatAmount(row.totalAmount)} {row.currency}
        </strong>
      ),
    },
    {
      title: '账单汇率',
      dataIndex: 'exchangeRate',
      width: 135,
      align: 'right',
      search: false,
      render: (_, row) => {
        if (!row.exchangeRate) return '-';
        const sourceLabel =
          row.exchangeRateSource === 'MANUAL'
            ? '手工'
            : row.exchangeRateSource === 'BASE_CURRENCY'
              ? '本币'
              : '系统';
        const sourceColor =
          row.exchangeRateSource === 'MANUAL' ? 'purple' : 'default';
        return (
          <Space size={4}>
            <span>{trimDecimal(row.exchangeRate)}</span>
            <Tag color={sourceColor} style={{ margin: 0, fontSize: 10 }}>
              {sourceLabel}
            </Tag>
          </Space>
        );
      },
    },
    {
      title: '折本币金额',
      dataIndex: 'baseCurrencyAmount',
      width: 150,
      align: 'right',
      search: false,
      render: (_, row) => (
        <strong
          style={{
            color: row.direction === 'RECEIVABLE' ? '#1677ff' : '#fa8c16',
          }}
        >
          {formatAmount(row.baseCurrencyAmount)} {row.baseCurrency}
        </strong>
      ),
    },
    {
      title: '已核销',
      dataIndex: 'verifiedAmount',
      width: 135,
      align: 'right',
      search: false,
      render: (_, row) =>
        `${formatAmount(row.verifiedAmount ?? '0')} ${row.currency}`,
    },
    {
      title: '待结算余额',
      dataIndex: 'unverifiedAmount',
      width: 140,
      align: 'right',
      search: false,
      render: (_, row) => (
        <strong
          style={{
            color:
              Number(row.unverifiedAmount || 0) > 0 ? '#cf1322' : '#389e0d',
          }}
        >
          {formatAmount(row.unverifiedAmount ?? '0')} {row.currency}
        </strong>
      ),
    },
    {
      title: '结算进度',
      dataIndex: 'settlementProgress',
      width: 95,
      search: false,
      render: (_, row) =>
        row.settlementProgress
          ? statusTag(billSettlementProgressMeta, row.settlementProgress)
          : '-',
    },
    {
      title: '开票进度',
      dataIndex: 'invoiceProgress',
      width: 95,
      search: false,
      render: (_, row) =>
        row.invoiceProgress
          ? statusTag(billInvoiceProgressMeta, row.invoiceProgress)
          : '-',
    },
    {
      title: '完成',
      dataIndex: 'completed',
      width: 80,
      search: false,
      // completed 为非 optional 布尔：ProtoJSON 省略即 false。
      render: (_, row) =>
        row.completed === true ? <Tag color="success">已完成</Tag> : '未完成',
    },
    {
      title: '费用数',
      dataIndex: 'feeCount',
      width: 75,
      search: false,
      align: 'center',
      render: (_, row) => {
        const facts = billFeeLockFactLabels(row);
        if (!facts.length) return row.feeCount ?? 0;
        return (
          <Space size={4}>
            <span>{row.feeCount ?? 0}</span>
            <Tag
              style={{ margin: 0 }}
              title={`已有${facts.join('、')}，费用不可增删`}
            >
              锁定
            </Tag>
          </Space>
        );
      },
    },
    {
      title: '创建日期',
      dataIndex: 'billDate',
      width: 120,
      search: false,
      render: (_, row) => row.billDate || '-',
    },
    {
      title: '到期日',
      dataIndex: 'dueDate',
      width: 150,
      search: false,
      render: (_, row) => {
        if (!row.dueDate) return '-';
        if (row.overdueDays && row.overdueDays > 0) {
          return (
            <Space size={4}>
              <span>{row.dueDate}</span>
              <Tag color="error" style={{ margin: 0 }}>
                逾期 {row.overdueDays} 天
              </Tag>
            </Space>
          );
        }
        return row.dueDate;
      },
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 160,
      search: false,
      render: (_, row) =>
        row.createdAt ? dayjs(row.createdAt).format('YYYY-MM-DD HH:mm') : '-',
    },
    {
      title: '操作',
      valueType: 'option',
      fixed: 'right',
      width: 120,
      render: (_, row) => [
        <a key="view" onClick={() => void onOpenDetail(row)}>
          <EyeOutlined /> 详情
        </a>,
        access.canUpdateFinanceBills &&
        access.canOperateOrganization(row.organizationId) ? (
          row.canDelete === true ? (
            <a
              key="delete"
              style={{ color: '#ff4d4f' }}
              onClick={() => onDeleteBill(row)}
            >
              <DeleteOutlined /> 删除
            </a>
          ) : (
            // 不可删除时置灰保留入口，悬停说明需先回退的单据。
            <Tooltip
              key="delete"
              title={row.deleteBlockedReason || '账单当前不可删除'}
            >
              <span
                aria-disabled="true"
                style={{ color: 'rgba(0, 0, 0, 0.25)', cursor: 'not-allowed' }}
              >
                <DeleteOutlined /> 删除
              </span>
            </Tooltip>
          )
        ) : null,
      ],
    },
  ];
}
