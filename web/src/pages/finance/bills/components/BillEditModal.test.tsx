import { createTestQueryClient } from '@root/tests/queryClientTestUtils';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render as renderUI,
  screen,
  waitFor,
} from '@testing-library/react';
import { ConfigProvider, Form } from 'antd';
import React, { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  confirmIfAnyTabDirty,
  getAnyDirtyTabKey,
} from '@/components/layout/tabCloseGuard';
import { FinanceBillFeeLockFact } from '@/enums.generated';
import { initialBillDueSettings } from '@/features/finance/bill-creation';
import type { BillFormValues } from './billConstants';

const mocks = vi.hoisted(() => ({
  accounts: vi.fn(),
  counterpartyCredit: vi.fn(),
  getPartner: vi.fn(),
}));

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canCreatePartnerAccounts: false,
    canOperateOrganization: () => false,
  }),
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceGetBillCounterpartyCredit: mocks.counterpartyCredit,
  settlementServiceListBillSettlementAccountUpdateCandidates: mocks.accounts,
}));
vi.mock('@/services/roncin/partnerService', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/services/roncin/partnerService')
  >()),
  partnerServiceGetPartner: mocks.getPartner,
}));
vi.mock('@/features/master-data/currencies', () => ({
  currencyOptionsQueryOptions: () => ({
    queryKey: ['master-data', 'currency-options'],
    queryFn: async () => [
      { label: 'CNY - 人民币', value: 'CNY' },
      { label: 'USD - 美元', value: 'USD' },
    ],
  }),
  getCurrencyOptions: vi.fn().mockResolvedValue([
    { label: 'CNY - 人民币', value: 'CNY' },
    { label: 'USD - 美元', value: 'USD' },
  ]),
}));

import BillEditModal from './BillEditModal';

beforeEach(() => {
  window.history.replaceState({}, '', '/finance/bills');
  mocks.accounts.mockReset();
  mocks.counterpartyCredit.mockReset().mockResolvedValue({
    success: true,
    data: {
      isCasual: false,
      currentUnsettledAmount: '0.00',
      isCreditExceeded: false,
    },
  });
  mocks.getPartner.mockReset().mockResolvedValue({ success: false, code: 403 });
});

function render(ui: React.ReactElement) {
  const client = createTestQueryClient();
  return renderUI(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ConfigProvider theme={{ token: { motion: false } }}>
          {children}
        </ConfigProvider>
      </QueryClientProvider>
    ),
  });
}

function EditHarness({ editing }: { editing?: API.FinanceBill }) {
  const [form] = Form.useForm<BillFormValues>();
  const settlementAccountId = Form.useWatch('settlementAccountId', form);
  const estimatedInvoiceCurrency = Form.useWatch(
    'estimatedInvoiceCurrency',
    form,
  );
  const estimatedInvoiceRate = Form.useWatch('estimatedInvoiceRate', form);
  useEffect(() => {
    form.setFieldsValue({
      statementTitle: editing?.statementTitle || '',
      ...initialBillDueSettings(editing ?? {}),
      settlementAccountId: editing?.settlementAccountId || '',
      estimatedInvoiceCurrency:
        editing?.estimatedInvoiceCurrency || editing?.currency || '',
      estimatedInvoiceRate: editing?.estimatedInvoiceRate || '',
    });
  }, [editing, form]);
  return (
    <>
      <BillEditModal
        open
        editing={editing}
        form={form}
        submitting={false}
        onCancel={vi.fn()}
        onOk={async () => {}}
        onRefresh={async () => false}
      />
      <output data-testid="settlement-account-id">{settlementAccountId}</output>
      <output data-testid="estimated-invoice-currency">
        {estimatedInvoiceCurrency}
      </output>
      <output data-testid="estimated-invoice-rate">
        {estimatedInvoiceRate}
      </output>
    </>
  );
}

