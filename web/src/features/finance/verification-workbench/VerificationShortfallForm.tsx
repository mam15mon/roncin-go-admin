import {
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Input,
  Row,
  Select,
  Space,
  Typography,
} from 'antd';
import Decimal from 'decimal.js';
import { HintTip } from '@/components/ui';
import { paymentMethodOptions } from '@/features/finance/cashflow-entry';
import type { useVerificationAllocations } from './useVerificationAllocations';

export function VerificationShortfallForm({
  currency,
  draft: {
    selectedBillAmount,
    selectedCashAmount,
    setAllocations,
    setShortfall,
    setShortfallEnabled,
    shortfall,
    shortfallEnabled,
  },
  markDraftDirty,
}: {
  currency: string;
  draft: Pick<
    ReturnType<typeof useVerificationAllocations>,
    | 'selectedBillAmount'
    | 'selectedCashAmount'
    | 'setAllocations'
    | 'setShortfall'
    | 'setShortfallEnabled'
    | 'shortfall'
    | 'shortfallEnabled'
  >;
  markDraftDirty: () => void;
}) {
  return (
    <Card size="small" style={{ marginTop: 12 }}>
      <Checkbox
        checked={shortfallEnabled}
        onChange={(event) => {
          markDraftDirty();
          setShortfallEnabled(event.target.checked);
          setAllocations([]);
        }}
      >
        补录差额收付款（与核销一起保存）
      </Checkbox>
      <HintTip content="最终保存时一起登记并确认流水、完成核销；取消不会产生流水。" />
      {shortfallEnabled && (
        <Space orientation="vertical" style={{ width: '100%', marginTop: 12 }}>
          <Row gutter={[12, 12]}>
            <Col span={8}>
              <Typography.Text>差额金额</Typography.Text>
              <Input
                aria-label="差额金额"
                value={shortfall.amount}
                suffix={currency}
                onChange={(event) => {
                  markDraftDirty();
                  setShortfall((value) => ({
                    ...value,
                    amount: event.target.value,
                  }));
                }}
              />
              <Button
                size="small"
                onClick={() => {
                  markDraftDirty();
                  setShortfall((value) => ({
                    ...value,
                    amount: Decimal.max(
                      selectedBillAmount.minus(selectedCashAmount),
                      0,
                    ).toFixed(),
                  }));
                }}
              >
                按已选余额填写差额
              </Button>
            </Col>
            <Col span={8}>
              <Typography.Text>交易日期</Typography.Text>
              <DatePicker
                aria-label="差额交易日期"
                value={shortfall.transactionDate}
                onChange={(date) => {
                  if (date) {
                    markDraftDirty();
                    setShortfall((value) => ({
                      ...value,
                      transactionDate: date,
                    }));
                  }
                }}
              />
            </Col>
            <Col span={8}>
              <Typography.Text>我方账户（必填）</Typography.Text>
              <Input
                aria-label="差额我方账户"
                value={shortfall.ourAccount}
                onChange={(event) => {
                  markDraftDirty();
                  setShortfall((value) => ({
                    ...value,
                    ourAccount: event.target.value,
                  }));
                }}
              />
            </Col>
            <Col span={8}>
              <Typography.Text>支付方式</Typography.Text>
              <Select
                aria-label="差额支付方式"
                style={{ width: '100%' }}
                value={shortfall.paymentMethod}
                options={paymentMethodOptions}
                onChange={(paymentMethod) => {
                  markDraftDirty();
                  setShortfall((value) => ({ ...value, paymentMethod }));
                }}
              />
            </Col>
            <Col span={8}>
              <Typography.Text>对方账户（散客供应商付款必填）</Typography.Text>
              <Input
                aria-label="差额对方账户"
                value={shortfall.counterpartyAccount}
                onChange={(event) => {
                  markDraftDirty();
                  setShortfall((value) => ({
                    ...value,
                    counterpartyAccount: event.target.value,
                  }));
                }}
              />
            </Col>
            <Col span={8}>
              <Typography.Text>银行参考号</Typography.Text>
              <Input
                aria-label="差额银行参考号"
                value={shortfall.bankReferenceNo}
                onChange={(event) => {
                  markDraftDirty();
                  setShortfall((value) => ({
                    ...value,
                    bankReferenceNo: event.target.value,
                  }));
                }}
              />
            </Col>
            <Col span={8}>
              <Typography.Text>结算汇率（可选）</Typography.Text>
              <Input
                aria-label="差额结算汇率"
                placeholder="留空按交易日期匹配周汇率，最多 4 位小数"
                value={shortfall.exchangeRate}
                onChange={(event) => {
                  markDraftDirty();
                  setShortfall((value) => ({
                    ...value,
                    exchangeRate: event.target.value,
                  }));
                }}
              />
            </Col>
          </Row>
        </Space>
      )}
    </Card>
  );
}
