import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Checkbox,
  Form,
  Input,
  Space,
  type TableColumnsType,
  Tooltip,
} from 'antd';
import { useEffect, useRef, useState } from 'react';
import { GuardedModalForm, ResponsiveTable as Table } from '@/components/ui';
import { OrderFeeDirection } from '@/enums.generated';
import { usePageForeground } from '@/hooks/usePageForeground';
import {
  getRequestErrorMessage,
  getRequestErrorStatus,
  type RequestError,
} from '@/requestErrorConfig';
import {
  orderFeeServiceAdjustOrderFeeFinanceTerms,
  orderFeeServiceGetOrderFeeReview,
} from '@/services/roncin/orderFeeService';
import { exchangeRatePattern, normalizeDecimalInput } from '@/utils/decimal';
import { formatAmount, trimDecimal } from '@/utils/format';

type Props = {
  orderId: string;
  organizationId: string;
  canAdjustExchangeRate: boolean;
  canEditTaxRate: boolean;
  onSaved: () => Promise<unknown>;
};
type Draft = {
  rates?: Record<string, { rate?: string; useSystem?: boolean }>;
  taxes?: Record<string, string>;
};

const groupKey = (row: API.OrderFee) => `${row.direction}:${row.currency}`;
const currencyMismatchReason =
  '订单应收与应付费用币种不一致或尚不完整，不能手工调整汇率';

function canFillManualRate(rows: API.OrderFee[]) {
  const receivable = new Set<string>();
  const payable = new Set<string>();
  for (const row of rows) {
    if (row.supersededByRequestId || row.economicEffect === 'DECREASE')
      continue;
    if (!row.currency || !row.direction) return false;
    const currencies =
      row.direction === OrderFeeDirection.ORDER_FEE_DIRECTION_RECEIVABLE
        ? receivable
        : payable;
    currencies.add(row.currency);
  }
  return (
    receivable.size > 0 &&
    receivable.size === payable.size &&
    [...receivable].every((currency) => payable.has(currency))
  );
}

const rateText = (row: API.OrderFee) => (
  <span>
    {trimDecimal(row.exchangeRate)}
    {row.exchangeRateSource === 'MANUAL'
      ? ' 手工'
      : row.exchangeRateSource === 'SYSTEM'
        ? ' 系统周汇率'
        : ''}
  </span>
);

function readOnly(value: React.ReactNode, reason?: string) {
  return reason ? (
    <Tooltip title={reason}>
      <span>{value}</span>
    </Tooltip>
  ) : (
    value
  );
}