describe('BillEditModal 结算账户候选', () => {
  it('创建日期只读展示服务端日期，不成为编辑表单项', async () => {
    mocks.accounts.mockResolvedValue({ data: [] });
    render(
      <EditHarness
        editing={{
          id: 'bill-date',
          billNo: 'BILL-DATE',
          billDate: '2026-11-17',
          createdAt: '2026-11-01T08:00:00Z',
        }}
      />,
    );
    expect(screen.getByText('创建日期')).toBeInTheDocument();
    expect(screen.getByText('2026-11-17')).toBeInTheDocument();
    expect(screen.queryByLabelText('创建日期')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('账单日期')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.accounts).toHaveBeenCalled());
  });

  it('按账单 ID 加载 update 候选，切换账单后不消费旧响应', async () => {
    let resolveA: ((value: unknown) => void) | undefined;
    mocks.accounts.mockImplementation(({ billId }) =>
      billId === 'bill-a'
        ? new Promise((resolve) => {
            resolveA = resolve;
          })
        : Promise.resolve({
            data: [
              {
                id: 'account-b',
                name: '账户 B',
                bankName: '银行 B',
                currency: 'CNY',
              },
            ],
          }),
    );
    const view = render(
      <EditHarness
        editing={{
          id: 'bill-a',
          billNo: 'BILL-A',
          currency: 'CNY',
          settlementAccountId: 'account-a',
        }}
      />,
    );
    await waitFor(() =>
      expect(mocks.accounts).toHaveBeenCalledWith(
        {
          billId: 'bill-a',
        },
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          skipErrorHandler: true,
        }),
      ),
    );
    view.rerender(
      <EditHarness
        editing={{
          id: 'bill-b',
          billNo: 'BILL-B',
          currency: 'CNY',
          settlementAccountId: 'account-b',
        }}
      />,
    );
    await waitFor(() =>
      expect(mocks.accounts).toHaveBeenCalledWith(
        {
          billId: 'bill-b',
        },
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          skipErrorHandler: true,
        }),
      ),
    );
    resolveA?.({
      data: [
        {
          id: 'account-a',
          name: '账户 A',
          bankName: '银行 A',
          currency: 'CNY',
        },
      ],
    });
    await waitFor(() =>
      expect(screen.getByText('编辑账单 BILL-B')).toBeInTheDocument(),
    );
    fireEvent.mouseDown(screen.getByLabelText('结算账户'));
    expect(
      (await screen.findAllByText('账户 B｜银行 B｜CNY')).length,
    ).toBeGreaterThan(1);
    expect(screen.queryByText('账户 A｜银行 A｜CNY')).not.toBeInTheDocument();
  });

  it('当前账户不再属于最新候选时，清空并选用最新默认账户', async () => {
    mocks.accounts.mockResolvedValue({
      data: [
        {
          id: 'replacement-account',
          name: '替代账户',
          bankName: '替代银行',
          currency: 'CNY',
          isDefault: true,
        },
      ],
    });
    render(
      <EditHarness
        editing={{
          id: 'bill-a',
          billNo: 'BILL-A',
          currency: 'CNY',
          settlementAccountId: 'removed-account',
        }}
      />,
    );
    await waitFor(() =>
      expect(mocks.accounts).toHaveBeenCalledWith(
        {
          billId: 'bill-a',
        },
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          skipErrorHandler: true,
        }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('settlement-account-id')).toHaveTextContent(
        'replacement-account',
      ),
    );
  });

  it('展示固定账单币种及独立的预计开票字段', async () => {
    mocks.accounts.mockResolvedValue({ data: [] });
    render(
      <EditHarness
        editing={{
          id: 'bill-a',
          billNo: 'BILL-A',
          currency: 'USD',
          estimatedInvoiceCurrency: 'CNY',
          estimatedInvoiceRate: '7.2',
        }}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText(/账单币种 USD/)).toBeInTheDocument(),
    );
    expect(screen.getByTestId('estimated-invoice-currency')).toHaveTextContent(
      'CNY',
    );
    expect(screen.getByTestId('estimated-invoice-rate')).toHaveTextContent(
      '7.2',
    );
  });
  it('自动默认账户不标脏，实际修改备注后保护；换账单重新初始化', async () => {
    mocks.accounts.mockResolvedValue({
      data: [{ id: 'default', isDefault: true }],
    });
    const view = render(
      <EditHarness editing={{ id: 'bill-guard', currency: 'CNY' }} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId('settlement-account-id')).toHaveTextContent(
        'default',
      ),
    );
    expect(getAnyDirtyTabKey()).toBeUndefined();
    fireEvent.change(screen.getByLabelText('备注'), {
      target: { value: '北京账单待保存说明' },
    });
    expect(getAnyDirtyTabKey()).toBe('/finance/bills');
    let confirmation:
      | Parameters<NonNullable<Parameters<typeof confirmIfAnyTabDirty>[1]>>[0]
      | undefined;
    const switchOrganization = vi.fn(async () => {
      throw new Error('组织切换失败');
    });
    confirmIfAnyTabDirty(switchOrganization, (options) => {
      confirmation = options;
    });
    confirmation?.onCancel?.();
    expect(switchOrganization).not.toHaveBeenCalled();
    expect(screen.getByLabelText('备注')).toHaveValue('北京账单待保存说明');
    confirmIfAnyTabDirty(switchOrganization, (options) => {
      confirmation = options;
    });
    await expect(confirmation?.onOk?.()).rejects.toThrow('组织切换失败');
    expect(getAnyDirtyTabKey()).toBe('/finance/bills');
    view.rerender(
      <EditHarness editing={{ id: 'bill-next', currency: 'CNY' }} />,
    );
    await waitFor(() => expect(getAnyDirtyTabKey()).toBeUndefined());
  });
});

