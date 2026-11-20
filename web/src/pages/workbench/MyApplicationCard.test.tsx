import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { beforeEach, expect, it, vi } from 'vitest';
import MyApplicationCard from './MyApplicationCard';

const state = vi.hoisted(() => ({
  canOperate: true,
  estimate: vi.fn(),
  preview: vi.fn(),
  submit: vi.fn(),
}));
vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: { id: 'employee', currentOrganization: { id: 'company' } },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({ canOperateOrganization: () => state.canOperate }),
}));
vi.mock('@/services/roncin/workbenchService', () => ({
  workbenchServiceGetMyCommissionEstimate: state.estimate,
  workbenchServicePreviewMyCommissionApplication: state.preview,
  workbenchServiceSubmitMyCommissionApplication: state.submit,
}));
vi.mock('./MyApplicationHistoryModal', () => ({ default: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  state.canOperate = true;
  state.estimate.mockResolvedValue({
    success: true,
    data: {
      coverageTo: '2026-11-20',
      baseCurrency: 'CNY',
      totalCommissionAmount: '120.50',
      lines: [],
    },
  });
  state.preview.mockResolvedValue({
    success: true,
    data: {
      coverageTo: '2026-10-31',
      baseCurrency: 'CNY',
      totalCommissionAmount: '30',
      lines: [
        {
          id: 'line',
          orderNo: 'SE001',
          lineType: 'ORDER',
          cumulativeAmount: '100',
          previouslyAppliedAmount: '70',
          commissionAmount: '30',
          baseCurrency: 'CNY',
        },
      ],
    },
  });
  state.submit.mockResolvedValue({
    success: true,
    data: { id: 'application' },
  });
});

it('预估与上月申请预览分别取服务端快照，核对后提交', async () => {
  const reload = vi.fn().mockResolvedValue(undefined);
  renderWithClient(
    <App>
      <MyApplicationCard onOverviewRefresh={reload} />
    </App>,
  );
  await waitFor(() => expect(document.body.textContent).toContain('120.50'));
  fireEvent.click(screen.getByText('预览本次申请'));
  expect(await screen.findByText('SE001')).toBeInTheDocument();
  expect(screen.getByText('70.00')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '提交申请' }));
  fireEvent.click(await screen.findByRole('button', { name: /OK|确\s*定/ }));
  await waitFor(() => expect(state.submit).toHaveBeenCalledWith({}));
  await waitFor(() => expect(reload).toHaveBeenCalled());
});

it('非公司工作区不加载预估也不提交', () => {
  state.canOperate = false;
  renderWithClient(
    <App>
      <MyApplicationCard onOverviewRefresh={vi.fn()} />
    </App>,
  );
  expect(state.estimate).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '预览本次申请' })).toBeDisabled();
});
