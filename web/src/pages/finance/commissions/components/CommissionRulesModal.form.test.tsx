import type { ProFormInstance } from '@ant-design/pro-components';
import { renderWithApp } from '@root/tests/renderWithApp';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ConfigProvider } from 'antd';
import dayjs from 'dayjs';
import type { RefObject } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import * as services from '@/services/roncin/settlementService';
import CommissionRuleFormModal from './CommissionRuleFormModal';
import CommissionRulesModal from './CommissionRulesModal';

const workspace = vi.hoisted(() => ({
  organizationId: 'org-a' as string | undefined,
  userId: 'user-1' as string | undefined,
  canOperate: true,
}));
vi.mock('@/app/AppProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/AppProvider')>()),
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
  useAccess: () => ({
    canReadFinanceCommissions: true,
    canConfigureFinanceCommissions: true,
    canManageFinanceCommissions: true,
    canOperateOrganization: (id?: string) =>
      workspace.canOperate && Boolean(id) && id === workspace.organizationId,
  }),
}));
const state = vi.hoisted(() => ({
  formRef: undefined as RefObject<ProFormInstance | undefined> | undefined,
  reload: vi.fn(),
  realTable: false,
}));
vi.mock('./CommissionRuleFormModal', async (importOriginal) => {
  const { default: Actual } =
    await importOriginal<typeof import('./CommissionRuleFormModal')>();
  return {
    default: (props: React.ComponentProps<typeof Actual>) => {
      state.formRef = props.formRef;
      return <Actual {...props} />;
    },
  };
});
vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui')>();
  return {
    ...actual,
    ResponsiveProTable: (props: any) => {
      if (state.realTable) return <actual.ResponsiveProTable {...props} />;
      props.actionRef.current = { reload: state.reload };
      return <div>{props.toolBarRender?.()}</div>;
    },
  };
});
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListCommissionRules: vi.fn(),
  settlementServiceListCommissionEmployees: vi.fn(),
  settlementServiceCreateCommissionRule: vi.fn(),
  settlementServiceUpdateCommissionRule: vi.fn(),
  settlementServiceCopyCommissionRule: vi.fn(),
  settlementServiceAssignCommissionRuleEmployees: vi.fn(),
  settlementServiceRemoveCommissionRuleEmployees: vi.fn(),
}));

beforeEach(() => {
  workspace.organizationId = 'org-a';
  workspace.userId = 'user-1';
  workspace.canOperate = true;
  state.realTable = false;
  vi.clearAllMocks();
  vi.mocked(
    services.settlementServiceListCommissionEmployees,
  ).mockResolvedValue({ data: [{ id: 'employee-1', displayName: '张冠楠' }] });
  vi.mocked(services.settlementServiceCreateCommissionRule).mockResolvedValue({
    data: { id: 'rule-1' },
  });
});

it.each([
  ['省略', {}, false],
  ['显式停用', { enabled: false }, false],
  ['显式启用', { enabled: true }, true],
] as const)(
  '编辑 %s 启用字段的方案只改说明时保留启用状态',
  async (_case, wire, enabled) => {
    state.realTable = true;
    vi.mocked(services.settlementServiceListCommissionRules).mockResolvedValue({
      data: [
        {
          id: 'rule-1',
          organizationId: 'org-a',
          version: '3',
          name: '已有方案',
          personnelRole: 'SALES',
          calculationBasis: 'REALIZED_PROFIT',
          ratePercent: '10',
          ...wire,
        },
      ],
      total: '1',
    });
    vi.mocked(services.settlementServiceUpdateCommissionRule).mockResolvedValue(
      {
        data: { id: 'rule-1' },
      },
    );
    renderWithApp(<CommissionRulesModal open onClose={vi.fn()} canManage />);
    fireEvent.click(await screen.findByText('编辑', { exact: true }));
    const title = await screen.findByText('编辑提成方案');
    const dialog = title.closest('[role="dialog"]') as HTMLElement;
    const editorName = within(dialog).getByLabelText('方案名称');
    const editorRole = within(dialog).getByLabelText('提成人员身份');
    for (const [control, field] of [
      [editorName, 'name'],
      [editorRole, 'personnelRole'],
    ] as const) {
      expect(control.id).not.toBe(field);
      expect(document.getElementById(field)).toBeInTheDocument();
      expect(document.querySelectorAll(`[id="${control.id}"]`)).toHaveLength(1);
      expect(
        dialog.querySelector(`label[for="${control.id}"]`),
      ).toBeInTheDocument();
    }
    expect(within(dialog).getByRole('switch')).toHaveAttribute(
      'aria-checked',
      String(enabled),
    );
    fireEvent.change(within(dialog).getByLabelText('方案说明'), {
      target: { value: '只更改说明' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /确\s*定/ }));
    await waitFor(() =>
      expect(
        services.settlementServiceUpdateCommissionRule,
      ).toHaveBeenCalledWith(
        { id: 'rule-1' },
        {
          id: 'rule-1',
          expectedVersion: '3',
          rule: expect.objectContaining({ enabled, note: '只更改说明' }),
        },
      ),
    );
  },
);