describe('BillEditModal 受保护字段', () => {
  it('已有核销时置灰账期、账户与预计开票，且不改写原账户', async () => {
    mocks.accounts.mockResolvedValue({
      data: [
        {
          id: 'account-default',
          name: '默认账户',
          isDefault: true,
          currency: 'CNY',
        },
      ],
    });
    render(
      <EditHarness
        editing={{
          id: 'bill-protected',
          paymentTermsDays: 30,
          billNo: 'BILL-P',
          currency: 'CNY',
          settlementAccountId: 'account-old',
          feeLockFacts: [
            FinanceBillFeeLockFact.FINANCE_BILL_FEE_LOCK_FACT_VERIFICATION,
          ],
        }}
      />,
    );
    // 受保护原因收在标题旁的 ⓘ 悬停说明里，不在表单上铺提示条。
    expect(
      screen.queryByText(/只能修改对账抬头和备注/),
    ).not.toBeInTheDocument();
    fireEvent.mouseEnter(
      await screen.findByRole('img', { name: '部分字段不可修改' }),
    );
    expect(
      await screen.findByText(/账单已有核销，只能修改对账抬头和备注/),
    ).toBeInTheDocument();
    await waitFor(() => expect(mocks.accounts).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByTestId('settlement-account-id')).toHaveTextContent(
        'account-old',
      ),
    );
    expect(screen.getByRole('button', { name: '调整到期日' })).toBeDisabled();
    expect(screen.getByLabelText('预计开票汇率')).toBeDisabled();
    expect(screen.getByLabelText('对账抬头')).not.toBeDisabled();
    expect(screen.getByLabelText('备注')).not.toBeDisabled();
  });

  it('省略锁定事实时字段保持可编辑', async () => {
    mocks.accounts.mockResolvedValue({ data: [] });
    render(
      <EditHarness
        editing={{
          id: 'bill-no-refs',
          billNo: 'BILL-D',
          currency: 'CNY',
          settlementAccountId: 'account-old',
        }}
      />,
    );
    await waitFor(() => expect(mocks.accounts).toHaveBeenCalled());
    expect(
      screen.queryByRole('img', { name: '部分字段不可修改' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '调整到期日' }));
    expect(screen.getByLabelText('账期（天）')).not.toBeDisabled();
    expect(screen.getByLabelText('预计开票汇率')).not.toBeDisabled();
  });

  it('多汇率合单编辑弹窗展示加权汇率说明', async () => {
    mocks.accounts.mockResolvedValue({ data: [] });
    render(
      <EditHarness
        editing={{
          id: 'bill-derived-edit',
          billNo: 'BILL-DERIVED',
          currency: 'USD',
          baseCurrency: 'CNY',
          exchangeRate: '7.15000000',
          exchangeRateSource: 'DERIVED',
          settlementAccountId: 'account-old',
        }}
      />,
    );
    await waitFor(() => expect(mocks.accounts).toHaveBeenCalled());
    expect(screen.getByText(/加权汇率 7.15（按明细汇总）/)).toBeInTheDocument();
  });
});

describe('BillEditModal 往来信用预警', () => {
  it('无往来单位档案读取权限时仍展示应收超额和散客现结预警', async () => {
    mocks.accounts.mockResolvedValue({ data: [] });
    mocks.counterpartyCredit.mockResolvedValue({
      success: true,
      data: {
        isCasual: true,
        creditLimitAmount: '100.00',
        creditCurrency: 'CNY',
        currentUnsettledAmount: '125.00',
        isCreditExceeded: true,
      },
    });
    render(
      <EditHarness
        editing={{
          id: 'bill-receivable',
          direction: 'RECEIVABLE',
          settlementPartyId: 'partner-1',
          baseCurrency: 'CNY',
          billDate: '2026-11-18',
          paymentTermsDays: 10,
        }}
      />,
    );

    expect(
      await screen.findByText(/该客户为单次合作散客，建议现结/),
    ).toHaveTextContent('当前到期日为 2026-11-28（账单日后 10 天）');
    const creditWarning = screen.getByText(
      /125\.00 已超出约定信用额度 100\.00 CNY/,
    );
    await waitFor(() => expect(creditWarning).toBeVisible());
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect(
      screen.getAllByRole('img', { name: 'exclamation-circle' }),
    ).toHaveLength(2);
    expect(mocks.counterpartyCredit).toHaveBeenCalledWith(
      { id: 'bill-receivable' },
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        skipErrorHandler: true,
      }),
    );
    expect(mocks.getPartner).not.toHaveBeenCalled();
  });

  it('应付账单跳过往来信用查询且不展示超额预警', async () => {
    mocks.accounts.mockResolvedValue({ data: [] });
    render(
      <EditHarness
        editing={{
          id: 'bill-payable',
          direction: 'PAYABLE',
          settlementPartyId: 'partner-1',
          baseCurrency: 'CNY',
        }}
      />,
    );

    await waitFor(() => expect(mocks.accounts).toHaveBeenCalled());
    expect(mocks.counterpartyCredit).not.toHaveBeenCalled();
    expect(screen.queryByText(/已超出约定信用额度/)).not.toBeInTheDocument();
  });
});
