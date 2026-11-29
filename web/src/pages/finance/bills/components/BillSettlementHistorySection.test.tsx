import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  settlementServiceDeleteNetting,
  settlementServiceDeleteVerification,
  settlementServiceListNettings,
  settlementServiceListVerifications,
} from '@/services/roncin/settlementService';
import BillSettlementHistorySection from './BillSettlementHistorySection';

const accessState = vi.hoisted(() => ({
  canReadVerifications: true,
  canDeleteVerifications: true,
  canReadNettings: true,
  canDeleteNettings: true,
  canOperateOrg: true,
}));

function listPage<T>(data: T[], page: number, pageSize: number) {
  return {
    success: true,
    total: String(data.length),
    data: data.slice((page - 1) * pageSize, page * pageSize),
  };
}

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canOperateOrganization: () => accessState.canOperateOrg,
    canReadFinanceVerifications: accessState.canReadVerifications,
    canDeleteFinanceVerifications: accessState.canDeleteVerifications,
    canReadFinanceNettings: accessState.canReadNettings,
    canDeleteFinanceNettings: accessState.canDeleteNettings,
  }),
}));

vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListVerifications: vi.fn(),
  settlementServiceListNettings: vi.fn(),
  settlementServiceDeleteVerification: vi.fn(),
  settlementServiceDeleteNetting: vi.fn(),
}));

