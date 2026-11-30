import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import * as services from '@/services/roncin/workbenchService';
import {
  approvedStatus,
  paidStatus,
  pendingStatus,
  rejectedStatus,
} from './applicationDisplay';
import { MyCommissionCard } from './MyCommissionPanel';

vi.mock('@/services/roncin/workbenchService', () => ({
  workbenchServiceGetWorkbenchOverview: vi.fn(),
  workbenchServiceGetMyCommissionEstimate: vi.fn(),
  workbenchServicePreviewMyCommissionApplication: vi.fn(),
  workbenchServiceSubmitMyCommissionApplication: vi.fn(),
  workbenchServiceResubmitMyCommissionApplication: vi.fn(),
  workbenchServiceListMyCommissionApplications: vi.fn(),
}));

const overview = vi.mocked(services.workbenchServiceGetWorkbenchOverview);
const estimate = vi.mocked(services.workbenchServiceGetMyCommissionEstimate);
const preview = vi.mocked(
  services.workbenchServicePreviewMyCommissionApplication,
);
const submit = vi.mocked(
  services.workbenchServiceSubmitMyCommissionApplication,
);
const resubmit = vi.mocked(
  services.workbenchServiceResubmitMyCommissionApplication,
);
const list = vi.mocked(services.workbenchServiceListMyCommissionApplications);

const application = {
  applicationMonth: '2026-11',
  totalCommissionAmount: '30.00000000',
  baseCurrency: 'CNY',
  id: 'original-id',
  version: '2',
};

const previewData = {
  coverageTo: '2026-10-31',
  baseCurrency: 'CNY',
  totalCommissionAmount: '30',
  lines: [{ id: 'line', orderNo: 'SE001', commissionAmount: '30' }],
};

const user = {
  id: 'employee',
  currentOrganization: {
    id: 'company',
    kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
  },
  permissionCapabilities: [
    { key: 'system.platform.access', dataScope: 'organization' },
  ],
};

function renderCard() {
  return renderWithApp(<MyCommissionCard />, { user, motion: false });
}

beforeEach(() => {
  vi.resetAllMocks();
  overview.mockResolvedValue({ data: { hasCommissionEligibility: true } });
  estimate.mockResolvedValue({
    data: {
      coverageTo: '2026-11-20',
      baseCurrency: 'CNY',
      totalCommissionAmount: '120.50',
    },
  });
  preview.mockResolvedValue({ data: previewData });
  list.mockResolvedValue({ success: true });
});

it('首屏分别展示上月可申请与截至今日预估，只需打开确认并提交', async () => {
  submit.mockImplementation(async () => {
    list.mockImplementation(async (params) => ({
      success: true,
      data: params.status ? [] : [{ ...application, status: pendingStatus }],
    }));
    return { success: true, data: { id: application.id } };
  });
  renderCard();
  fireEvent.click(await screen.findByRole('button', { name: '立即申请' }));
  expect(screen.getByText('截至今日累计预估')).toBeVisible();
  expect(screen.getByText('120.50 CNY')).toBeVisible();
  const dialog = await screen.findByRole('dialog', { name: '确认提成申请' });
  expect(within(dialog).getByText('2026-11')).toBeInTheDocument();
  expect(within(dialog).getByText('30.00 CNY')).toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: '确认提交' }));
  expect(
    await screen.findByRole('button', { name: '查看申请进度' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: '立即申请' }),
  ).not.toBeInTheDocument();
  expect(submit).toHaveBeenCalledExactlyOnceWith({});
});

it.each([
  [pendingStatus, '审批中'],
  [approvedStatus, '已批准'],
  [paidStatus, '已发放'],
])('当月已有 %s 申请时展示 %s 并关闭新建入口', async (status, label) => {
  list.mockImplementation(async (params) => ({
    success: true,
    data: params.status ? [] : [{ ...application, status }],
  }));
  renderCard();
  expect(
    await screen.findByRole('button', { name: '查看申请进度' }),
  ).toBeVisible();
  expect(screen.getByText(label)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: '立即申请' }),
  ).not.toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
});

it('显示驳回原因，重提使用原 ID、原版本与服务端重算金额', async () => {
  list.mockResolvedValue({
    success: true,
    data: [
      {
        ...application,
        applicationMonth: '2026-09',
        status: rejectedStatus,
        decisionReason: '请核对金额',
      },
    ],
  });
  preview.mockImplementation(async (params) => ({
    data: params.applicationId
      ? {
          ...previewData,
          coverageTo: '2026-08-31',
          totalCommissionAmount: '125.25',
        }
      : previewData,
  }));
  resubmit.mockResolvedValue({ success: true, data: { id: application.id } });
  renderCard();
  expect(await screen.findByText('驳回原因：请核对金额')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重新提交' }));
  const dialog = await screen.findByRole('dialog', {
    name: '确认重新提交提成申请',
  });
  expect(await within(dialog).findByText('125.25 CNY')).toBeVisible();
  expect(within(dialog).getByText('2026-09')).toBeVisible();
  expect(within(dialog).getByText('2026-08-31')).toBeVisible();
  expect(preview).toHaveBeenCalledWith({
    applicationId: application.id,
    expectedVersion: application.version,
  });
  fireEvent.click(within(dialog).getByRole('button', { name: '确认重新提交' }));
  await waitFor(() =>
    expect(resubmit).toHaveBeenCalledExactlyOnceWith({
      applicationId: application.id,
      expectedVersion: application.version,
    }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: '确认重新提交提成申请' }),
    ).not.toBeInTheDocument(),
  );
  expect(
    preview.mock.calls.filter(
      ([params]) => params.applicationId === application.id,
    ),
  ).toHaveLength(1);
});

it('未配置时显示岗位联系指引，无须加载金额', async () => {
  overview.mockResolvedValue({ data: { hasCommissionEligibility: false } });
  renderCard();
  expect(
    await screen.findByText('当前公司暂未为你配置岗位提成方案'),
  ).toBeVisible();
  expect(
    screen.getByText(/联系财务确认业务员、操作员或客服岗位配置/),
  ).toBeVisible();
  expect(preview).not.toHaveBeenCalled();
});

it('显示未来生效日及暂无可申原因，保留在途回款快捷入口', async () => {
  overview.mockResolvedValue({
    data: { hasCommissionEligibility: true, nextEffectiveDate: '2026-12-01' },
  });
  preview.mockResolvedValue({
    data: { ...previewData, totalCommissionAmount: '0', lines: [] },
  });
  renderCard();
  expect(
    await screen.findByText(/你的提成方案将于 2026-12-01 生效/),
  ).toBeVisible();
  expect(screen.getByText(/本月已核销或对冲的订单下月计入/)).toBeVisible();
  expect(screen.getByRole('button', { name: '查看在途回款' })).toBeVisible();
  expect(
    screen.queryByRole('button', { name: '立即申请' }),
  ).not.toBeInTheDocument();
});

it('净额为负时解释抵扣规则，并保留在途入口', async () => {
  preview.mockResolvedValue({
    data: { ...previewData, totalCommissionAmount: '-30' },
  });
  renderCard();
  expect(await screen.findByText(/当前净额为负/)).toBeVisible();
  expect(screen.getByRole('button', { name: '查看在途回款' })).toBeVisible();
  expect(
    screen.queryByRole('button', { name: '立即申请' }),
  ).not.toBeInTheDocument();
});
