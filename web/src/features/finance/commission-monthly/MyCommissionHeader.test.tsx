import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthOrganizationKind } from '@/enums.generated';
import * as services from '@/services/roncin/workbenchService';
import { rejectedStatus } from './applicationDisplay';
import { MyCommissionHeader } from './MyCommissionHeader';

vi.mock('@/services/roncin/workbenchService', () => ({
  workbenchServiceGetWorkbenchOverview: vi.fn(),
  workbenchServiceListMyCommissionApplications: vi.fn(),
}));

const list = vi.mocked(services.workbenchServiceListMyCommissionApplications);
const company = AuthOrganizationKind.ORGANIZATION_KIND_COMPANY;
const system = AuthOrganizationKind.ORGANIZATION_KIND_SYSTEM;

function Fixture() {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <div ref={setSlot} />
      <h1>海运出口订单</h1>
      <MyCommissionHeader slot={slot} />
    </>
  );
}

function renderHeader(
  kind: typeof company | typeof system = company,
  canAccessPlatform = true,
) {
  return renderWithApp(<Fixture />, {
    motion: false,
    user: {
      id: 'employee',
      currentOrganization: { id: 'org', kind },
      permissionCapabilities: canAccessPlatform
        ? [{ key: 'system.platform.access', dataScope: 'organization' }]
        : [],
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue({ success: true });
  vi.mocked(services.workbenchServiceGetWorkbenchOverview).mockResolvedValue({
    success: true,
    data: { hasCommissionEligibility: false },
  });
});

it('订单页顶栏直达本人面板，无方案也能看说明', async () => {
  renderHeader();
  fireEvent.click(await screen.findByRole('button', { name: '我的提成' }));
  const modal = await screen.findByRole('dialog', { name: '我的提成' });
  expect(
    await within(modal).findByText('当前公司暂未为你配置岗位提成方案'),
  ).toBeVisible();
  expect(screen.getByText('海运出口订单')).toBeInTheDocument();
});

it('本人存在驳回申请时入口有红点，并说明原因', async () => {
  list.mockResolvedValue({ success: true, total: '1' });
  renderHeader();
  const button = await screen.findByRole('button', {
    name: '我的提成，有已驳回申请',
  });
  expect(
    button.parentElement?.querySelector('.ant-badge-dot'),
  ).toBeInTheDocument();
  expect(list).toHaveBeenCalledWith({
    page: 1,
    pageSize: 1,
    status: rejectedStatus,
  });
});

it.each([
  [company, false],
  [system, true],
] as const)(
  '缺少公司身份或平台权限时无入口和请求 (%s, %s)',
  (kind, platformAccess) => {
    renderHeader(kind, platformAccess);
    expect(
      screen.queryByRole('button', { name: /我的提成/ }),
    ).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  },
);
