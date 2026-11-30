import type { ProColumns, ProFormInstance } from '@ant-design/pro-components';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { useInitialState } from '@/app/AppProvider';
import { useAccess } from '@/app/access';
import { GuardedModalForm, HintTip, ResponsiveProTable } from '@/components/ui';
import { useAsyncGuard } from '@/hooks/useAsyncGuard';
import { usePageForeground } from '@/hooks/usePageForeground';
import {
  settlementServiceGetInvoiceRevisionImpact,
  settlementServiceListInvoiceCreationBills,
  settlementServiceRegisterInvoices,
  settlementServiceReviseInvoiceRegistrations,
} from '@/services/roncin/settlementService';
import { toTableRequest } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { formatAmount, trimDecimal } from '@/utils/format';
import { generateUUID } from '@/utils/uuid';
import { newInvoiceRecord, rebuildUntouchedRecords } from './autofill';
import InvoiceRegistrationEditor from './InvoiceRegistrationEditor';
import InvoiceRevisionDiff from './InvoiceRevisionDiff';
import {
  type InvoiceRegistrationDraft,
  invoiceBillSource,
  invoiceRegistrationPayload,
} from './types';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  bills?: API.FinanceBill[];
  reviseInvoice?: API.FinanceInvoice;
};
type Values = {
  records: (InvoiceRegistrationDraft & { sourceInvoiceId?: string })[];
  reason?: string;
};

/** 每次打开重建会话；关闭和切公司后旧写响应不能影响新表单。 */
/** 回填金额去掉后端 8 位小数的尾零，提交仍为原始十进制字符串。 */
function amountInput(value?: string): string {
  return value ? trimDecimal(value) : '';
}

function settlementDependencyKey(impact: API.FinanceInvoiceRevisionImpact) {
  return JSON.stringify(
    (impact.dependencies ?? [])
      .map(({ kind, id, billId, currency, amount }) =>
        JSON.stringify([kind, id, billId, currency, amount]),
      )
      .sort(),
  );
}

function hasRevisionImpactChanged(
  baseline: API.FinanceInvoiceRevisionImpact,
  latest: API.FinanceInvoiceRevisionImpact,
) {
  return (
    latest.invoice?.version !== baseline.invoice?.version ||
    latest.invoice?.status !== baseline.invoice?.status ||
    Boolean(latest.canRevise) !== Boolean(baseline.canRevise) ||
    settlementDependencyKey(latest) !== settlementDependencyKey(baseline) ||
    (latest.bills?.length ?? 0) !== (baseline.bills?.length ?? 0) ||
    (baseline.bills ?? []).some((bill) => {
      const current = latest.bills?.find((item) => item.id === bill.id);
      return !current || current.version !== bill.version;
    })
  );
}

