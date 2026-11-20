import { renderWithClient as render } from '@root/tests/queryClientTestUtils';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomSettingsPanel } from './CustomSettingsPanel';

const workspace = vi.hoisted(() => ({
  userId: 'user' as string | undefined,
  organizationId: 'org-headquarter' as string | undefined,
  company: true,
}));
vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: {
        id: workspace.userId,
        currentOrganization: { id: workspace.organizationId },
      },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({ canOperateOrganization: () => workspace.company }),
}));

const mockGetCreditLimitControlPolicy = vi.fn();
const mockUpdateCreditLimitControlPolicy = vi.fn();

vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceGetCreditLimitControlPolicy: () =>
    mockGetCreditLimitControlPolicy(),
  settlementServiceUpdateCreditLimitControlPolicy: (
    body: API.UpdateCreditLimitControlPolicyRequest,
  ) => mockUpdateCreditLimitControlPolicy(body),
}));

function renderPanel() {
  return render(
    <App>
      <CustomSettingsPanel />
    </App>,
  );
}

describe('CustomSettingsPanel', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    workspace.userId = 'user';
    workspace.organizationId = 'org-headquarter';
    workspace.company = true;
    mockGetCreditLimitControlPolicy.mockResolvedValue({
      success: true,
      canUpdate: true,
      data: {
        organizationId: 'org-headquarter',
        allowSelectionWhenCreditExceeded: true,
        version: '3',
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('仅渲染信用额度管控策略，默认展示仅提醒模式', async () => {
    renderPanel();

    expect(screen.getByText('往来单位信用额度管控策略')).toBeInTheDocument();
    expect(
      screen.getByText('往来户超信用额度后是否可以选择'),
    ).toBeInTheDocument();
    expect(screen.queryByText('账单费用修改策略')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: '账单费用修改开关' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    expect(await screen.findByText('仅提醒模式')).toBeInTheDocument();
    const creditSwitch = screen.getByRole('switch', {
      name: '信用额度管控开关',
    });
    expect(creditSwitch).toBeEnabled();
    expect(creditSwitch).toBeChecked();
  });

  it('关闭信用额度管控开关进入直接干预模式并提交 expectedVersion', async () => {
    mockUpdateCreditLimitControlPolicy.mockResolvedValueOnce({
      success: true,
      data: {
        organizationId: 'org-headquarter',
        allowSelectionWhenCreditExceeded: false,
        version: '4',
        updatedAt: '2026-09-12T10:00:00Z',
        updatedBy: 'admin',
      },
    });
    renderPanel();
    await screen.findByText('仅提醒模式');

    fireEvent.click(screen.getByRole('switch', { name: '信用额度管控开关' }));

    await waitFor(() => {
      expect(mockUpdateCreditLimitControlPolicy).toHaveBeenCalledWith({
        allowSelectionWhenCreditExceeded: false,
        expectedVersion: '3',
      });
    });
    expect(await screen.findByText('直接干预模式')).toBeInTheDocument();
  });

  it('服务端省略 canUpdate 的零值时禁用信用策略', async () => {
    mockGetCreditLimitControlPolicy.mockResolvedValueOnce({
      data: {
        organizationId: 'org-headquarter',
        allowSelectionWhenCreditExceeded: true,
        version: '3',
      },
    });
    renderPanel();
    await screen.findByText('仅提醒模式');

    const creditSwitch = screen.getByRole('switch', {
      name: '信用额度管控开关',
    });
    expect(creditSwitch).toBeDisabled();
    fireEvent.click(creditSwitch);
    expect(mockUpdateCreditLimitControlPolicy).not.toHaveBeenCalled();
  });

  it('服务端省略允许选择的零值时展示直接干预模式', async () => {
    mockGetCreditLimitControlPolicy.mockResolvedValueOnce({
      success: true,
      canUpdate: true,
      data: { organizationId: 'org-headquarter', version: '3' },
    });
    renderPanel();

    expect(await screen.findByText('直接干预模式')).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: '信用额度管控开关' }),
    ).not.toBeChecked();
  });

  it.each([
    { updatedByName: '张三', expectedOperator: '张三' },
    { updatedByName: undefined, expectedOperator: 'user-operator' },
  ])(
    '最近修改操作人展示 $expectedOperator',
    async ({ updatedByName, expectedOperator }) => {
      mockGetCreditLimitControlPolicy.mockResolvedValueOnce({
        success: true,
        canUpdate: true,
        data: {
          organizationId: 'org-headquarter',
          allowSelectionWhenCreditExceeded: true,
          version: '3',
          updatedAt: '2026-09-15T05:59:47Z',
          updatedBy: 'user-operator',
          updatedByName,
        },
      });
      renderPanel();

      expect(
        await screen.findByText(new RegExp(`（操作人：${expectedOperator}）`)),
      ).toBeInTheDocument();
    },
  );

  it.each(['missing-user', 'missing-company', 'non-company'])(
    '%s 不加载公司策略',
    async (scenario) => {
      if (scenario === 'missing-user') workspace.userId = undefined;
      if (scenario === 'missing-company') workspace.organizationId = undefined;
      if (scenario === 'non-company') workspace.company = false;
      renderPanel();

      expect(mockGetCreditLimitControlPolicy).not.toHaveBeenCalled();
      expect(
        screen.getByRole('switch', { name: '信用额度管控开关' }),
      ).toBeDisabled();
    },
  );
});
