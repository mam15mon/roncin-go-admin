import { renderWithApp } from '@root/tests/renderWithApp';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ConfigProvider, Form } from 'antd';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInitialState } from '@/app/AppProvider';
import { AuthOrganizationKind, PartnerAssignmentRole } from '@/enums.generated';
import {
  partnerServiceCreatePartner,
  partnerServiceListPartnerAssignmentOptions,
} from '@/services/roncin/partnerService';
import { CustomerRequiredStaffFields } from './CustomerRequiredStaffFields';
import { PartnerQuickCreateSelect } from './PartnerQuickCreateSelect';

vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceCreatePartner: vi.fn(),
  partnerServiceListPartnerAssignmentOptions: vi.fn(),
}));

const user: API.CurrentUser = {
  id: 'operator',
  currentOrganization: {
    id: 'company',
    kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
  },
  permissionCapabilities: [
    { key: 'business.partner.create', dataScope: 'organization' },
  ],
};

function Host({ disabled = false, blocked = false } = {}) {
  const [value, setValue] = useState('');
  return (
    <ConfigProvider theme={{ token: { motion: false } }}>
      <Form disabled={disabled}>
        <PartnerQuickCreateSelect
          aria-label="结算单位"
          sessionIdentity="policy"
          value={value}
          onChange={setValue}
          resolveCreatedOption={async () => ({
            value: 'partner',
            label: '新增结算单位',
            creditExceeded: true,
          })}
          isOptionDisabled={(option) =>
            blocked && option.creditExceeded === true
          }
        />
      </Form>
    </ConfigProvider>
  );
}

async function openCreate() {
  fireEvent.mouseDown(screen.getByLabelText('结算单位'));
  fireEvent.click(await screen.findByText('快捷新增往来单位'));
  const input = await screen.findByLabelText('单位全称');
  fireEvent.change(input, { target: { value: '新增结算单位' } });
  const dialog = input.closest('[role="dialog"]') as HTMLElement;
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(partnerServiceCreatePartner).mockResolvedValue({
    success: true,
    data: { id: 'partner', legalName: '新增结算单位' },
  } as never);
  vi.mocked(partnerServiceListPartnerAssignmentOptions).mockResolvedValue({
    data: [{ userId: 'staff-1', displayName: '张三' }],
  });
});
afterEach(() => vi.useRealTimers());

describe('快捷创建的动态权限与候选策略', () => {
  it('父表单冻结后关闭创建会话，恢复编辑不会自动重新打开', async () => {
    const view = renderWithApp(<Host />, { user });
    await openCreate();
    view.rerender(<Host disabled />);
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    view.rerender(<Host />);
    await act(async () => {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(partnerServiceCreatePartner).not.toHaveBeenCalled();
  });

  it('信用策略迟到后，新建的本地候选同步禁选', async () => {
    const view = renderWithApp(<Host />, { user });
    const dialog = await openCreate();
    for (const label of ['业务人员', '操作人员', '客服人员']) {
      fireEvent.mouseDown(dialog.getByLabelText(label));
      fireEvent.click(
        await screen.findByText('张三', {
          selector:
            '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content',
        }),
      );
    }
    fireEvent.click(dialog.getByRole('button', { name: '保存并选用' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(
      vi.mocked(partnerServiceCreatePartner).mock.calls[0][0].assignments,
    ).toEqual(
      [
        PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_SALES,
        PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_OPERATOR,
        PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_CUSTOMER_SERVICE,
      ].map((role) => ({ role, userId: 'staff-1' })),
    );
    view.rerender(<Host blocked />);
    fireEvent.mouseDown(screen.getByLabelText('结算单位'));
    await waitFor(() => {
      const option = screen
        .getAllByText('新增结算单位')
        .find((element) => element.closest('[aria-disabled="true"]'));
      expect(option).toBeDefined();
    });
  });

  it('人员请求失败时可重试，缺任何一岗都不提交客户档案', async () => {
    vi.mocked(partnerServiceListPartnerAssignmentOptions).mockRejectedValueOnce(
      new Error('网络异常'),
    );
    renderWithApp(<Host />, { user });
    const dialog = await openCreate();
    expect(await dialog.findByText('人员候选加载失败')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: /重\s*试/ }));
    await waitFor(() =>
      expect(dialog.queryByText('人员候选加载失败')).not.toBeInTheDocument(),
    );
    expect(partnerServiceListPartnerAssignmentOptions).toHaveBeenCalledTimes(2);
    expect(partnerServiceListPartnerAssignmentOptions).toHaveBeenLastCalledWith(
      {
        skipErrorHandler: true,
      },
    );

    fireEvent.mouseDown(dialog.getByLabelText('业务人员'));
    fireEvent.click(await screen.findByText('张三'));
    fireEvent.click(dialog.getByRole('button', { name: '保存并选用' }));
    expect(await dialog.findByText('请选择操作人员')).toBeVisible();
    expect(await dialog.findByText('请选择客服人员')).toBeVisible();
    expect(partnerServiceCreatePartner).not.toHaveBeenCalled();
  });

  it('切换公司后等待新候选期间不显示旧公司人员', async () => {
    let finishRequest!: (
      response: API.ListPartnerAssignmentOptionsResponse,
    ) => void;
    vi.mocked(partnerServiceListPartnerAssignmentOptions)
      .mockResolvedValueOnce({
        data: [{ userId: 'staff-1', displayName: '原公司人员' }],
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRequest = resolve;
          }),
      );
    function StaffForm() {
      const { setInitialState } = useInitialState();
      return (
        <Form>
          <button
            type="button"
            onClick={() =>
              setInitialState({
                currentUser: {
                  ...user,
                  currentOrganization: {
                    id: 'company-2',
                    kind: AuthOrganizationKind.ORGANIZATION_KIND_COMPANY,
                  },
                },
              })
            }
          >
            切换公司
          </button>
          <CustomerRequiredStaffFields />
        </Form>
      );
    }
    renderWithApp(<StaffForm />, { user, motion: false });
    const staff = screen.getByLabelText('业务人员');
    fireEvent.mouseDown(staff);
    expect(await screen.findByText('原公司人员')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '切换公司' }));
    await waitFor(() =>
      expect(partnerServiceListPartnerAssignmentOptions).toHaveBeenCalledTimes(
        2,
      ),
    );
    expect(screen.queryByText('原公司人员')).not.toBeInTheDocument();

    await act(async () =>
      finishRequest({
        data: [{ userId: 'staff-2', displayName: '新公司人员' }],
      }),
    );
    expect(await screen.findByText('新公司人员')).toBeVisible();
  });

  it('远程关键词去首尾空白并防抖，连续输入只请求最终词', async () => {
    const request = vi.fn().mockResolvedValue([]);
    renderWithApp(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <PartnerQuickCreateSelect
          aria-label="结算单位"
          sessionIdentity="search"
          request={request}
        />
      </ConfigProvider>,
      { user },
    );
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText('结算单位'), {
      target: { value: '  新' },
    });
    fireEvent.change(screen.getByLabelText('结算单位'), {
      target: { value: '  新公司  ' },
    });
    await act(async () => vi.advanceTimersByTime(299));
    expect(request).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTime(1));
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith('新公司', expect.any(AbortSignal));
  });
});
