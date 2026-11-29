import { renderWithApp } from '@root/tests/renderWithApp';
import { act, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FinanceBillBusinessStatus } from '@/enums.generated';
import { partnerServiceListPartnerAccounts } from '@/services/roncin/partnerService';
import BillDetailModal from './BillDetailModal';

vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceListPartnerAccounts: vi.fn(),
}));

describe('BillDetailModal 账单详情', () => {
  it('账单状态与列表共用业务投影，未投影不回退正常', async () => {
    const detail: API.FinanceBill = {
      id: 'bill-status',
      billNo: 'BILL-STATUS',
      businessStatus:
        FinanceBillBusinessStatus.FINANCE_BILL_BUSINESS_STATUS_PARTIALLY_INVOICED,
      lines: [],
    };
    const onClose = vi.fn();
    const view = renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={onClose}
        detail={detail}
      />,
    );
    expect(screen.getByText('部分开票', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('正常', { exact: true })).not.toBeInTheDocument();
    view.rerender(
      <BillDetailModal
        open
        loading={false}
        onClose={onClose}
        detail={{ ...detail, businessStatus: undefined }}
      />,
    );
    expect(
      screen.queryByText('已取消', { exact: true }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('部分开票', { exact: true }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('正常', { exact: true })).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('刷新期间保留详情内容，采纳响应后更新创建日期与业务日期', async () => {
    const detail: API.FinanceBill = {
      id: 'bill-date',
      billNo: 'BILL-DATE',
      billDate: '2026-11-16',
      createdAt: '2026-11-01T08:00:00Z',
      exchangeRateDate: '2026-11-15',
      lines: [],
    };
    const onClose = vi.fn();
    const { rerender } = renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={onClose}
        detail={detail}
      />,
    );
    expect(screen.getByText('2026-11-16')).toBeInTheDocument();
    rerender(
      <BillDetailModal open loading onClose={onClose} detail={detail} />,
    );
    expect(screen.getByText('2026-11-16')).toBeInTheDocument();

    rerender(
      <BillDetailModal
        open
        loading={false}
        onClose={onClose}
        detail={{ ...detail, billDate: '2026-11-17' }}
      />,
    );
    expect(screen.getByText('创建日期')).toBeInTheDocument();
    expect(screen.getByText('2026-11-17')).toBeInTheDocument();
    expect(screen.queryByText('2026-11-16')).not.toBeInTheDocument();
    expect(screen.queryByText('2026-11-01')).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('只读明细只展示有效费用，不显示已释放行及关联状态列', async () => {
    renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={{
          id: 'bill-lines',
          billNo: 'BILL-LINES',
          lines: [
            { id: 'active', feeName: '当前费用', active: true },
            { id: 'released', feeName: '已移除费用', active: false },
            { id: 'omitted', feeName: '省略零值的已移除费用' },
          ],
        }}
      />,
    );
    expect(screen.getByText('当前费用')).toBeInTheDocument();
    expect(screen.queryByText('已移除费用')).not.toBeInTheDocument();
    expect(screen.queryByText('省略零值的已移除费用')).not.toBeInTheDocument();
    expect(screen.queryByText('关联状态')).not.toBeInTheDocument();
    expect(screen.queryByText('已释放')).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('只展示账单 DTO 固化的账户快照，不请求往来单位账户主数据', async () => {
    renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={{
          id: 'bill-1',
          billNo: 'BILL-1',
          settlementPartyName: '结算单位甲',
          settlementAccountName: '人民币账户',
          settlementAccountHolder: '单位甲',
          settlementBankName: '测试银行',
          settlementBankAccount: '62220001',
          settlementAccountCurrency: 'CNY',
          settlementSwiftCode: 'TESTCNBJ',
          lines: [],
        }}
      />,
    );
    expect(screen.getByText('人民币账户')).toBeInTheDocument();
    expect(screen.getByText('单位甲')).toBeInTheDocument();
    expect(screen.getByText('测试银行')).toBeInTheDocument();
    expect(screen.getByText('62220001')).toBeInTheDocument();
    expect(screen.getByText('TESTCNBJ')).toBeInTheDocument();
    expect(partnerServiceListPartnerAccounts).not.toHaveBeenCalled();
    await act(async () => {});
  });

  it('展示固化的预计开票币种、预计开票汇率和预计开票金额', async () => {
    renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={{
          id: 'bill-2',
          billNo: 'BILL-2',
          currency: 'USD',
          totalAmount: '100.00000000',
          estimatedInvoiceCurrency: 'CNY',
          estimatedInvoiceRate: '7.12345679',
          estimatedInvoiceAmount: '712.34567900',
          lines: [],
        }}
      />,
    );
    expect(screen.getByText('CNY')).toBeInTheDocument();
    expect(screen.getByText('7.12345679')).toBeInTheDocument();
    expect(screen.getByText('712.35 CNY')).toBeInTheDocument();
    await act(async () => {});
  });

  it('有编辑权限时详情内提供编辑账单信息入口，无权限则不显示', async () => {
    const onEdit = vi.fn();
    const detail = { id: 'bill-3', billNo: 'BILL-3', lines: [] };
    const view = renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={detail}
        canEdit
        onEdit={onEdit}
      />,
    );
    fireEvent.click(screen.getByText('编辑账单信息'));
    expect(onEdit).toHaveBeenCalledWith(detail);
    view.rerender(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={detail}
        onEdit={onEdit}
      />,
    );
    expect(screen.queryByText('编辑账单信息')).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('满足直达核销条件时展示去核销按钮并回调当前账单', async () => {
    const onVerify = vi.fn();
    const detail = { id: 'bill-verify', billNo: 'BILL-VERIFY', lines: [] };
    const view = renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={detail}
        canVerify
        onVerify={onVerify}
      />,
    );
    fireEvent.click(screen.getByText('去核销'));
    expect(onVerify).toHaveBeenCalledWith(detail);
    view.rerender(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={detail}
        onVerify={onVerify}
      />,
    );
    expect(screen.queryByText('去核销')).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('多汇率合单展示加权标签、按明细多日期提示，并在明细表展示各自汇率与日期', async () => {
    renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={{
          id: 'bill-derived',
          billNo: 'BILL-DERIVED',
          billDate: '2026-11-27',
          currency: 'USD',
          baseCurrency: 'CNY',
          exchangeRate: '7.15000000',
          exchangeRateSource: 'DERIVED',
          baseCurrencyAmount: '1430.00000000',
          lines: [
            {
              id: 'l1',
              orderNo: 'SE001',
              feeCode: 'OCEAN',
              feeName: '海运费',
              currency: 'USD',
              baseCurrency: 'CNY',
              totalAmount: '100.00000000',
              exchangeRate: '7.00000000',
              exchangeRateSource: 'WEEKLY',
              exchangeRateDate: '2026-09-01',
              baseCurrencyAmount: '700.00000000',
              active: true,
            },
            {
              id: 'l2',
              orderNo: 'SE002',
              feeCode: 'DOC',
              feeName: '文件费',
              currency: 'USD',
              baseCurrency: 'CNY',
              totalAmount: '100.00000000',
              exchangeRate: '7.30000000',
              exchangeRateSource: 'MANUAL',
              exchangeRateDate: '2026-09-10',
              baseCurrencyAmount: '730.00000000',
              active: true,
            },
          ],
        }}
      />,
    );
    expect(screen.getByText('7.15')).toBeInTheDocument();
    expect(screen.getByText('加权')).toBeInTheDocument();
    expect(screen.getByText('按明细（多日期）')).toBeInTheDocument();
    expect(screen.getByText('2026-09-01')).toBeInTheDocument();
    expect(screen.getByText('2026-09-10')).toBeInTheDocument();
    expect(screen.getByText('7.3')).toBeInTheDocument();
    expect(screen.getByText('手工')).toBeInTheDocument();
    await act(async () => {});
  });

  it('同币种账单的本币标签保持默认灰样式，不再错误渲染蓝色', async () => {
    renderWithApp(
      <BillDetailModal
        open
        loading={false}
        onClose={vi.fn()}
        detail={{
          id: 'bill-base',
          billNo: 'BILL-BASE',
          currency: 'CNY',
          baseCurrency: 'CNY',
          exchangeRate: '1.00000000',
          exchangeRateSource: 'SYSTEM',
          baseCurrencyAmount: '100.00000000',
          lines: [],
        }}
      />,
    );
    const baseTag = screen.getByText('本币').closest('.ant-tag');
    expect(baseTag).toBeInTheDocument();
    expect(baseTag).not.toHaveClass('ant-tag-blue');
    await act(async () => {});
  });
});
