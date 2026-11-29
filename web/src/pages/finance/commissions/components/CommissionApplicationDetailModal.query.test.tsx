import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import { beforeEach, expect, it, vi } from 'vitest';
import { FinanceCommissionApplicationStatus } from '@/enums.generated';
import CommissionApplicationDetailModal from './CommissionApplicationDetailModal';

const getApplication = vi.hoisted(() => vi.fn());
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceGetCommissionApplication: getApplication,
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({ canOperateOrganization: () => true }),
}));

function detailModal(applicationId: string) {
  return (
    <ConfigProvider theme={{ token: { motion: false } }}>
      <CommissionApplicationDetailModal
        open
        applicationId={applicationId}
        canManage={false}
        onClose={vi.fn()}
        onApprove={vi.fn()}
        onReject={vi.fn()}
      />
    </ConfigProvider>
  );
}

beforeEach(() => {
  getApplication.mockReset();
});

it('展示提交人和发放人姓名，决策人姓名缺失时显示横线', async () => {
  const actorIds = [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',
  ];
  getApplication.mockResolvedValue({
    success: true,
    data: {
      application: {
        id: 'application-a',
        status:
          FinanceCommissionApplicationStatus.FINANCE_COMMISSION_APPLICATION_STATUS_PAID,
        submittedBy: actorIds[0],
        submittedByName: '提交员工',
        decidedBy: actorIds[1],
        paidBy: actorIds[2],
        paidByName: '财务发放人',
        paidAt: '2026-11-29T12:00:00Z',
      },
    },
  });
  renderWithClient(detailModal('application-a'));
  expect(await screen.findByText(/^提交员工 ·/)).toBeInTheDocument();
  expect(screen.getByText(/^财务发放人 ·/)).toBeInTheDocument();
  expect(screen.getByText('发放人 / 时间')).toBeInTheDocument();
  expect(screen.getByText('决策人 / 时间')).toBeInTheDocument();
  expect(screen.getByText('- · -')).toBeInTheDocument();
  for (const id of actorIds) {
    expect(screen.queryByText(new RegExp(id))).not.toBeInTheDocument();
  }
});

it.each([
  undefined,
  { success: false, data: {} },
  { success: true, data: {} },
  { success: true, data: { application: {} } },
  {
    success: true,
    data: { application: { id: 'application-a' }, lines: {} },
  },
])('无有效成功详情不展示零笔空明细，可重试恢复', async (failed) => {
  getApplication.mockResolvedValueOnce(failed).mockResolvedValueOnce({
    success: true,
    data: {
      application: {
        id: 'application-a',
        employeeName: '员工甲',
        commissionCount: 0,
      },
    },
  });
  renderWithClient(detailModal('application-a'));
  expect(await screen.findByText('申请批次明细加载失败')).toBeInTheDocument();
  expect(screen.queryByText('笔数')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));
  expect(await screen.findByText('员工甲')).toBeInTheDocument();
  expect(screen.getByText('笔数')).toBeInTheDocument();
  expect(screen.queryByText('申请批次明细加载失败')).not.toBeInTheDocument();
});

it('换申请时取消旧查询，迟到结果不污染新申请', async () => {
  let resolveOld: ((value: unknown) => void) | undefined;
  let oldSignal: AbortSignal | undefined;
  getApplication.mockImplementation(({ id }, options) => {
    expect(options.skipErrorHandler).toBe(true);
    if (id === 'application-a') {
      oldSignal = options.signal;
      return new Promise((resolve) => {
        resolveOld = resolve;
      });
    }
    return Promise.resolve({
      success: true,
      data: { application: { id, employeeName: '员工乙' } },
    });
  });
  const view = renderWithClient(detailModal('application-a'));
  await waitFor(() => expect(oldSignal).toBeDefined());
  view.rerender(detailModal('application-b'));
  expect(oldSignal?.aborted).toBe(true);
  expect(await screen.findByText('员工乙')).toBeInTheDocument();
  await act(async () => {
    resolveOld?.({
      success: true,
      data: { application: { id: 'application-a', employeeName: '旧员工甲' } },
    });
  });
  expect(screen.queryByText('旧员工甲')).not.toBeInTheDocument();
  expect(screen.getByText('员工乙')).toBeInTheDocument();
});
