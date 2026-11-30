import { renderWithClient } from '@root/tests/queryClientTestUtils';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App, ConfigProvider } from 'antd';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FinanceInvoiceStatus } from '@/enums.generated';
import { settlementServiceRedFlushInvoice } from '@/services/roncin/settlementService';
import FinanceInvoicesPage from './index';

type Column = {
  title?: unknown;
  render?: (dom: unknown, row: API.FinanceInvoice) => ReactNode;
};
const state = vi.hoisted(() => ({
  columns: [] as Column[],
  rows: [] as API.FinanceInvoice[],
}));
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
vi.mock('@/components/ui', async () => ({
  GuardedModalForm: (await import('@/components/ui/GuardedModalForm'))
    .GuardedModalForm,
  ResponsiveTable: () => null,
  SearchFilterTemplate: () => null,
  FinanceLedgerTemplate: (props: { columns: Column[] }) => {
    state.columns = props.columns;
    const actions = props.columns.find((item) => item.title === '操作');
    return state.rows.map((row) => (
      <fieldset key={row.id} aria-label={row.taxInvoiceNo}>
        {actions?.render?.(undefined, row)}
      </fieldset>
    ));
  },
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListInvoices: vi.fn(),
  settlementServiceRedFlushInvoice: vi.fn(),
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
  it('取消 A 票后打开 B 票会清空全部红冲字段，提交中锁定 B 票会话', async () => {
    state.rows = [
      { ...issued, id: 'A', taxInvoiceNo: '发票 A', version: '1' },
      { ...issued, id: 'B', taxInvoiceNo: '发票 B', version: '2' },
    ];
    let finish!: (
      value: Awaited<ReturnType<typeof settlementServiceRedFlushInvoice>>,
    ) => void;
    const redFlush = vi.mocked(settlementServiceRedFlushInvoice);
    redFlush.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderWithClient(
      <ConfigProvider
        theme={{ token: { motion: false } }}
        getPopupContainer={(trigger) =>
          trigger?.closest('fieldset') ?? document.body
        }
      >
        <App>
          <FinanceInvoicesPage />
        </App>
      </ConfigProvider>,
    );
    async function clickRedFlush(invoiceNo: string) {
      const row = within(screen.getByLabelText(invoiceNo));
      fireEvent.click(row.getByText('更多'));
      fireEvent.click(await row.findByRole('menuitem', { name: /红冲/ }));
    }
    async function open(invoiceNo: string) {
      await clickRedFlush(invoiceNo);
      const title = await screen.findByText(`红冲发票 ${invoiceNo}`);
      return within(title.closest('[role="dialog"]') as HTMLElement);
    }
    function fill(dialog: ReturnType<typeof within>, prefix: string) {
      fireEvent.change(dialog.getByLabelText('红字发票号码'), {
        target: { value: `${prefix}-001` },
      });
      const date = dialog.getByLabelText('红冲日期');
      fireEvent.change(date, { target: { value: '2026-10-12' } });
      fireEvent.keyDown(date, { key: 'Enter', code: 'Enter' });
      fireEvent.change(dialog.getByLabelText('红冲原因'), {
        target: { value: `${prefix} 原因` },
      });
    }
    try {
      const a = await open('发票 A');
      fill(a, 'A');
      expect(a.getByLabelText('红冲日期')).toHaveValue('2026-10-12');
      fireEvent.click(a.getByRole('button', { name: /Cancel|取\s*消/ }));
      const b = await open('发票 B');
      for (const field of ['红字发票号码', '红冲日期', '红冲原因']) {
        expect(b.getByLabelText(field)).toHaveValue('');
      }
      fill(b, 'B');
      fireEvent.click(b.getByRole('button', { name: '确认红冲' }));
      await waitFor(() =>
        expect(redFlush).toHaveBeenCalledWith(
          { id: 'B' },
          {
            id: 'B',
            expectedVersion: '2',
            redInvoiceNo: 'B-001',
            redInvoiceDate: '2026-10-12',
            reason: 'B 原因',
          },
        ),
      );
      for (const field of ['红字发票号码', '红冲日期', '红冲原因']) {
        expect(b.getByLabelText(field)).toBeDisabled();
      }
      expect(b.getByRole('button', { name: /Cancel|取\s*消/ })).toBeDisabled();
      await clickRedFlush('发票 A');
      expect(screen.queryByText('红冲发票 发票 A')).not.toBeInTheDocument();
      await act(async () => finish({ data: { id: 'B' } }));
      expect(screen.queryByText('红冲发票 发票 B')).not.toBeInTheDocument();
    } finally {
      state.rows = [];
    }
  });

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