export default function InvoiceRegistrationModal(props: Props) {
  const { initialState } = useInitialState();
  const org = initialState?.currentUser?.currentOrganization?.id;
  const intentKeys = useRef(new Map<string, string>());
  if (!props.open) return null;
  return (
    <RegistrationSession
      key={`${initialState?.currentUser?.id}:${org}:${props.reviseInvoice?.id ?? ''}:${props.bills?.map((bill) => bill.id).join(',') ?? ''}`}
      {...props}
      organizationId={org ?? ''}
      intentKeys={intentKeys.current}
    />
  );
}
function RegistrationSession({
  onOpenChange,
  onSuccess,
  bills: initialBills,
  reviseInvoice,
  organizationId,
  intentKeys,
}: Props & { organizationId: string; intentKeys: Map<string, string> }) {
  const access = useAccess();
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const guard = useAsyncGuard();
  const [form] = Form.useForm<Values>();
  const watchedRecords = Form.useWatch('records', { form, preserve: true }) as
    | Values['records']
    | undefined;
  const [bills, setBills] = useState(initialBills ?? []);
  const [baseline, setBaseline] = useState<API.FinanceInvoiceRevisionImpact>();
  const [failure, setFailure] = useState<string>();
  const [changed, setChanged] = useState(false);
  const inputRevision = useRef(0);
  const searchForm = useRef<ProFormInstance>(undefined);
  const resume = useRef<() => void>(() => undefined);
  const foreground = usePageForeground(() => resume.current());
  const authorized =
    access.canOperateOrganization(organizationId) &&
    (reviseInvoice
      ? access.canUpdateFinanceInvoices
      : access.canCreateFinanceInvoices);
  const validBills = bills.every(
    (bill) => bill.organizationId === organizationId,
  );
  const loadRevisionImpact = async ({ signal }: { signal: AbortSignal }) => {
    const response = await settlementServiceGetInvoiceRevisionImpact(
      { id: reviseInvoice?.id ?? '' },
      { signal, skipErrorHandler: true },
    );
    const invoice = response?.data?.invoice;
    if (
      !response?.data ||
      !invoice?.id ||
      !invoice.version ||
      invoice.id !== reviseInvoice?.id ||
      invoice.organizationId !== organizationId ||
      response.success === false ||
      response.data.bills?.some(
        (bill) => bill.organizationId !== organizationId,
      )
    )
      throw new Error('发票影响范围不正确');
    return response.data;
  };
  const impact = useQuery({
    queryKey: [
      'finance',
      'invoice-revision-initial',
      organizationId,
      reviseInvoice?.id,
    ],
    enabled: authorized && Boolean(reviseInvoice?.id),
    staleTime: 0,
    gcTime: 0,
    meta: { errorMessage: '加载全部发票分配与结算影响失败' },
    queryFn: loadRevisionImpact,
  });
  useEffect(() => {
    if (!impact.data || baseline) return;
    const invoice = impact.data.invoice;
    if (!invoice) return;
    setBaseline(impact.data);
    setBills(impact.data.bills ?? []);
    form.setFieldsValue({
      records: [
        {
          sourceInvoiceId: invoice.id,
          invoiceProfileId: invoice.invoiceProfileId ?? '',
          invoiceType: invoice.invoiceType ?? '',
          taxInvoiceNo: invoice.taxInvoiceNo ?? '',
          invoiceDate: dayjs(invoice.invoiceDate),
          totalAmount: amountInput(invoice.totalAmount),
          totalSource: 'manual',
          note: invoice.note,
          allocations: (invoice.billLinks ?? [])
            .filter((link) => link.active === true)
            .map((link) => ({
              billId: link.billId ?? '',
              amount: amountInput(link.amount),
              amountSource: 'manual',
              fees: (link.fees ?? []).map((fee) => ({
                orderFeeId: fee.orderFeeId ?? '',
                amount: amountInput(fee.amount),
                taxAmount: amountInput(fee.taxAmount) || '0',
                amountSource: 'manual',
                taxSource: 'manual',
              })),
            })),
        },
      ],
    });
  }, [impact.data, baseline, form]);
  const probes = useQueries({
    queries: bills.map((bill) => ({
      queryKey: [
        'finance',
        'invoice-registration-bill-probe',
        organizationId,
        bill.id,
      ],
      enabled:
        authorized &&
        validBills &&
        foreground &&
        !reviseInvoice &&
        Boolean(bill.id),
      refetchInterval: foreground ? 15_000 : false,
      refetchIntervalInBackground: false,
      meta: { silent: true },
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const response = await settlementServiceListInvoiceCreationBills(
          { organizationId, billId: bill.id, page: 1, pageSize: 1 },
          { signal, skipErrorHandler: true },
        );
        if (
          !response ||
          response.success === false ||
          (response.data === undefined && response.success !== true)
        )
          throw new Error('账单变动检查失败');
        return response.data?.[0]?.version ?? 'unavailable';
      },
    })),
  });
  const revisionProbe = useQuery({
    queryKey: [
      'finance',
      'invoice-revision-probe',
      organizationId,
      reviseInvoice?.id,
    ],
    enabled: authorized && foreground && Boolean(baseline?.invoice?.id),
    refetchInterval: foreground ? 15_000 : false,
    refetchIntervalInBackground: false,
    gcTime: 0,
    meta: { silent: true },
    queryFn: loadRevisionImpact,
  });
  resume.current = () => {
    if (!authorized || !validBills) return;
    if (!reviseInvoice) for (const probe of probes) void probe.refetch();
    if (baseline) void revisionProbe.refetch({ cancelRefetch: false });
  };
  const detected =
    probes.some(
      (probe, index) =>
        probe.data !== undefined &&
        bills[index].version !== undefined &&
        (probe.data === 'unavailable' ||
          BigInt(probe.data) > BigInt(bills[index].version ?? '0')),
    ) ||
    (baseline !== undefined &&
      revisionProbe.data !== undefined &&
      hasRevisionImpactChanged(baseline, revisionProbe.data));
  useEffect(() => {
    if (detected) setChanged(true);
  }, [detected]);
  const sources = bills.map(invoiceBillSource);
  const columns: ProColumns<API.FinanceBill>[] = [
    {
      title: '关键字',
      dataIndex: 'keyword',
      hideInTable: true,
      fieldProps: {
        placeholder: '账单号、结算单位、拼音',
        // 查询栏不再是独立 <form>：回车只触发候选查询，不提交外层登记。
        onPressEnter: (event: KeyboardEvent) => {
          event.preventDefault();
          searchForm.current?.submit();
        },
      },
    },
    { title: '账单编号', dataIndex: 'billNo', search: false },
    { title: '结算单位', dataIndex: 'settlementPartyName', search: false },
    {
      title: '可登记余额',
      dataIndex: 'invoiceableAmount',
      search: false,
      render: (_, bill) =>
        `${formatAmount(bill.invoiceableAmount)} ${bill.currency ?? ''}`,
    },
  ];
  const canSubmit =
    authorized &&
    validBills &&
    bills.length > 0 &&
    !changed &&
    !detected &&
    (!reviseInvoice || baseline?.canRevise === true);
  // 不能保存的原因收在标题 ⓘ 里，不在表单上铺提示条。
  const submitBlockedReason = !authorized ? (
    '当前公司或权限不允许登记'
  ) : reviseInvoice && baseline && baseline.canRevise !== true ? (
    <Space orientation="vertical" size={2}>
      <span>
        已有有效核销或已确认对冲，须先核对并按原权限完成必要反向处理，再重新打开修订：
      </span>
      {(baseline.dependencies ?? []).map((item) => (
        <span key={`${item.kind}:${item.id}:${item.billId}`}>
          {item.kind === 'VERIFICATION' ? '核销' : '对冲'} {item.documentNo} ·
          账单 {item.billNo} · {formatAmount(item.amount)} {item.currency}
        </span>
      ))}
    </Space>
  ) : undefined;
  return (
    <GuardedModalForm<Values>
      title={
        <>
          {reviseInvoice ? '修订已有发票登记' : '登记已有发票'}
          {submitBlockedReason ? (
            <HintTip
              tone="warning"
              label="暂不能保存"
              content={submitBlockedReason}
            />
          ) : null}
        </>
      }
      open
      onOpenChange={onOpenChange}
      onValuesChange={() => {
        inputRevision.current += 1;
      }}
      form={form}
      width={1100}
      dateFormatter={false}
      initialValues={{
        records:
          !reviseInvoice && authorized && validBills && sources.length
            ? [newInvoiceRecord(sources)]
            : [],
      }}
      modalProps={{ destroyOnHidden: true }}
      submitter={{
        searchConfig: { submitText: '保存登记' },
        submitButtonProps: { disabled: !canSubmit },
      }}
      onFinish={async (values) => {
        if (!canSubmit) return false;
        if (!reviseInvoice && !values.records?.length) {
          setFailure('请至少添加一张发票');
          return false;
        }
        let records: API.InvoiceRegistrationInput[];
        try {
          records = invoiceRegistrationPayload(values.records ?? [], sources);
        } catch (error) {
          setFailure(getErrorMessage(error, '请核对明确填写的分配金额'));
          return false;
        }
        const previous = baseline?.invoice;
        const body = previous
          ? {
              reason: values.reason?.trim() ?? '',
              billVersions: sources.map((bill) => ({
                billId: bill.id,
                expectedVersion: bill.version,
              })),
              entries: [
                ...(values.records ?? []).map((record, index) => ({
                  id: record.sourceInvoiceId,
                  expectedVersion: record.sourceInvoiceId
                    ? previous.version
                    : undefined,
                  registration: records[index],
                })),
                ...(!(values.records ?? []).some(
                  (record) => record.sourceInvoiceId === previous.id,
                )
                  ? [
                      {
                        id: previous.id,
                        expectedVersion: previous.version,
                        remove: true,
                      },
                    ]
                  : []),
              ],
            }
          : { records };
        const fingerprint = JSON.stringify({ organizationId, body });
        let key = intentKeys.get(fingerprint);
        if (!key) {
          key = generateUUID();
          intentKeys.set(fingerprint, key);
        }
        const submittingRevision = inputRevision.current;
        let saved = false;
        try {
          await guard.run(
            () =>
              previous
                ? settlementServiceReviseInvoiceRegistrations({
                    ...body,
                    idempotencyKey: key,
                  } as API.ReviseInvoiceRegistrationsRequest)
                : settlementServiceRegisterInvoices({
                    records,
                    idempotencyKey: key,
                  }),
            (response) => {
              if (
                !response ||
                response.success === false ||
                !response.data?.length ||
                response.data.some(
                  (item) => !item.id || item.organizationId !== organizationId,
                )
              ) {
                setFailure('登记结果未确认，请保留输入并重试');
                return;
              }
              if (inputRevision.current !== submittingRevision) {
                setFailure(
                  '原提交已保存，当前新增输入已保留。请核对登记结果后重新打开。',
                );
                setChanged(true);
                onSuccess();
                return;
              }
              intentKeys.delete(fingerprint);
              saved = true;
              message.success('发票登记已保存');
              void queryClient.invalidateQueries({ queryKey: ['finance'] });
              onSuccess();
              onOpenChange(false);
            },
          );
        } catch (error) {
          setFailure(getErrorMessage(error, '登记失败，输入已保留'));
        }
        return saved;
      }}
    >
      {failure && (
        <Alert
          type="error"
          showIcon
          title={failure}
          style={{ marginBottom: 12 }}
        />
      )}
      {(changed || detected) && (
        <Alert
          type="warning"
          showIcon
          title="这个账单或发票已经发生变动，请重新刷新。"
          action={
            <Button
              onClick={() =>
                modal.confirm({
                  title: '重新载入会覆盖未保存内容，是否继续？',
                  onOk: () => {
                    onOpenChange(false);
                  },
                })
              }
            >
              关闭后重新打开
            </Button>
          }
          style={{ marginBottom: 12 }}
        />
      )}
      {reviseInvoice && !baseline && (
        <Typography.Paragraph>正在加载完整分配与结算影响…</Typography.Paragraph>
      )}
      {baseline && (
        <>
          <Typography.Paragraph>
            本次修订影响全部 {bills.length} 张账单：
            {bills.map((bill) => bill.billNo).join('、')}
          </Typography.Paragraph>
          {baseline.invoice && (
            <InvoiceRevisionDiff
              original={baseline.invoice}
              draft={watchedRecords?.find(
                (record) => record?.sourceInvoiceId === baseline.invoice?.id,
              )}
              bills={sources}
            />
          )}
        </>
      )}
      {!reviseInvoice && !initialBills && (
        <ResponsiveProTable<API.FinanceBill>
          rowKey="id"
          columns={columns}
          // 候选查询位于登记表单内：不渲染独立 <form>，避免表单嵌套。
          form={{ component: false }}
          formRef={searchForm}
          options={false}
          size="small"
          pagination={{ defaultPageSize: 20 }}
          tableAlertRender={false}
          rowSelection={{
            selectedRowKeys: bills.map((bill) => bill.id ?? ''),
            preserveSelectedRowKeys: true,
            onChange: (keys, rows) => {
              inputRevision.current += 1;
              const all = new Map(
                [...bills, ...rows].map((bill) => [bill.id, bill]),
              );
              const next = keys
                .map((key) => all.get(String(key)))
                .filter((bill): bill is API.FinanceBill => Boolean(bill));
              setBills(next);
              const nextSources = next.map(invoiceBillSource);
              const current = form.getFieldValue('records') ?? [];
              if (!next.length) return;
              form.setFieldValue(
                'records',
                current.length
                  ? rebuildUntouchedRecords(current, nextSources)
                  : [newInvoiceRecord(nextSources)],
              );
            },
            getCheckboxProps: (bill) => ({
              disabled:
                !authorized ||
                bill.organizationId !== organizationId ||
                Boolean(
                  bills[0] &&
                    (bill.direction !== bills[0].direction ||
                      bill.settlementPartyId !== bills[0].settlementPartyId ||
                      bill.currency !== bills[0].currency ||
                      bill.baseCurrency !== bills[0].baseCurrency),
                ),
            }),
          }}
          request={async (params) => {
            if (!authorized) return { data: [], total: 0, success: false };
            return toTableRequest(
              await settlementServiceListInvoiceCreationBills({
                organizationId,
                page: params.current,
                pageSize: params.pageSize,
                keyword: params.keyword,
              }),
            );
          }}
        />
      )}
      {bills.length > 0 && authorized && validBills && (
        <InvoiceRegistrationEditor
          name={['records']}
          bills={sources}
          organizationId={organizationId}
          settlementPartyId={bills[0]?.settlementPartyId ?? ''}
          allowAdd={!reviseInvoice || access.canCreateFinanceInvoices}
          profiles={
            baseline?.invoice
              ? [
                  {
                    id: baseline.invoice.invoiceProfileId,
                    invoiceTitle: baseline.invoice.invoiceTitle,
                    taxpayerIdentificationNo:
                      baseline.invoice.taxpayerIdentificationNo,
                  },
                ]
              : undefined
          }
        />
      )}
      {baseline && (
        // 修订原因放在发票内容之后、提交按钮之前，先改内容再说明原因。
        <Form.Item
          name="reason"
          label="修订原因"
          rules={[
            { required: true, whitespace: true, message: '请填写修订原因' },
            { max: 500 },
          ]}
          style={{ marginTop: 12 }}
        >
          <Input.TextArea
            autoSize={{ minRows: 2, maxRows: 4 }}
            maxLength={500}
            showCount
            placeholder="说明本次修订的原因"
          />
        </Form.Item>
      )}
    </GuardedModalForm>
  );
}