describe('BillSettlementHistorySection 账单结算轨迹', () => {
  const bill: API.FinanceBill = {
    id: 'bill-1',
    billNo: 'BILL-001',
    organizationId: 'org-a',
    currency: 'USD',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    accessState.canReadVerifications = true;
    accessState.canDeleteVerifications = true;
    accessState.canReadNettings = true;
    accessState.canDeleteNettings = true;
    accessState.canOperateOrg = true;

    vi.mocked(settlementServiceListVerifications).mockResolvedValue({
      success: true,
      total: '1',
      data: [
        {
          id: 'ver-1',
          verificationNo: 'WO-001',
          verificationDate: '2026-11-20',
          currency: 'USD',
          baseCurrency: 'CNY',
          exchangeGainLoss: '12.50000000',
          version: '3',
          canDelete: true,
          allocations: [
            {
              id: 'va-1',
              billId: 'bill-1',
              cashflowNo: 'CF-001',
              amount: '100.00000000',
            },
            {
              id: 'va-other',
              billId: 'bill-2',
              cashflowNo: 'CF-002',
              amount: '50.00000000',
            },
          ],
        },
      ],
    });
    vi.mocked(settlementServiceListNettings).mockResolvedValue({
      success: true,
      total: '1',
      data: [
        {
          id: 'net-1',
          nettingNo: 'NET-001',
          effectiveAt: '2026-11-21T08:00:00Z',
          currency: 'USD',
          baseCurrency: 'CNY',
          exchangeGainLoss: '0',
          batchNo: 'BATCH-001',
          version: '2',
          canDelete: false,
          deleteBlockedReason: '存在更晚核销 WO-001',
          allocations: [
            {
              id: 'na-1',
              billId: 'bill-1',
              amount: '40.00000000',
            },
          ],
        },
      ],
    });
    vi.mocked(settlementServiceDeleteVerification).mockResolvedValue({
      success: true,
    });
  });

  it('按 billId 加载当前账单核销与对冲记录，且支持回退核销并刷新父级', async () => {
    const onChanged = vi.fn();
    renderWithApp(
      <BillSettlementHistorySection bill={bill} active onChanged={onChanged} />,
    );

    await waitFor(() =>
      expect(settlementServiceListVerifications).toHaveBeenCalledWith(
        {
          organizationId: 'org-a',
          billId: 'bill-1',
          page: 1,
          pageSize: 50,
        },
        expect.anything(),
      ),
    );
    expect(settlementServiceListNettings).toHaveBeenCalledWith(
      {
        organizationId: 'org-a',
        billId: 'bill-1',
        page: 1,
        pageSize: 50,
      },
      expect.anything(),
    );

    expect(await screen.findByText('WO-001')).toBeInTheDocument();
    expect(screen.getByText('100.00 USD')).toBeInTheDocument();
    expect(screen.getByText('CF-001')).toBeInTheDocument();
    expect(screen.queryByText('CF-002')).not.toBeInTheDocument();

    expect(await screen.findByText('NET-001')).toBeInTheDocument();
    expect(screen.getByText('40.00 USD')).toBeInTheDocument();
    expect(screen.getByText('已有核销记录（1）')).toBeInTheDocument();
    expect(screen.getByText('已有对冲记录（1）')).toBeInTheDocument();
    expect(screen.queryByTitle('2')).not.toBeInTheDocument();
    expect(settlementServiceListVerifications).toHaveBeenCalledTimes(1);
    expect(settlementServiceListNettings).toHaveBeenCalledTimes(1);

    const deleteActions = screen.getAllByText('删除');
    fireEvent.click(deleteActions[0]);
    const confirmBtn = await screen.findByRole('button', { name: /确\s*定/ });
    fireEvent.click(confirmBtn);

    await waitFor(() =>
      expect(settlementServiceDeleteVerification).toHaveBeenCalledWith({
        id: 'ver-1',
        expectedVersion: '3',
      }),
    );
    expect(settlementServiceDeleteNetting).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledOnce();
    expect(settlementServiceListVerifications).toHaveBeenCalledTimes(2);
    expect(settlementServiceListNettings).toHaveBeenCalledTimes(2);
  });

  it('分别按服务端总数翻页，切换页容量后从第一页重新查询', async () => {
    accessState.canDeleteVerifications = false;
    accessState.canDeleteNettings = false;
    const verifications = Array.from({ length: 51 }, (_, index) => ({
      id: `ver-${index + 1}`,
      verificationNo: `WO-${index + 1}`,
    }));
    const nettings = Array.from({ length: 52 }, (_, index) => ({
      id: `net-${index + 1}`,
      nettingNo: `NET-${index + 1}`,
    }));
    vi.mocked(settlementServiceListVerifications).mockImplementation(
      async ({ page = 1, pageSize = 50 }) =>
        listPage(verifications, page, pageSize),
    );
    vi.mocked(settlementServiceListNettings).mockImplementation(
      async ({ page = 1, pageSize = 50 }) => listPage(nettings, page, pageSize),
    );
    renderWithApp(<BillSettlementHistorySection bill={bill} active />);

    expect(await screen.findByText('已有核销记录（51）')).toBeInTheDocument();
    expect(await screen.findByText('已有对冲记录（52）')).toBeInTheDocument();
    expect(screen.queryByText('WO-51')).not.toBeInTheDocument();
    expect(screen.queryByText('NET-52')).not.toBeInTheDocument();
    expect(settlementServiceListVerifications).toHaveBeenCalledTimes(1);
    expect(settlementServiceListNettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByTitle('2')[0]);
    expect(await screen.findByText('WO-51')).toBeInTheDocument();
    expect(screen.queryByText('WO-1')).not.toBeInTheDocument();
    expect(screen.getByText('NET-1')).toBeInTheDocument();
    expect(settlementServiceListVerifications).toHaveBeenLastCalledWith(
      { billId: 'bill-1', organizationId: 'org-a', page: 2, pageSize: 50 },
      expect.anything(),
    );
    expect(settlementServiceListNettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByTitle('2')[1]);
    expect(await screen.findByText('NET-52')).toBeInTheDocument();
    expect(screen.queryByText('NET-1')).not.toBeInTheDocument();
    expect(screen.getByText('已有核销记录（51）')).toBeInTheDocument();
    expect(screen.getByText('已有对冲记录（52）')).toBeInTheDocument();
    expect(settlementServiceListNettings).toHaveBeenLastCalledWith(
      { billId: 'bill-1', organizationId: 'org-a', page: 2, pageSize: 50 },
      expect.anything(),
    );

    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByText('20 条/页'));
    expect(await screen.findByText('WO-20')).toBeInTheDocument();
    expect(screen.queryByText('WO-21')).not.toBeInTheDocument();
    expect(screen.getByText('NET-52')).toBeInTheDocument();
    expect(settlementServiceListVerifications).toHaveBeenLastCalledWith(
      { billId: 'bill-1', organizationId: 'org-a', page: 1, pageSize: 20 },
      expect.anything(),
    );
    expect(settlementServiceListVerifications).toHaveBeenCalledTimes(3);
    expect(settlementServiceListNettings).toHaveBeenCalledTimes(2);
  });

  it('回退末页唯一记录后重读当前页，并返回仍存在的末页', async () => {
    let verifications: API.FinanceVerification[] = Array.from(
      { length: 51 },
      (_, index) => ({
        id: `ver-${index + 1}`,
        verificationNo: `WO-${index + 1}`,
        version: '3',
        canDelete: index === 50,
      }),
    );
    const list = vi.mocked(settlementServiceListVerifications);
    list.mockImplementation(async ({ page = 1, pageSize = 50 }) =>
      listPage(verifications, page, pageSize),
    );
    vi.mocked(settlementServiceDeleteVerification).mockImplementation(
      async () => {
        verifications = verifications.slice(0, -1);
        return { success: true };
      },
    );
    const onChanged = vi.fn();
    renderWithApp(
      <BillSettlementHistorySection bill={bill} active onChanged={onChanged} />,
    );

    await screen.findByText('已有核销记录（51）');
    fireEvent.click(screen.getByTitle('2'));
    const lastRow = await screen.findByRole('row', { name: /WO-51/ });
    fireEvent.click(within(lastRow).getByText('删除'));
    fireEvent.click(await screen.findByRole('button', { name: /确\s*定/ }));

    expect(await screen.findByText('已有核销记录（50）')).toBeInTheDocument();
    expect(await screen.findByText('WO-50')).toBeInTheDocument();
    expect(screen.queryByText('WO-51')).not.toBeInTheDocument();
    expect(screen.queryByTitle('2')).not.toBeInTheDocument();
    expect(list.mock.calls.map(([params]) => params.page)).toEqual([
      1, 2, 2, 1,
    ]);
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it('成功但省略 data 与 total 时按 ProtoJSON 展示空列表', async () => {
    vi.mocked(settlementServiceListVerifications).mockResolvedValue({
      success: true,
    });
    vi.mocked(settlementServiceListNettings).mockResolvedValue({
      success: true,
      data: [],
      total: '0',
    });
    renderWithApp(<BillSettlementHistorySection bill={bill} active />);

    expect(await screen.findByText('已有核销记录（0）')).toBeInTheDocument();
    expect(screen.getByText('暂无数据', { selector: 'div' })).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText(/已有对冲记录/)).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(settlementServiceListVerifications).toHaveBeenCalledTimes(1);
    expect(settlementServiceListNettings).toHaveBeenCalledTimes(1);
  });

  it('列表响应缺少真实总数时显示错误，重试后恢复', async () => {
    const list = vi.mocked(settlementServiceListVerifications);
    list.mockResolvedValueOnce({
      success: true,
      data: [{ id: 'ver-1', verificationNo: 'WO-001' }],
    });
    renderWithApp(<BillSettlementHistorySection bill={bill} active />);

    const retry = await screen.findByRole('button', { name: '加载失败，重试' });
    expect(screen.queryByText('已有核销记录（0）')).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByText('WO-001')).toBeInTheDocument();
    expect(screen.getByText('已有核销记录（1）')).toBeInTheDocument();
    expect(list.mock.calls.map(([params]) => params.page)).toEqual([1, 1]);
  });

  it('无权限或不属当前公司时不发起列表请求', () => {
    accessState.canReadVerifications = false;
    accessState.canReadNettings = false;
    const { container, rerender } = renderWithApp(
      <BillSettlementHistorySection bill={bill} active />,
    );
    expect(container.textContent).toBe('');

    accessState.canReadVerifications = true;
    accessState.canReadNettings = true;
    accessState.canOperateOrg = false;
    rerender(<BillSettlementHistorySection bill={bill} active />);
    expect(container.textContent).toBe('');
    expect(settlementServiceListVerifications).not.toHaveBeenCalled();
    expect(settlementServiceListNettings).not.toHaveBeenCalled();
  });
});
