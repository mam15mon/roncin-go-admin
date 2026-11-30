import { PageContainer } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Descriptions,
  Space,
  type TableColumnsType,
  Tag,
} from 'antd';
import React, { useState } from 'react';
import { useParams } from 'react-router';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import {
  PageHeaderShell,
  SectionCard,
  ResponsiveTable as Table,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import {
  businessTypeMeta,
  normalizeBusinessType,
  statusText,
} from '@/constants/statusMeta';
import { FeeCorrectionSection } from '@/features/orders/fee-correction';
import { orderDetailPath } from '@/features/orders/navigation';
import { history } from '@/router/history';
import { settlementServiceGetFeeLedgerOrderDetail } from '@/services/roncin/settlementService';
import { formatAmount, formatDate, trimDecimal } from '@/utils/format';
import { FeeFinanceTermsEditor } from './components/FeeFinanceTermsEditor';

const amountCellStyle: React.CSSProperties = {
  fontVariantNumeric: 'tabular-nums',
};

export default function FinanceFeeDetailPage() {
  const { orderId = '' } = useParams<{ orderId: string }>();
  const { initialState } = useInitialState();
  const access = useAccess();
  const organizationId = initialState?.currentUser?.currentOrganization?.id;
  const query = useQuery({
    queryKey: ['finance', 'fee-detail', organizationId, orderId],
    enabled: Boolean(orderId && organizationId && access.canReadFinanceFees),
    queryFn: async () => {
      const response = await settlementServiceGetFeeLedgerOrderDetail({
        orderId,
      });
      if (
        response?.success !== true ||
        !response?.data ||
        response.data.orderId !== orderId ||
        response.data.organizationId !== organizationId
      )
        throw new Error('费用台账详情与当前公司或订单不一致');
      return response.data;
    },
  });
  const detail =
    access.canReadFinanceFees && organizationId ? query.data : undefined;
  const orderFeesPath =
    detail &&
    access.canAccessOrderFees(normalizeBusinessType(detail.businessType))
      ? orderDetailPath(detail.businessType, orderId, true)
      : undefined;
  // 财务详情只读审核更正，没有发起入口；无记录时整节隐藏，组件保持挂载以便加载记录。
  const [hasCorrections, setHasCorrections] = useState(false);
  const loading = query.isFetching;

  const feeColumns: TableColumnsType<API.FeeLedgerItem> = [
    { title: '费用名称', dataIndex: 'feeName', width: 180 },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 80,
      render: (value) => (
        <Tag color={value === 'RECEIVABLE' ? 'green' : 'volcano'}>
          {value === 'RECEIVABLE' ? '应收' : '应付'}
        </Tag>
      ),
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyName',
      width: 260,
      ellipsis: true,
    },
    {
      title: '原币金额',
      key: 'amount',
      width: 160,
      align: 'right',
      render: (_, row) => (
        <span style={amountCellStyle}>
          {formatAmount(row.totalAmount)} {row.currency || ''}
        </span>
      ),
    },
    {
      title: '折本币',
      key: 'base',
      width: 160,
      align: 'right',
      render: (_, row) => (
        <span style={amountCellStyle}>
          {formatAmount(row.baseCurrencyAmount)} {row.baseCurrency || ''}
        </span>
      ),
    },
    {
      title: '汇率',
      dataIndex: 'exchangeRate',
      align: 'right',
      width: 95,
      render: (value?: string) => trimDecimal(value),
    },
    {
      title: '税率(%)',
      dataIndex: 'taxRate',
      align: 'right',
      width: 85,
      render: (value?: string) => trimDecimal(value),
    },
    {
      title: '税额',
      dataIndex: 'taxAmount',
      align: 'right',
      width: 120,
      render: (value?: string) => formatAmount(value),
    },
    {
      title: '录入日期',
      dataIndex: 'createdAt',
      width: 160,
      render: (value?: string) => formatDate(value, 'minute'),
    },
  ];

  const feeColumnSettings = useColumnSettings<
    TableColumnsType<API.FeeLedgerItem>[number]
  >({
    tableKey: 'finance:fee-detail-lines',
    columns: feeColumns,
  });

  return (
    <PageContainer
      title={false}
      breadcrumbRender={false}
      header={{ title: false, style: { padding: 0 } }}
      style={{ backgroundColor: '#f5f7fa' }}
    >
      <PageHeaderShell
        title="费用台账详情"
        subTitle="仅展示当前财务费用读取权限范围内的订单费用"
        onBack={() => history.push('/finance/fees')}
        extra={
          orderFeesPath && (
            <Button onClick={() => history.push(orderFeesPath)}>
              前往订单费用
            </Button>
          )
        }
      />
      {query.isError && (
        <Alert type="error" title="费用台账详情加载失败，请刷新重试" />
      )}
      <SectionCard title="订单信息">
        <Descriptions
          size="small"
          column={{ xs: 1, md: 3 }}
          items={[
            {
              key: 'orderNo',
              label: '订单编号',
              children: detail?.orderNo || '-',
            },
            {
              key: 'business',
              label: '业务类型',
              children: statusText(
                businessTypeMeta,
                normalizeBusinessType(detail?.businessType),
              ),
            },
            {
              key: 'customer',
              label: '委托单位',
              children: detail?.customerName || '-',
            },
            ...(detail?.amountsByBaseCurrency ?? []).flatMap((item) => {
              const currency = item.baseCurrency || '-';
              return [
                {
                  key: `receivable-${currency}`,
                  label: `应收（${currency}）`,
                  children: (
                    <span style={amountCellStyle}>
                      {formatAmount(item.receivableBaseAmount ?? '0')}
                    </span>
                  ),
                },
                {
                  key: `payable-${currency}`,
                  label: `应付（${currency}）`,
                  children: (
                    <span style={amountCellStyle}>
                      {formatAmount(item.payableBaseAmount ?? '0')}
                    </span>
                  ),
                },
                {
                  key: `profit-${currency}`,
                  label: `毛利（${currency}）`,
                  children: (
                    <strong
                      style={{
                        ...amountCellStyle,
                        color:
                          Number(item.profitBaseAmount ?? 0) < 0
                            ? '#cf1322'
                            : '#1677ff',
                      }}
                    >
                      {formatAmount(item.profitBaseAmount ?? '0')}
                    </strong>
                  ),
                },
              ];
            }),
          ]}
        />
      </SectionCard>
      <SectionCard
        title={`费用明细${detail ? `（${detail.fees?.length ?? 0} 笔）` : ''}`}
        extra={
          <Space wrap>
            {detail &&
              organizationId &&
              (access.canOverrideFeeExchangeRate ||
                access.canEditFeeTaxRate) && (
                <FeeFinanceTermsEditor
                  key={`${organizationId}:${orderId}`}
                  orderId={orderId}
                  organizationId={organizationId}
                  canAdjustExchangeRate={access.canOverrideFeeExchangeRate}
                  canEditTaxRate={access.canEditFeeTaxRate}
                  onSaved={query.refetch}
                />
              )}
            {feeColumnSettings.entry}
          </Space>
        }
        className="roncin-section-card--flush"
      >
        <Table<API.FeeLedgerItem>
          rowKey="id"
          loading={loading}
          pagination={false}
          dataSource={detail?.fees ?? []}
          columns={feeColumnSettings.columns}
        />
      </SectionCard>
      {detail && (
        <SectionCard
          title="费用更正记录与审核"
          style={hasCorrections ? undefined : { display: 'none' }}
        >
          <FeeCorrectionSection
            key={`${organizationId}:${orderId}`}
            orderId={orderId}
            onRecordsLoaded={setHasCorrections}
          />
        </SectionCard>
      )}
    </PageContainer>
  );
}
