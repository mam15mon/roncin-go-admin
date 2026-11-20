import type { ProColumns } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Card,
  Col,
  Form,
  Input,
  Row,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import type { NamePath } from 'antd/es/form/interface';
import React from 'react';
import { useAccess } from '@/app/access';
import {
  CollapsibleNotesField,
  ResponsiveProTable as ProTable,
  SectionCard,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { InvoiceRegistrationEditor } from '@/features/finance/invoice-registration';
import { currencyOptionsQueryOptions } from '@/features/master-data/currencies';
import { formatAmount } from '@/utils/format';
import BillDueSettings from './BillDueSettings';
import BillTermsCreditWarnings from './BillTermsCreditWarnings';
import BillVerificationFields from './BillVerificationFields';
import { billDueResult } from './billDueSettings';
import SettlementAccountSelect from './SettlementAccountSelect';

const { Text } = Typography;

/** 只读字段与输入框同高，保证同一行标签和值对齐。 */
const readonlyValueStyle: React.CSSProperties = {
  display: 'block',
  lineHeight: '32px',
  fontVariantNumeric: 'tabular-nums',
};

type BillGroupCardProps = {
  group: API.BillBatchPreviewGroup;
  organizationId: string;
  sessionIdentity: string;
  feeColumns: ProColumns<API.FeeLedgerItem>[];
  directionText: (dir?: string) => string;
  onConfigurationChange: () => void;
};

export default function BillGroupCard({
  group,
  organizationId,
  sessionIdentity,
  feeColumns,
  directionText,
  onConfigurationChange,
}: BillGroupCardProps) {
  const form = Form.useFormInstance();
  const access = useAccess();
  const groupKey = group.groupKey || '';
  const currenciesQuery = useQuery({
    ...currencyOptionsQueryOptions(),
  });
  const currencyOptions = currenciesQuery.data ?? [];

  const dueMode = Form.useWatch(['groups', groupKey, 'dueMode'], {
    form,
    preserve: true,
  });
  const paymentTermsDays = Form.useWatch(
    ['groups', groupKey, 'paymentTermsDays'],
    { form, preserve: true },
  );
  const dueDate = Form.useWatch(['groups', groupKey, 'dueDate'], {
    form,
    preserve: true,
  });
  const invoices = Form.useWatch(['groups', groupKey, 'invoices'], {
    form,
    preserve: true,
  });
  const invoiceCount = Array.isArray(invoices) ? invoices.length : 0;
  const { effectiveDueDate } = billDueResult(group.billDate, {
    dueMode,
    paymentTermsDays,
    dueDate,
  });

  const feeColumnSettings = useColumnSettings<ProColumns<API.FeeLedgerItem>>({
    tableKey: 'finance:bill-group-fees',
    columns: feeColumns,
  });

  return (
    <Card
      size="small"
      style={{ marginBottom: 16 }}
      title={
        <Space wrap>
          <Tag color={group.direction === 'RECEIVABLE' ? 'green' : 'volcano'}>
            {directionText(group.direction)}
          </Tag>
          <span style={{ fontWeight: 600 }}>{group.settlementPartyName}</span>
          {group.isCasual && <Tag color="orange">散客</Tag>}
          <Text type="secondary">
            {group.orderNo ? `订单 ${group.orderNo}` : '多订单汇总'}
          </Text>
          {group.taxRate != null && <Tag>{Number(group.taxRate)}% 税率</Tag>}
          <Tag color="geekblue">{group.fees?.length || 0} 笔费用</Tag>
        </Space>
      }
      extra={
        <Text strong style={{ color: '#1677ff', fontSize: 14 }}>
          {formatAmount(group.totalAmount)} {group.currency || '未配置币种'}
        </Text>
      }
    >
      {group.availableAfterNetting !== undefined && (
        <Space style={{ marginBottom: 12 }}>
          <span>
            对冲抵扣：{formatAmount(group.nettingAmount ?? '0')}{' '}
            {group.currency}
          </span>
          <span>
            可核销余额：{formatAmount(group.availableAfterNetting)}{' '}
            {group.currency}
          </span>
        </Space>
      )}
      {!group.configurationComplete && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="这张账单还有必填资料没补全"
          description="请补齐结算账户或汇率后，点击「刷新账单」。"
        />
      )}
      <BillTermsCreditWarnings
        direction={group.direction}
        isCasual={group.isCasual}
        billDate={group.billDate}
        effectiveDueDate={effectiveDueDate}
        creditLimitAmount={group.creditLimitAmount}
        creditCurrency={group.creditCurrency}
        currentUnsettledAmount={group.currentUnsettledAmount}
        isCreditExceeded={group.isCreditExceeded}
        billAmount={group.totalAmount}
        billCurrency={group.currency}
      />
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item
            name={['groups', groupKey, 'statementTitle'] as NamePath}
            label="对账抬头"
            rules={[
              { required: true, whitespace: true, message: '请输入对账抬头' },
              { max: 200, message: '对账抬头不能超过 200 字' },
            ]}
          >
            <Input placeholder="默认使用结算单位名称，可编辑" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <SettlementAccountSelect
            group={group}
            organizationId={organizationId}
            sessionIdentity={sessionIdentity}
            onConfigurationChange={onConfigurationChange}
          />
        </Col>
        <Col xs={24} md={12}>
          <BillDueSettings
            billDate={group.billDate}
            namePrefix={['groups', groupKey]}
            termsRequired={group.defaultPaymentTermsDays != null}
          />
        </Col>
        <Col xs={12} md={6}>
          <Form.Item label="创建日期" tooltip="建账时由系统记录，之后不再变化">
            <Text style={readonlyValueStyle}>{group.billDate || '-'}</Text>
          </Form.Item>
        </Col>
        <Col xs={12} md={6}>
          <Form.Item label="账单币种">
            <Text style={readonlyValueStyle}>{group.currency || '-'}</Text>
          </Form.Item>
        </Col>
        <Col span={24}>
          <CollapsibleNotesField
            name={['groups', groupKey, 'note'] as NamePath}
            label="备注"
            placeholder="请输入备注"
            maxLength={500}
            rules={[{ max: 500, message: '备注不能超过 500 字' }]}
          />
        </Col>
      </Row>
      <SectionCard
        title={`费用明细（${group.fees?.length || 0} 笔）`}
        extra={feeColumnSettings.entry}
        className="roncin-section-card--flush"
      >
        <ProTable<API.FeeLedgerItem>
          rowKey="id"
          size="small"
          search={false}
          options={false}
          toolBarRender={false}
          cardProps={false}
          pagination={false}
          columns={feeColumnSettings.columns}
          dataSource={group.fees || []}
        />
      </SectionCard>
      <SectionCard title="预计开票（可选）" collapsible defaultCollapsed>
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item
              name={['groups', groupKey, 'estimatedInvoiceCurrency']}
              label="预计开票币种"
            >
              <Select
                allowClear
                placeholder="默认使用账单币种，可调整"
                options={currencyOptions}
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item
              name={['groups', groupKey, 'estimatedInvoiceRate']}
              label="预计开票汇率"
              rules={[
                ({ getFieldValue }) => ({
                  validator: async (_, rate) => {
                    const currency = getFieldValue([
                      'groups',
                      groupKey,
                      'estimatedInvoiceCurrency',
                    ]);
                    const normalizedRate = rate?.trim();
                    if (!currency) {
                      if (normalizedRate) {
                        throw new Error(
                          '填写预计开票汇率时必须选择预计开票币种',
                        );
                      }
                      return;
                    }
                    if (currency !== group.currency && !normalizedRate) {
                      throw new Error(
                        '预计开票币种与账单币种不同时必须填写预计开票汇率',
                      );
                    }
                    if (normalizedRate) {
                      const num = Number(normalizedRate);
                      if (Number.isNaN(num) || num <= 0) {
                        throw new Error('预计开票汇率必须为大于 0 的有效数字');
                      }
                    }
                    if (
                      currency === group.currency &&
                      normalizedRate &&
                      Number(normalizedRate) !== 1
                    ) {
                      throw new Error(
                        '预计开票币种与账单币种相同时，汇率必须为 1',
                      );
                    }
                  },
                }),
              ]}
            >
              <Input placeholder="可调整" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Space orientation="vertical" size={2}>
              <Text>
                预计开票金额：
                {group.estimatedInvoiceAmount
                  ? `${formatAmount(group.estimatedInvoiceAmount)} ${group.estimatedInvoiceCurrency || ''}`.trim()
                  : '-'}
              </Text>
              <Text>
                折本位币金额：
                {group.baseCurrencyAmount
                  ? `${formatAmount(group.baseCurrencyAmount)} ${group.baseCurrency || ''}`.trim()
                  : '-'}
              </Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                实际开票时按开票日期重新确定。
              </Text>
            </Space>
          </Col>
        </Row>
      </SectionCard>
      {access.canCreateFinanceInvoices &&
        access.canOperateOrganization(organizationId) && (
          <SectionCard
            title={`同次登记发票（可选）${invoiceCount ? `· 已填 ${invoiceCount} 张` : ''}`}
            collapsible
            defaultCollapsed
          >
            <InvoiceRegistrationEditor
              name={['groups', groupKey, 'invoices']}
              organizationId={organizationId}
              settlementPartyId={group.settlementPartyId ?? ''}
              bills={[
                {
                  id: groupKey,
                  version: '1',
                  billNo: group.settlementPartyName,
                  currency: group.currency,
                  fees: (group.fees ?? []).map((fee) => ({
                    orderFeeId: fee.id ?? '',
                    feeCode: fee.feeCode,
                    feeName: fee.feeName,
                    totalAmount: fee.totalAmount,
                    invoiceableAmount: fee.totalAmount,
                    sourceTaxRate: fee.taxRate,
                  })),
                },
              ]}
            />
          </SectionCard>
        )}
      <BillVerificationFields group={group} organizationId={organizationId} />
    </Card>
  );
}
