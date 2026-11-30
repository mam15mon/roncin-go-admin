import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import * as services from '@/services/roncin/workbenchService';
import { formatDate } from '@/utils/format';
import { paidStatus, pendingStatus } from './applicationDisplay';
import MyApplicationHistoryModal from './MyApplicationHistoryModal';

vi.mock('@/services/roncin/workbenchService', () => ({
  workbenchServiceListMyCommissionApplications: vi.fn(),
  workbenchServiceGetMyCommissionApplication: vi.fn(),
}));

const list = vi.mocked(services.workbenchServiceListMyCommissionApplications);
const detail = vi.mocked(services.workbenchServiceGetMyCommissionApplication);
const paidAt = '2026-11-30T15:56:34Z';
const application = {
  id: 'original-id',
  status: paidStatus,
  applicationMonth: '2026-11',
  paidAt,
};
function renderModal(initialDetailId?: string) {
  return renderWithApp(
    <MyApplicationHistoryModal
      open
      onClose={vi.fn()}
      initialDetailId={initialDetailId}
    />,
    {
      motion: false,
      user: {
        id: 'employee',
        currentOrganization: {
          id: 'org',
          kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
        },
      },
    },
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue({ success: true, total: '0' });
});

it('选择已发放走服务端筛选，列表和详情显示本地发放时间', async () => {
  list.mockImplementation(async (params) =>
    params.status === paidStatus
      ? { success: true, total: '1', data: [application] }
      : { success: true },
  );
  detail.mockResolvedValue({ data: { application } });
  renderModal();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '申请状态' }));
  fireEvent.click(
    await screen.findByText('已发放', {
      selector: '.ant-select-item-option-content',
    }),
  );
  const row = await screen.findByRole('row', { name: /2026-11.*已发放/ });
  expect(list).toHaveBeenCalledWith({
    page: 1,
    pageSize: 20,
    status: paidStatus,
  });
  expect(within(row).getByText(formatDate(paidAt, 'minute'))).toBeVisible();
  fireEvent.click(within(row).getByRole('button', { name: '明细' }));
  expect(await screen.findByText(formatDate(paidAt, 'datetime'))).toBeVisible();
  expect(screen.getByText('发放时间')).toBeVisible();
  expect(screen.queryByText(paidAt)).not.toBeInTheDocument();
});

it('审批中详情将保留的拒绝原因标注为上次驳回原因', async () => {
  detail.mockResolvedValue({
    data: {
      application: {
        ...application,
        status: pendingStatus,
        paidAt: undefined,
        decisionReason: '请核对金额',
      },
    },
  });
  renderModal(application.id);
  expect(await screen.findByText('审批中')).toBeVisible();
  expect(screen.getByText('上次驳回原因：请核对金额')).toBeVisible();
  expect(
    screen.queryByText('驳回原因：请核对金额', { exact: true }),
  ).not.toBeInTheDocument();
});
