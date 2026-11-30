import { renderWithApp } from '@root/tests/renderWithApp';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinanceInvoiceStatus } from '@/enums.generated';
import InvoiceRegistrationModal from './InvoiceRegistrationModal';
import {
  invoiceBill,
  invoiceUser,
  NoMotion,
  submitRegistration,
} from './InvoiceRegistrationModal.fixtures';

const mocks = vi.hoisted(() => ({
  profiles: vi.fn(),
  candidates: vi.fn(),
  register: vi.fn(),
  impact: vi.fn(),
  revise: vi.fn(),
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListInvoiceProfilesForParty: mocks.profiles,
  settlementServiceListInvoiceCreationBills: mocks.candidates,
  settlementServiceRegisterInvoices: mocks.register,
  settlementServiceGetInvoiceRevisionImpact: mocks.impact,
  settlementServiceReviseInvoiceRegistrations: mocks.revise,
}));
const invoice: API.FinanceInvoice = {
  id: 'invoice',
  version: '1',
  organizationId: 'company',
  invoiceProfileId: 'profile',
  invoiceTitle: '原快照抬头',
  taxpayerIdentificationNo: 'OLD-TAX',
  status: FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED,
  invoiceType: 'DIGITAL_NORMAL',
  taxInvoiceNo: 'OLD-1',
  invoiceDate: '2026-11-14',
  totalAmount: '30',
  billLinks: [
    {
      id: 'link',
      billId: 'bill',
      billNo: 'BI-001',
      active: true,
      amount: '30',
      fees: [
        { id: 'allocation', orderFeeId: 'fee', amount: '30', taxAmount: '0' },
      ],
    },
  ],
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.impact.mockResolvedValue({
    success: true,
    data: { invoice, bills: [invoiceBill], canRevise: true, dependencies: [] },
  });
  mocks.revise.mockResolvedValue({
    success: true,
    data: [{ ...invoice, version: '2' }],
  });
});
afterEach(() => vi.restoreAllMocks());