async function openForm(personnelRole?: 'SALES' | 'OPERATOR') {
  renderWithApp(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <CommissionRulesModal open onClose={vi.fn()} canManage />
    </ConfigProvider>,
  );
  fireEvent.click(await screen.findByText('新建方案'));
  const title = await screen.findByText('新建提成方案');
  const dialog = title.closest('[role="dialog"]') as HTMLElement;
  await waitFor(() => expect(dialog).toBeVisible());
  await waitFor(() => expect(state.formRef?.current).toBeTruthy());
  await act(async () =>
    state.formRef?.current?.setFieldsValue({
      organizationId: 'ignored-form-company',
      name: 'CODEX测试方案1108',
      ...(personnelRole ? { personnelRole } : {}),
      calculationBasis: 'REALIZED_PROFIT',
      ratePercent: 10,
      employeeIds: ['employee-1'],
      enabled: true,
    }),
  );
  return dialog;
}

it('新建方案的人员身份为空，必选后方可提交操作员方案', async () => {
  const dialog = await openForm();
  const submit = within(dialog).getByRole('button', { name: '确 定' });
  expect(
    within(dialog).getByText('请选择提成人员身份（业务员 / 操作员 / 客服）'),
  ).toBeVisible();
  expect(
    state.formRef?.current?.getFieldValue('personnelRole'),
  ).toBeUndefined();
  await act(async () =>
    state.formRef?.current?.setFieldsValue({ enabled: false }),
  );
  fireEvent.click(submit);
  expect(await within(dialog).findByText('请选择人员身份')).toBeVisible();
  expect(services.settlementServiceCreateCommissionRule).not.toHaveBeenCalled();
  await act(async () =>
    state.formRef?.current?.setFieldsValue({ personnelRole: 'OPERATOR' }),
  );
  fireEvent.click(submit);
  await waitFor(() =>
    expect(services.settlementServiceCreateCommissionRule).toHaveBeenCalledWith(
      {
        organizationId: 'org-a',
        rule: expect.objectContaining({ personnelRole: 'OPERATOR' }),
      },
    ),
  );
});

it('真实 ProForm 提交有限日期并刷新成功列表', async () => {
  const dialog = await openForm('SALES');
  const start = dayjs().startOf('day');
  const end = start.add(10, 'day');
  await act(async () =>
    state.formRef?.current?.setFieldsValue({ effectiveRange: [start, end] }),
  );
  fireEvent.click(within(dialog).getByRole('button', { name: '确 定' }));
  await waitFor(() =>
    expect(
      services.settlementServiceCreateCommissionRule,
    ).toHaveBeenCalledOnce(),
  );
  expect(services.settlementServiceCreateCommissionRule).toHaveBeenCalledWith({
    organizationId: 'org-a',
    rule: expect.objectContaining({
      name: 'CODEX测试方案1108',
      personnelRole: 'SALES',
      calculationBasis: 'REALIZED_PROFIT',
      ratePercent: '10',
      employeeIds: ['employee-1'],
      effectiveFrom: start.format('YYYY-MM-DD'),
      effectiveTo: end.format('YYYY-MM-DD'),
    }),
  });
  expect(await screen.findByText('提成方案已创建')).toBeVisible();
  expect(state.reload).toHaveBeenCalledOnce();
});

