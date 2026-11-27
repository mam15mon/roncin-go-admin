import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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
      <BillSettlementHistorySection
        bill={bill}
        active
        onChanged={onChanged}
      />,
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
  });

  it('无权限或不属当前公司时不发起列表请求', () => {
    accessState.canReadVerifications = false;
    accessState.canReadNettings = false;
    const { container } = renderWithApp(
      <BillSettlementHistorySection bill={bill} active />,
    );
    expect(container.textContent).toBe('');
    expect(settlementServiceListVerifications).not.toHaveBeenCalled();
    expect(settlementServiceListNettings).not.toHaveBeenCalled();
  });
});