const baselineImpact = { invoice, bills: [invoiceBill], canRevise: true };
const settlementDependency = {
  id: 'verification',
  billId: 'bill',
  kind: 'VERIFICATION',
};
describe('发票修订与影响', () => {
  it.each([
    {
      change: '可修订字段省略',
      before: baselineImpact,
      after: { invoice, bills: [invoiceBill] },
    },
    {
      change: '账单版本变化',
      before: baselineImpact,
      after: { ...baselineImpact, bills: [{ ...invoiceBill, version: '3' }] },
    },
    {
      change: '依赖单据替换',
      before: {
        ...baselineImpact,
        canRevise: false,
        dependencies: [settlementDependency],
      },
      after: {
        ...baselineImpact,
        canRevise: false,
        dependencies: [
          { ...settlementDependency, id: 'offset', kind: 'NETTING' },
        ],
      },
    },
  ])(
    '前台恢复检查发现$change，持续提示并保留用户输入',
    async ({ before, after }) => {
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      mocks.impact.mockResolvedValue({ success: true, data: before });
      renderWithApp(
        <NoMotion>
          <InvoiceRegistrationModal
            open
            reviseInvoice={invoice}
            onOpenChange={vi.fn()}
            onSuccess={vi.fn()}
          />
        </NoMotion>,
        { user: invoiceUser },
      );
      await waitFor(() => expect(mocks.impact).toHaveBeenCalledTimes(2));
      const number = screen.getByLabelText('已有发票号码');
      const reason = screen.getByLabelText('修订原因');
      fireEvent.change(number, { target: { value: '手工修订号码' } });
      fireEvent.change(reason, { target: { value: '手工修订原因' } });
      mocks.impact.mockResolvedValue({ success: true, data: after });
      fireEvent.blur(window);
      fireEvent.focus(window);
      const notice = await screen.findByText(
        '这个账单或发票已经发生变动，请重新刷新。',
      );
      expect(screen.getByRole('button', { name: '保存登记' })).toBeDisabled();
      expect(number).toHaveValue('手工修订号码');
      expect(reason).toHaveValue('手工修订原因');
      mocks.impact.mockResolvedValue({ success: true, data: before });
      await act(async () => {
        fireEvent.blur(window);
        fireEvent.focus(window);
      });
      expect(mocks.impact).toHaveBeenCalledTimes(4);
      expect(notice).toBeVisible();
      expect(number).toHaveValue('手工修订号码');
      expect(reason).toHaveValue('手工修订原因');
      expect(mocks.revise).not.toHaveBeenCalled();
    },
  );
  it('只有更新权限可修原票且保留原抬头，不能新增；提交包含全部账单与原票基线', async () => {
    const user = {
      ...invoiceUser,
      permissionCapabilities: invoiceUser.permissionCapabilities?.filter(
        (permission) => permission.key !== 'system.finance.invoice.create',
      ),
    };
    renderWithApp(
      <NoMotion>
        <InvoiceRegistrationModal
          open
          reviseInvoice={invoice}
          onOpenChange={vi.fn()}
          onSuccess={vi.fn()}
        />
      </NoMotion>,
      { user },
    );
    await waitFor(() =>
      expect(screen.getByLabelText('已有发票号码')).toHaveValue('OLD-1'),
    );
    expect(screen.queryByText('继续添加发票')).not.toBeInTheDocument();
    expect(mocks.profiles).not.toHaveBeenCalled();
    expect(mocks.candidates).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('修订原因'), {
      target: { value: '修正原号码' },
    });
    fireEvent.change(screen.getByLabelText('已有发票号码'), {
      target: { value: 'NEW-1' },
    });
    submitRegistration();
    await waitFor(() => expect(mocks.revise).toHaveBeenCalled());
    expect(mocks.revise.mock.calls[0][0]).toMatchObject({
      reason: '修正原号码',
      billVersions: [{ billId: 'bill', expectedVersion: '2' }],
      entries: [
        {
          id: 'invoice',
          expectedVersion: '1',
          registration: { taxInvoiceNo: 'NEW-1', invoiceProfileId: 'profile' },
        },
      ],
    });
  });
  it('wire省略canRevise即按false处理，展示全部跨账单结算影响并禁止提交', async () => {
    mocks.impact.mockResolvedValue({
      success: true,
      data: {
        invoice,
        bills: [
          invoiceBill,
          { ...invoiceBill, id: 'bill-two', billNo: 'BI-002' },
        ],
        dependencies: [
          {
            id: 'verification',
            billId: 'bill-two',
            billNo: 'BI-002',
            kind: 'VERIFICATION',
            documentNo: '核销001',
            currency: 'CNY',
            amount: '10',
          },
        ],
      },
    });
    renderWithApp(
      <NoMotion>
        <InvoiceRegistrationModal
          open
          reviseInvoice={invoice}
          onOpenChange={vi.fn()}
          onSuccess={vi.fn()}
        />
      </NoMotion>,
      { user: invoiceUser },
    );
    await waitFor(() =>
      expect(screen.getByText(/本次修订影响全部 2 张账单/)).toBeInTheDocument(),
    );
    // 不能修订的原因与依赖单据收在标题 ⓘ 悬停说明里。
    fireEvent.mouseEnter(screen.getByRole('img', { name: '暂不能保存' }));
    expect(
      await screen.findByText(/核销001 · 账单 BI-002 · 10.00 CNY/),
    ).toBeInTheDocument();
    const button = screen.getByText('保存登记').closest('button');
    expect(button).toBeDisabled();
    submitRegistration();
    expect(mocks.revise).not.toHaveBeenCalled();
    await act(async () => {});
  });
  it('修订展示原值与修改后对照；原分配视为手填，改总额不被自动改写', async () => {
    renderWithApp(
      <NoMotion>
        <InvoiceRegistrationModal
          open
          reviseInvoice={invoice}
          onOpenChange={vi.fn()}
          onSuccess={vi.fn()}
        />
      </NoMotion>,
      { user: invoiceUser },
    );
    await waitFor(() =>
      expect(screen.getByLabelText('已有发票号码')).toHaveValue('OLD-1'),
    );
    expect(screen.getByText('尚未修改任何登记内容')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('发票含税总额'), {
      target: { value: '40' },
    });
    fireEvent.change(screen.getByLabelText('已有发票号码'), {
      target: { value: 'NEW-1' },
    });
    await waitFor(() => expect(screen.getByText('40.00')).toBeInTheDocument());
    expect(screen.getAllByText('发票含税总额')).toHaveLength(2);
    expect(screen.getByText('NEW-1')).toBeInTheDocument();
    expect(screen.getByLabelText('本次含税金额')).toHaveValue('30');
    expect(screen.getByText('待分配 10.00')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('本次含税金额'), {
      target: { value: '40' },
    });
    await waitFor(() =>
      expect(
        screen.getByText('BI-001 · FEE 海运费 含税分配'),
      ).toBeInTheDocument(),
    );
  });
});
