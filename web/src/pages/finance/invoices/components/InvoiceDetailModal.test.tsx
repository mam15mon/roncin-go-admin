import { renderWithApp } from '@root/tests/renderWithApp';
import { act, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FinanceInvoiceStatus } from '@/enums.generated';
import InvoiceDetailModal from './InvoiceDetailModal';

const detail: API.FinanceInvoice = {
  id: 'invoice-detail',
  recordNo: 'INV-DETAIL',
  direction: 'RECEIVABLE',
  lines: [],
  billLinks: [],
};

describe('发票详情状态', () => {
  it('缺失状态明确显示异常，缺汇率不再解释为单据未生效', async () => {
    renderWithApp(<InvoiceDetailModal detail={detail} onClose={vi.fn()} />);

    expect(screen.getByText('状态异常')).toBeInTheDocument();
    expect(screen.queryByText('已开具')).not.toBeInTheDocument();
    expect(screen.queryByText(/草稿/)).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('已开具发票保留固化汇率与作废原因展示', async () => {
    renderWithApp(
      <InvoiceDetailModal
        detail={{
          ...detail,
          status: FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED,
          exchangeRate: '6.71830000',
          exchangeRateSource: 'MANUAL',
          cancellationReason: '线下票据已作废',
        }}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('已开具')).toBeInTheDocument();
    expect(screen.getByText('6.7183')).toBeInTheDocument();
    expect(screen.getByText('手工')).toBeInTheDocument();
    expect(screen.getByText('作废原因')).toBeInTheDocument();
    expect(screen.getByText('线下票据已作废')).toBeInTheDocument();
    await act(async () => {});
  });

  it('同币种 SYSTEM 发票展示本币标签，多日期 DERIVED 不回退开票日期', async () => {
    const { rerender } = renderWithApp(
      <InvoiceDetailModal
        detail={{
          ...detail,
          status: FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED,
          currency: 'CNY',
          baseCurrency: 'CNY',
          exchangeRate: '1.00000000',
          exchangeRateSource: 'SYSTEM',
          invoiceDate: '2026-11-28',
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('本币')).toBeInTheDocument();
    expect(screen.queryByText('系统')).not.toBeInTheDocument();
    // exchangeRateDate 缺失时仅保留「开票日期」一处显示，不再静默回退到「汇率生效日期」
    expect(screen.getAllByText('2026-11-28')).toHaveLength(1);

    rerender(
      <InvoiceDetailModal
        detail={{
          ...detail,
          status: FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED,
          currency: 'USD',
          baseCurrency: 'CNY',
          exchangeRate: '7.13330000',
          exchangeRateSource: 'DERIVED',
          invoiceDate: '2026-11-28',
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('加权')).toBeInTheDocument();
    expect(screen.getByText('按来源明细（多日期）')).toBeInTheDocument();
    await act(async () => {});
  });
});
