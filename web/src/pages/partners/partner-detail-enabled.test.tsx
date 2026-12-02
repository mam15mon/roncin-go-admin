import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { App, ConfigProvider } from 'antd';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { isTabDirty } from '@/components/layout/tabCloseGuard';
import { PartnerAssignmentRole, PartnerRoleType } from '@/enums.generated';
import { history } from '@/router/history';
import { masterDataServiceListAdministrativeRegions } from '@/services/roncin/masterDataService';
import {
  partnerServiceCreatePartner,
  partnerServiceGetPartner,
  partnerServiceListPartnerAssignmentOptions,
  partnerServiceUpdatePartner,
} from '@/services/roncin/partnerService';
import PartnerDetailPage from './partner-detail';

const state = vi.hoisted(() => ({
  id: 'create',
  pathname: '/partners/customers/create',
}));
const ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '22222222-2222-4222-8222-222222222222';
const customerStaffAssignments = [
  PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_OPERATOR,
  PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_SALES,
  PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_CUSTOMER_SERVICE,
].map((role) => ({ role, userId: STAFF_ID }));
const casualPartnerViews = [
  {
    view: 'suppliers',
    title: '供应商',
    role: PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER,
    legalNameLabel: '公司抬头',
  },
  {
    view: 'foreign-agents',
    title: '国外代理',
    role: PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT,
    legalNameLabel: '公司抬头 (英文)',
  },
];
vi.mock('react-router', async (load) => ({
  ...(await load<typeof import('react-router')>()),
  useParams: () => ({ id: state.id }),
  useLocation: () => ({ pathname: state.pathname, search: '' }),
  useSearchParams: () => [new URLSearchParams()],
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock('@/components/layout/useRouteLeaveGuard', () => ({
  useRouteLeaveGuard: vi.fn(),
}));
vi.mock('@/router/history', () => ({
  history: { push: vi.fn(), replace: vi.fn() },
}));
vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: { currentOrganization: { baseCurrency: 'CNY' } },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canOperateBusiness: true,
    canOperateOrganization: () => true,
    canCreatePartners: true,
    canUpdatePartners: true,
    canManagePartners: false,
  }),
}));
vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceGetPartner: vi.fn(),
  partnerServiceCreatePartner: vi.fn(),
  partnerServiceUpdatePartner: vi.fn(),
  partnerServiceListPartnerAssignmentOptions: vi
    .fn()
    .mockResolvedValue({ data: [] }),
  partnerServiceListPartnerSettlementRules: vi.fn(),
}));
vi.mock('@/services/roncin/adminService', () => ({
  adminServiceListUsers: vi.fn().mockResolvedValue({ data: [] }),
}));
vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListCurrencies: vi.fn().mockResolvedValue({ success: true }),
  masterDataServiceListAdministrativeRegions: vi
    .fn()
    .mockResolvedValue({ success: true }),
}));
vi.mock('./components/ContactsSection', () => ({
  default: (p: { onChange: (v: { name: string }[]) => void }) => (
    <button type="button" onClick={() => p.onChange([{ name: '联系人' }])}>
      添加联系人
    </button>
  ),
}));
vi.mock('./components/SettlementSection', () => ({ default: () => null }));
vi.mock('./components/AccountsSection', () => ({ default: () => null }));
vi.mock('./components/ContractsSection', () => ({ default: () => null }));
vi.mock('./components/LogsSection', () => ({ default: () => null }));
vi.mock('./components/PartnerAnchorNav', () => ({ default: () => null }));
vi.mock('./components/PresetsSection', () => ({ default: () => null }));
vi.mock('./components/RemarkSection', () => ({ default: () => null }));