export function FeeFinanceTermsEditor({
  orderId,
  organizationId,
  canAdjustExchangeRate,
  canEditTaxRate,
  onSaved,
}: Props) {
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<API.OrderFeeReviewData>();
  const [conflict, setConflict] = useState(false);
  const [form] = Form.useForm<Draft>();
  const mounted = useRef(true);
  const resumeRef = useRef(() => {});
  const foreground = usePageForeground(() => resumeRef.current());
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const review = useQuery({
    queryKey: ['finance', 'fee-terms', organizationId, orderId],
    enabled: open,
    refetchOnWindowFocus: false,
    refetchInterval: open && foreground ? 15_000 : false,
    meta: { silent: true },
    queryFn: async () => {
      const response = await orderFeeServiceGetOrderFeeReview(
        { orderId },
        { skipErrorHandler: true },
      );
      if (response?.success !== true || response.data?.orderId !== orderId)
        throw new Error('未能确认订单费用审核快照');
      return response.data;
    },
  });
  resumeRef.current = () => {
    if (open) void review.refetch({ cancelRefetch: false });
  };
  useEffect(() => {
    if (
      open &&
      !snapshot &&
      !review.isFetching &&
      !review.isError &&
      review.data
    )
      setSnapshot(review.data);
  }, [open, snapshot, review.data, review.isFetching, review.isError]);

  const rows = snapshot?.fees ?? [];
  const manualRateAllowed = canFillManualRate(rows);
  const baseReason = (row: API.OrderFee): string | undefined => {
    if (snapshot?.orderLocked === true || review.data?.orderLocked === true)
      return '订单已审核锁定';
    if (row.hasActiveBill === true) return '费用已入活动账单';
    if (!row.id || !row.version) return '费用版本缺失，请刷新后重试';
    if (row.supersededByRequestId || row.economicEffect === 'DECREASE')
      return '费用已失效';
    return undefined;
  };
  const rateReason = (row: API.OrderFee) =>
    baseReason(row) ||
    (row.currency && row.currency === row.baseCurrency
      ? '本位币汇率固定为 1'
      : !canAdjustExchangeRate
        ? '需要「调整单票订单费用汇率」权限'
        : !row.currency || !row.baseCurrency || !row.direction
          ? '费用币种或方向缺失'
          : !manualRateAllowed && row.exchangeRateSource !== 'MANUAL'
            ? currencyMismatchReason
            : undefined);
  const taxReason = (row: API.OrderFee) =>
    baseReason(row) ||
    (!canEditTaxRate ? '需要「调整单票订单费用税率」权限' : undefined);

  const firstByGroup = new Map<string, API.OrderFee>();
  const groupsWithManualRate = new Set<string>();
  for (const row of rows) {
    if (rateReason(row)) continue;
    const key = groupKey(row);
    if (!firstByGroup.has(key)) firstByGroup.set(key, row);
    if (row.exchangeRateSource === 'MANUAL') groupsWithManualRate.add(key);
  }

  const latestRows = review.data?.fees ?? [];
  const latestById = new Map(latestRows.map((row) => [row.id, row]));
  const changed =
    conflict ||
    Boolean(
      snapshot &&
        review.data &&
        (snapshot.contentVersion !== review.data.contentVersion ||
          Boolean(snapshot.orderLocked) !== Boolean(review.data.orderLocked) ||
          rows.length !== latestRows.length ||
          rows.some((row) => {
            const latest = latestById.get(row.id);
            return (
              !latest ||
              latest.version !== row.version ||
              Boolean(latest.hasActiveBill) !== Boolean(row.hasActiveBill)
            );
          })),
    );
  const canSave = Boolean(
    snapshot &&
      !review.isError &&
      !changed &&
      rows.some((row) => !rateReason(row) || !taxReason(row)),
  );

  const refreshInputs = () => {
    modal.confirm({
      title: '刷新将丢弃未保存的费用调整',
      okText: '确认刷新',
      cancelText: '继续查看',
      onOk: async () => {
        form.resetFields();
        setConflict(false);
        setSnapshot(undefined);
        await review.refetch();
      },
    });
  };

  const columns: TableColumnsType<API.OrderFee> = [
    { title: '费用名称', dataIndex: 'feeName', width: 150, ellipsis: true },
    {
      title: '方向',
      width: 62,
      render: (_, row) =>
        row.direction === OrderFeeDirection.ORDER_FEE_DIRECTION_RECEIVABLE
          ? '应收'
          : '应付',
    },
    {
      title: '结算单位',
      dataIndex: 'settlementPartyName',
      width: 155,
      ellipsis: true,
    },
    { title: '计费单位', dataIndex: 'billingUnit', width: 82 },
    {
      title: '单价',
      width: 80,
      align: 'right',
      render: (_, row) => trimDecimal(row.unitPrice),
    },
    {
      title: '数量',
      width: 65,
      align: 'right',
      render: (_, row) => trimDecimal(row.quantity),
    },
    { title: '币种', dataIndex: 'currency', width: 65 },
    {
      title: '原币金额',
      width: 100,
      align: 'right',
      render: (_, row) => formatAmount(row.totalAmount),
    },
    {
      title: '汇率（同向同币种）',
      width: 200,
      render: (_, row) => {
        const reason = rateReason(row);
        const key = groupKey(row);
        if (reason) return readOnly(rateText(row), reason);
        if (firstByGroup.get(key) !== row) {
          return (
            <Form.Item noStyle shouldUpdate>
              {({ getFieldValue }) => (
                <span>
                  {getFieldValue(['rates', key, 'useSystem'])
                    ? '恢复系统周汇率'
                    : getFieldValue(['rates', key, 'rate']) || rateText(row)}
                </span>
              )}
            </Form.Item>
          );
        }
        return (
          <Space orientation="vertical" size={2}>
            <Form.Item noStyle shouldUpdate>
              {({ getFieldValue }) => (
                <Form.Item
                  name={['rates', key, 'rate']}
                  style={{ marginBottom: 0 }}
                  rules={[
                    {
                      validator: async (_, value?: string) => {
                        const rate = normalizeDecimalInput(value ?? '');
                        if (
                          rate &&
                          !getFieldValue(['rates', key, 'useSystem']) &&
                          (!exchangeRatePattern.test(rate) || Number(rate) <= 0)
                        )
                          throw new Error('汇率须大于 0，最多四位小数');
                      },
                    },
                  ]}
                >
                  <Input
                    size="small"
                    inputMode="decimal"
                    aria-label={`${row.feeName}汇率`}
                    placeholder={trimDecimal(row.exchangeRate)}
                    disabled={
                      !manualRateAllowed ||
                      Boolean(getFieldValue(['rates', key, 'useSystem']))
                    }
                    title={
                      manualRateAllowed ? undefined : currencyMismatchReason
                    }
                  />
                </Form.Item>
              )}
            </Form.Item>
            {groupsWithManualRate.has(key) && (
              <Form.Item
                name={['rates', key, 'useSystem']}
                valuePropName="checked"
                noStyle
              >
                <Checkbox>恢复系统周汇率</Checkbox>
              </Form.Item>
            )}
          </Space>
        );
      },
    },
    {
      title: '税率(%)',
      width: 106,
      align: 'right',
      render: (_, row) => {
        const reason = taxReason(row);
        const taxRate = trimDecimal(row.taxRate);
        return reason ? (
          readOnly(taxRate, reason)
        ) : (
          <Form.Item
            name={['taxes', String(row.id)]}
            style={{ marginBottom: 0 }}
            rules={[
              {
                validator: async (_, value?: string) => {
                  const tax = normalizeDecimalInput(value ?? '');
                  if (
                    tax &&
                    (!/^(0|[1-9]\d{0,2})(\.\d{1,2})?$/.test(tax) ||
                      Number(tax) > 100)
                  )
                    throw new Error('税率必须为 0-100 且最多两位小数');
                },
              },
            ]}
          >
            <Input
              size="small"
              inputMode="decimal"
              aria-label={`${row.feeName}税率`}
              placeholder={taxRate}
            />
          </Form.Item>
        );
      },
    },
  ];

  const finish = async (values: Draft) => {
    if (!canSave) return false;
    const adjustments = rows.flatMap(
      (row): API.OrderFeeFinanceTermsAdjustment[] => {
        const rowId = row.id;
        if (!rowId || !row.version) return [];
        const rateDraft = !rateReason(row)
          ? values.rates?.[groupKey(row)]
          : undefined;
        const rate = normalizeDecimalInput(rateDraft?.rate ?? '');
        const useSystemExchangeRate =
          rateDraft?.useSystem && row.exchangeRateSource === 'MANUAL';
        const exchangeRateOverride =
          manualRateAllowed &&
          !rateDraft?.useSystem &&
          rate &&
          (row.exchangeRateSource !== 'MANUAL' ||
            trimDecimal(row.exchangeRate) !== rate)
            ? rate
            : undefined;
        const tax = !taxReason(row)
          ? normalizeDecimalInput(values.taxes?.[rowId] ?? '')
          : '';
        const taxRate =
          tax && trimDecimal(row.taxRate) !== tax ? tax : undefined;
        if (
          !useSystemExchangeRate &&
          !exchangeRateOverride &&
          taxRate === undefined
        )
          return [];
        return [
          {
            feeId: rowId,
            expectedVersion: row.version,
            ...(useSystemExchangeRate ? { useSystemExchangeRate: true } : {}),
            ...(exchangeRateOverride ? { exchangeRateOverride } : {}),
            ...(taxRate !== undefined ? { taxRate } : {}),
          },
        ];
      },
    );
    if (adjustments.length === 0) {
      message.info('没有需要保存的汇率或税率调整');
      return false;
    }
    if (adjustments.length > 200) {
      message.warning('一次最多调整 200 笔费用，请减少本次调整范围');
      return false;
    }
    try {
      const response = await orderFeeServiceAdjustOrderFeeFinanceTerms(
        { orderId },
        { orderId, rows: adjustments },
        { skipErrorHandler: true },
      );
      if (!mounted.current) return true;
      if (response?.success !== true) {
        message.error('未能确认保存结果，请刷新后核对');
        return false;
      }
    } catch (error) {
      if (!mounted.current) return false;
      const requestError = (error ?? {}) as RequestError;
      const reason =
        requestError.data?.reason ?? requestError.response?.data?.reason;
      if (
        getRequestErrorStatus(requestError) === 409 &&
        reason !== 'ORDER_FEE_FINANCE_RATE_INCONSISTENT'
      ) {
        message.warning('这个订单已经发生变动，请重新刷新。');
        setConflict(true);
      } else {
        message.error(
          getRequestErrorMessage(requestError, '费用调整失败，输入已保留'),
        );
      }
      return false;
    }
    message.success(`已调整 ${adjustments.length} 笔费用`);
    void queryClient.invalidateQueries({
      queryKey: ['order-fee-review', organizationId, orderId],
    });
    void queryClient.invalidateQueries({
      queryKey: ['finance', 'fee-terms', organizationId, orderId],
      refetchType: 'none',
    });
    await onSaved();
    return true;
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>调整汇率 / 税率</Button>
      <GuardedModalForm<Draft>
        form={form}
        guardIdentity={orderId}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setSnapshot(undefined);
            setConflict(false);
            form.resetFields();
          }
        }}
        title="调整汇率 / 税率"
        width={1140}
        onFinish={finish}
        modalProps={{ destroyOnHidden: true }}
        submitter={{
          searchConfig: { submitText: '保存调整' },
          submitButtonProps: { disabled: !canSave },
        }}
      >
        {changed && (
          <Alert
            type="warning"
            showIcon
            title="这个订单已经发生变动，请重新刷新。"
            description="未保存的调整已保留。"
            action={
              <Button size="small" onClick={refreshInputs}>
                刷新
              </Button>
            }
          />
        )}
        {review.isError && (
          <Alert
            type="error"
            title="费用状态加载失败"
            action={
              <Button size="small" onClick={() => void review.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<API.OrderFee>
          size="small"
          rowKey="id"
          scroll={{ x: 1065 }}
          columns={columns}
          dataSource={rows}
          loading={!snapshot && review.isFetching}
          pagination={false}
        />
      </GuardedModalForm>
    </>
  );
}