it('启用方案缺日期和过去日期在真实表单拦截，停用草稿可无日期提交', async () => {
  const dialog = await openForm('SALES');
  const submit = within(dialog).getByRole('button', { name: '确 定' });
  fireEvent.click(submit);
  expect(await screen.findByText('启用方案请选择生效起始日')).toBeVisible();
  expect(services.settlementServiceCreateCommissionRule).not.toHaveBeenCalled();
  await act(async () =>
    state.formRef?.current?.setFieldsValue({
      effectiveRange: [dayjs().subtract(1, 'day'), dayjs().add(1, 'day')],
    }),
  );
  fireEvent.click(submit);
  expect(
    await screen.findByText('新启用方案的起始日必须是当天或未来日期'),
  ).toBeVisible();
  expect(services.settlementServiceCreateCommissionRule).not.toHaveBeenCalled();
  await act(async () =>
    state.formRef?.current?.setFieldsValue({
      enabled: false,
      effectiveRange: undefined,
    }),
  );
  fireEvent.click(submit);
  await waitFor(() =>
    expect(
      services.settlementServiceCreateCommissionRule,
    ).toHaveBeenCalledOnce(),
  );
});

it('请求失败保留完整日期和输入且不刷新列表', async () => {
  vi.mocked(services.settlementServiceCreateCommissionRule).mockResolvedValue(
    undefined as any,
  );
  const dialog = await openForm('SALES');
  const start = dayjs().startOf('day');
  await act(async () =>
    state.formRef?.current?.setFieldsValue({
      effectiveRange: [start, start.add(1, 'day')],
    }),
  );
  fireEvent.click(within(dialog).getByRole('button', { name: '确 定' }));
  await waitFor(() =>
    expect(
      services.settlementServiceCreateCommissionRule,
    ).toHaveBeenCalledOnce(),
  );
  expect(dialog).toBeVisible();
  expect(state.formRef?.current?.getFieldValue('name')).toBe(
    'CODEX测试方案1108',
  );
  expect(
    state.formRef?.current
      ?.getFieldValue('effectiveRange')[0]
      .format('YYYY-MM-DD'),
  ).toBe(start.format('YYYY-MM-DD'));
  expect(state.reload).not.toHaveBeenCalled();
});

it('已生效有限区间编辑保留真实 Dayjs 提交且不触发新建日期限制', async () => {
  const ref: RefObject<ProFormInstance | undefined> = { current: undefined };
  const start = dayjs().subtract(5, 'day');
  const end = dayjs().add(10, 'day');
  const onFinish = vi.fn().mockResolvedValue(true);
  renderWithApp(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <CommissionRuleFormModal
        open
        editingRule={{
          id: 'existing',
          name: '已有方案',
          personnelRole: 'SALES',
          calculationBasis: 'REALIZED_PROFIT',
          ratePercent: '10',
          enabled: true,
          effectiveFrom: start.format('YYYY-MM-DD'),
          effectiveTo: end.format('YYYY-MM-DD'),
        }}
        formRef={ref}
        employeeOptions={[]}
        searchEmployees={vi.fn()}
        onEmployeeSelectionChange={vi.fn()}
        onCancel={vi.fn()}
        onFinish={onFinish}
      />
    </ConfigProvider>,
  );
  const title = await screen.findByText('编辑提成方案');
  const dialog = title.closest('[role="dialog"]') as HTMLElement;
  await waitFor(() => expect(dialog).toBeVisible());
  fireEvent.click(within(dialog).getByRole('button', { name: '确 定' }));
  await waitFor(() => expect(onFinish).toHaveBeenCalledOnce());
  const values = onFinish.mock.calls[0][0];
  expect(
    values.effectiveRange.map((date: dayjs.Dayjs) => date.format('YYYY-MM-DD')),
  ).toEqual([start.format('YYYY-MM-DD'), end.format('YYYY-MM-DD')]);
});