function renderPage(edit = false, view = 'customers') {
  state.id = edit ? ID : 'create';
  state.pathname = `/partners/${view}/${state.id}`;
  return renderWithClient(
    <ConfigProvider theme={{ token: { motion: false } }} virtual={false}>
      <App>
        <PartnerDetailPage />
      </App>
    </ConfigProvider>,
  );
}
async function save(title = '客户') {
  const [button] = screen.getAllByRole('button', {
    name: new RegExp(`保存${title}档案`),
  });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
beforeEach(() => {
  vi.clearAllMocks();
  state.id = 'create';
  state.pathname = '/partners/customers/create';
  vi.mocked(partnerServiceGetPartner)
    .mockReset()
    .mockResolvedValue({
      data: { id: ID, legalName: '原名称', organizationId: 'org' },
    });
  vi.mocked(partnerServiceListPartnerAssignmentOptions).mockResolvedValue({
    data: [],
  });
  vi.mocked(partnerServiceCreatePartner).mockReset();
  vi.mocked(partnerServiceUpdatePartner).mockReset();
});
it.each([undefined, false, true])(
  '客商 enabled=%s 编辑保存不改变启停',
  async (enabled) => {
    vi.mocked(partnerServiceGetPartner).mockResolvedValue({
      data: {
        id: ID,
        legalName: '状态回归',
        organizationId: 'org',
        assignments: customerStaffAssignments,
        ...(enabled === undefined ? {} : { enabled }),
      },
    });
    vi.mocked(partnerServiceUpdatePartner).mockResolvedValue({
      data: { id: ID },
    });
    renderPage(true);
    await waitFor(() =>
      expect(screen.getByLabelText('公司抬头')).toHaveValue('状态回归'),
    );
    fireEvent.change(screen.getByLabelText('公司抬头'), {
      target: { value: '只修改名称' },
    });
    await save();
    await waitFor(() =>
      expect(partnerServiceUpdatePartner).toHaveBeenCalledWith(
        { id: ID },
        expect.objectContaining({
          legalName: '只修改名称',
        }),
      ),
    );
    expect(
      vi.mocked(partnerServiceUpdatePartner).mock.calls[0][1],
    ).not.toHaveProperty('enabled');
  },
);

it.each(casualPartnerViews)(
  '新建$title时打开单次合作并提交对应角色',
  async ({ view, title, role, legalNameLabel }) => {
    vi.mocked(partnerServiceCreatePartner).mockResolvedValue({
      data: { id: ID },
    });
    renderPage(false, view);

    fireEvent.change(screen.getByLabelText(legalNameLabel), {
      target: { value: 'Pacific Logistics' },
    });
    const casualSwitch = screen.getByRole('switch', {
      name: '单次合作 (散客)',
    });
    expect(casualSwitch).not.toBeChecked();
    fireEvent.click(casualSwitch);
    expect(casualSwitch).toBeChecked();
    await save(title);

    await waitFor(() =>
      expect(history.push).toHaveBeenCalledWith(`/partners/${view}/${ID}`),
    );
    expect(partnerServiceCreatePartner).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        legalName: 'Pacific Logistics',
        isCasual: true,
        roles: [expect.objectContaining({ type: role, enabled: true })],
      }),
    );
  },
);

it.each(casualPartnerViews)(
  '编辑单次合作$title时关闭开关并提交转正',
  async ({ view, title, role }) => {
    vi.mocked(partnerServiceGetPartner).mockResolvedValue({
      data: {
        id: ID,
        legalName: 'Pacific Logistics',
        isCasual: true,
        roles: [{ type: role, enabled: true }],
      },
    });
    vi.mocked(partnerServiceUpdatePartner).mockResolvedValue({
      data: { id: ID },
    });
    renderPage(true, view);

    const headerTag = await screen.findByText('单次合作', {
      selector: '.roncin-page-header-tags .ant-tag',
    });
    expect(headerTag).toBeVisible();
    expect(
      screen.getByText(title, { selector: '.roncin-page-header-tags *' }),
    ).toBeVisible();
    const casualSwitch = screen.getByRole('switch', {
      name: '单次合作 (散客)',
    });
    expect(casualSwitch).toBeChecked();
    fireEvent.click(casualSwitch);
    expect(casualSwitch).not.toBeChecked();
    await save(title);

    await waitFor(() =>
      expect(history.push).toHaveBeenCalledWith(`/partners/${view}`),
    );
    expect(partnerServiceUpdatePartner).toHaveBeenCalledExactlyOnceWith(
      { id: ID },
      expect.objectContaining({ id: ID, isCasual: false }),
    );
  },
);

