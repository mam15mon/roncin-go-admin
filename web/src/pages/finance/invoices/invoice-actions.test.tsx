import { renderWithClient } from '@root/tests/queryClientTestUtils';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FinanceInvoiceStatus } from '@/enums.generated';
import FinanceInvoicesPage from './index';

type Column = {
  title?: unknown;
  render?: (dom: unknown, row: API.FinanceInvoice) => ReactNode;
};
const state = vi.hoisted(() => ({ columns: [] as Column[] }));
vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: { id: 'user', currentOrganization: { id: 'org-a' } },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canCreateFinanceInvoices: true,
    canUpdateFinanceInvoices: true,
    canOperateOrganization: (id?: string) => id === 'org-a',
  }),
}));
vi.mock('@/components/ui', () => ({
  ResponsiveTable: () => null,
  SearchFilterTemplate: () => null,
  FinanceLedgerTemplate: (props: { columns: Column[] }) => {
    state.columns = props.columns;
    return null;
  },
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListInvoices: vi.fn(),
}));
vi.mock('@/features/finance/invoice-registration', () => ({
  InvoiceRegistrationModal: () => null,
}));
vi.mock('./components/InvoiceDetailModal', () => ({ default: () => null }));

function renderActions(row: API.FinanceInvoice) {
  renderWithClient(
    <App>
      <FinanceInvoicesPage />
    </App>,
  );
  const column = state.columns.find((item) => item.title === '操作');
  return render(<App>{column?.render?.(undefined, row)}</App>);
}

const issued: API.FinanceInvoice = {
  id: 'inv-1',
  organizationId: 'org-a',
  direction: 'RECEIVABLE',
  status: FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_ISSUED,
};

describe('开票记录操作列', () => {
  it('已结算依赖时作废与红冲置灰，悬停提示需先回退的单据', async () => {
    const view = renderActions({
      ...issued,
      reverseBlockedReason: '请先反核销 WO001，再作废或红冲',
    });
    fireEvent.click(within(view.container).getByText('更多'));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
    ]);
    fireEvent.mouseEnter(within(items[0]).getByText('作废'));
    expect(
      await screen.findByText('请先反核销 WO001，再作废或红冲'),
    ).toBeInTheDocument();
  });

  it('无依赖的已开具发票可作废与红冲，修订可点击', async () => {
    const view = renderActions(issued);
    expect(
      within(view.container).getByText('修订').closest('[aria-disabled]'),
    ).toBeNull();
    fireEvent.click(within(view.container).getByText('更多'));
    const items = await screen.findAllByRole('menuitem');
    expect(
      items.every((item) => item.getAttribute('aria-disabled') !== 'true'),
    ).toBe(true);
  });

  it('已作废发票保留置灰的修订入口并提示状态', async () => {
    const view = renderActions({
      ...issued,
      status: FinanceInvoiceStatus.FINANCE_INVOICE_STATUS_CANCELLED,
    });
    const revise = within(view.container).getByText('修订');
    expect(revise.closest('[aria-disabled]')).not.toBeNull();
    fireEvent.mouseEnter(revise);
    await waitFor(() =>
      expect(screen.getByRole('tooltip')).toHaveTextContent(/不能操作/),
    );
  });
  it.each([undefined, 0, 1, 999])(
    '异常状态 %s 明确提示且不能修订、作废或红冲',
    async (status) => {
      const view = renderActions({ ...issued, status });
      const statusColumn = state.columns.find((item) => item.title === '状态');
      render(statusColumn?.render?.(undefined, { ...issued, status }));
      expect(screen.getByText('状态异常')).toBeInTheDocument();
      const revise = within(view.container).getByText('修订');
      expect(revise.closest('[aria-disabled]')).not.toBeNull();
      fireEvent.mouseEnter(revise);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        '发票状态异常，不能操作',
      );
      fireEvent.click(within(view.container).getByText('更多'));
      const items = await screen.findAllByRole('menuitem');
      expect(items).toHaveLength(2);
      expect(
        items.every((item) => item.getAttribute('aria-disabled') === 'true'),
      ).toBe(true);
    },
  );
});
