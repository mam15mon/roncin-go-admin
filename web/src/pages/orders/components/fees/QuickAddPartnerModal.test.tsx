import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { App, ConfigProvider } from 'antd';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PartnerAssignmentRole, PartnerRoleType } from '@/enums.generated';
import {
  partnerServiceCreatePartner,
  partnerServiceListPartnerAssignmentOptions,
} from '@/services/roncin/partnerService';
import QuickAddPartnerModal from './QuickAddPartnerModal';

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: { currentUser: { currentOrganization: { id: 'company-1' } } },
  }),
}));

vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceCreatePartner: vi.fn(),
  partnerServiceListPartnerAssignmentOptions: vi.fn(),
}));

async function selectStaff() {
  for (const label of ['业务人员', '操作人员', '客服人员']) {
    fireEvent.mouseDown(screen.getByLabelText(label));
    fireEvent.click(
      await screen.findByText('张三', {
        selector:
          '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content',
      }),
    );
  }
}

describe('QuickAddPartnerModal', () => {
  beforeEach(() => {
    vi.mocked(partnerServiceCreatePartner).mockReset();
    vi.mocked(partnerServiceListPartnerAssignmentOptions)
      .mockReset()
      .mockResolvedValue({
        data: [{ userId: 'staff-1', displayName: '张三' }],
      });
  });

  it('以单选角色和默认散客创建伙伴并回填，不强制统一社会信用代码', async () => {
    vi.mocked(partnerServiceCreatePartner).mockResolvedValue({
      data: {
        id: 'partner-1',
        legalName: '费用测试单位',
        code: 'P00000001',
        isCasual: true,
      } as never,
    });
    const onSuccess = vi.fn();

    renderWithClient(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <App>
          <QuickAddPartnerModal open onCancel={vi.fn()} onSuccess={onSuccess} />
        </App>
      </ConfigProvider>,
    );

    fireEvent.change(screen.getByLabelText('单位全称'), {
      target: { value: '  费用测试单位  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并选用/ }));
    for (const label of ['业务人员', '操作人员', '客服人员']) {
      expect(await screen.findByText(`请选择${label}`)).toBeVisible();
    }
    expect(partnerServiceCreatePartner).not.toHaveBeenCalled();

    await selectStaff();
    fireEvent.click(screen.getByRole('button', { name: /保存并选用/ }));

    await waitFor(() =>
      expect(partnerServiceCreatePartner).toHaveBeenCalledWith({
        legalName: '费用测试单位',
        roles: [
          {
            type: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
            enabled: true,
          },
        ],
        isCasual: true,
        assignments: [
          PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_SALES,
          PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_OPERATOR,
          PartnerAssignmentRole.PARTNER_ASSIGNMENT_ROLE_CUSTOMER_SERVICE,
        ].map((role) => ({ role, userId: 'staff-1' })),
      }),
    );
    expect(onSuccess).toHaveBeenCalledWith({
      id: 'partner-1',
      name: '费用测试单位',
      code: 'P00000001',
      isCasual: true,
    });
  });

  it('支持 defaultRole 预选供应商且可取消单次合作', async () => {
    vi.mocked(partnerServiceCreatePartner).mockResolvedValue({
      data: {
        id: 'partner-2',
        legalName: '车队供应商',
        code: 'P00000002',
        isCasual: false,
      } as never,
    });
    const onSuccess = vi.fn();

    renderWithClient(
      <App>
        <QuickAddPartnerModal
          open
          defaultRole={PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER}
          onCancel={vi.fn()}
          onSuccess={onSuccess}
        />
      </App>,
    );

    fireEvent.change(screen.getByLabelText('单位全称'), {
      target: { value: '车队供应商' },
    });
    expect(screen.queryByLabelText('业务人员')).not.toBeInTheDocument();
    expect(partnerServiceListPartnerAssignmentOptions).not.toHaveBeenCalled();
    const checkbox = screen.getByLabelText('单次合作往来单位（散客）');
    expect(checkbox).toBeChecked();
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /保存并选用/ }));

    await waitFor(() =>
      expect(partnerServiceCreatePartner).toHaveBeenCalledWith({
        legalName: '车队供应商',
        roles: [
          {
            type: PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER,
            enabled: true,
          },
        ],
        isCasual: false,
      }),
    );
    expect(
      vi.mocked(partnerServiceCreatePartner).mock.calls[0][0],
    ).not.toHaveProperty('assignments');
  });

  it('切换到客户时加载三岗，切回供应商时移除三岗并保留单位全称', async () => {
    renderWithClient(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <App>
          <QuickAddPartnerModal
            open
            defaultRole={PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER}
            onCancel={vi.fn()}
            onSuccess={vi.fn()}
          />
        </App>
      </ConfigProvider>,
    );
    await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
    const name = screen.getByLabelText('单位全称');
    fireEvent.change(name, { target: { value: '切换角色单位' } });
    fireEvent.mouseDown(screen.getByLabelText('客商类型'));
    fireEvent.click(await screen.findByText('客户 (委托单位/收发通)'));
    for (const label of ['业务人员', '操作人员', '客服人员']) {
      expect(await screen.findByLabelText(label)).toBeVisible();
    }
    await selectStaff();
    fireEvent.mouseDown(screen.getByLabelText('客商类型'));
    fireEvent.click(await screen.findByText('供应商 (船东/车队/报关行/码头)'));
    await waitFor(() => {
      for (const label of ['业务人员', '操作人员', '客服人员']) {
        expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
      }
    });
    expect(name).toHaveValue('切换角色单位');
  });

  it('请求层已处理的失败不重复提示，保留输入后可重试成功', async () => {
    vi.mocked(partnerServiceCreatePartner)
      .mockResolvedValueOnce(undefined as never)
      .mockResolvedValueOnce({
        data: { id: 'partner-retry', legalName: '重试单位' },
      });
    const onSuccess = vi.fn();
    renderWithClient(
      <App>
        <QuickAddPartnerModal
          open
          defaultRole={PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER}
          onCancel={vi.fn()}
          onSuccess={onSuccess}
        />
      </App>,
    );
    fireEvent.change(screen.getByLabelText('单位全称'), {
      target: { value: '重试单位' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并选用/ }));
    await waitFor(() =>
      expect(partnerServiceCreatePartner).toHaveBeenCalledTimes(1),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /取\s*消/ }),
      ).not.toBeDisabled(),
    );
    expect(screen.getByLabelText('单位全称')).toHaveValue('重试单位');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(document.querySelector('.ant-message-notice')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /保存并选用/ }));
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'partner-retry' }),
      ),
    );
    expect(partnerServiceCreatePartner).toHaveBeenCalledTimes(2);
  });

  it('非空响应缺少结果时仍提示缺少伙伴 ID 并保留输入', async () => {
    vi.mocked(partnerServiceCreatePartner).mockResolvedValue({});
    const onSuccess = vi.fn();
    renderWithClient(
      <App>
        <QuickAddPartnerModal
          open
          defaultRole={PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER}
          onCancel={vi.fn()}
          onSuccess={onSuccess}
        />
      </App>,
    );
    fireEvent.change(screen.getByLabelText('单位全称'), {
      target: { value: '缺结果单位' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并选用/ }));
    expect(
      await screen.findByText('创建结果缺少伙伴 ID，请重试'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('单位全称')).toHaveValue('缺结果单位');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