it('从国外代理入口编辑兼客户档案时保留同人三岗、合并重复联系人并省略未展示的资料', async () => {
  const contact = {
    role: PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_INTERNAL_CONTACT,
    userId: STAFF_ID,
  };
  vi.mocked(partnerServiceGetPartner).mockResolvedValue({
    data: {
      id: ID,
      code: 'MULTI',
      organizationId: 'org',
      legalName: '原公司抬头',
      isCasual: true,
      unifiedSocialCreditCode: '91310000MA1FL7A21Q',
      registeredAddress: '国内注册地址',
      roles: [
        { type: 1, enabled: true },
        { type: 2, enabled: true },
        { type: 3, enabled: true },
      ],
      assignments: [...customerStaffAssignments, contact],
      profile: {
        nameEn: 'Original',
        addressEn: 'Original address',
        customerTypes: [2],
      },
    },
  });
  vi.mocked(partnerServiceListPartnerAssignmentOptions).mockResolvedValue({
    data: [{ userId: STAFF_ID, displayName: '张三' }],
  });
  vi.mocked(partnerServiceUpdatePartner).mockResolvedValue({
    data: { id: ID },
  });
  renderPage(true, 'foreign-agents');
  const name = await screen.findByLabelText('公司抬头 (英文)');
  await waitFor(() => expect(name).toHaveValue('原公司抬头'));
  for (const label of ['操作人员', '业务人员', '客服人员']) {
    expect(screen.getByRole('combobox', { name: label })).toBeRequired();
  }
  const secondContact = screen.getByRole('combobox', { name: '关联人员2' });
  expect(isTabDirty('/partners/foreign-agents')).toBe(false);
  fireEvent.mouseDown(secondContact);
  fireEvent.click(await screen.findByRole('option', { name: '张三' }));
  expect(isTabDirty('/partners/foreign-agents')).toBe(true);
  fireEvent.change(name, { target: { value: 'Updated' } });
  await save('国外代理');
  await waitFor(() =>
    expect(partnerServiceUpdatePartner).toHaveBeenCalledOnce(),
  );
  const payload = JSON.parse(
    JSON.stringify(vi.mocked(partnerServiceUpdatePartner).mock.calls[0][1]),
  );
  expect(payload).toMatchObject({
    legalName: 'Updated',
    isCasual: true,
    assignments: [...customerStaffAssignments, contact],
  });
  for (const field of [
    'unifiedSocialCreditCode',
    'registeredAddress',
    'enabled',
    'roles',
  ]) {
    expect(payload).not.toHaveProperty(field);
  }
  for (const field of ['nameEn', 'domesticAddress', 'customerTypes']) {
    expect(payload.profile).not.toHaveProperty(field);
  }
  expect(masterDataServiceListAdministrativeRegions).not.toHaveBeenCalled();
});

it('回显天津直辖区后重新选择和平区，将区县编码保存为 districtCode', async () => {
  const provinceCode = '120000000000';
  const districtCode = '120101000000';
  vi.mocked(masterDataServiceListAdministrativeRegions).mockResolvedValueOnce({
    data: [
      { code: provinceCode, name: '天津市', level: 1, enabled: true },
      {
        code: districtCode,
        name: '和平区',
        level: 3,
        parentCode: provinceCode,
        enabled: true,
      },
      {
        code: '120102000000',
        name: '河东区',
        level: 3,
        parentCode: provinceCode,
        enabled: true,
      },
    ],
  });
  vi.mocked(partnerServiceGetPartner).mockResolvedValue({
    data: {
      id: ID,
      legalName: '天津客户',
      assignments: customerStaffAssignments,
      profile: { provinceCode, districtCode: '120102000000' },
    },
  });
  vi.mocked(partnerServiceUpdatePartner).mockResolvedValue({
    data: { id: ID },
  });

  renderPage(true);
  const currentAddress = await screen.findByText('天津市 / 河东区');
  expect(currentAddress).toBeVisible();
  fireEvent.mouseDown(currentAddress);
  fireEvent.click(await screen.findByText('和平区'));
  expect(await screen.findByText('天津市 / 和平区')).toBeVisible();
  await save();

  expect(masterDataServiceListAdministrativeRegions).toHaveBeenCalledTimes(1);
  expect(masterDataServiceListAdministrativeRegions).toHaveBeenCalledWith(
    {},
    { signal: expect.any(AbortSignal), skipErrorHandler: true },
  );
  await waitFor(() =>
    expect(partnerServiceUpdatePartner).toHaveBeenCalledWith(
      { id: ID },
      expect.objectContaining({
        profile: expect.objectContaining({
          domesticAddress: expect.objectContaining({
            provinceCode,
            cityCode: '',
            districtCode,
          }),
        }),
      }),
    ),
  );
});
