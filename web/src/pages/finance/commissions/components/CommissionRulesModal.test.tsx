import { renderWithClient as render } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import dayjs from 'dayjs';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const workspace = vi.hoisted(() => ({
  organizationId: 'org-a' as string | undefined,
  userId: 'user-1' as string | undefined,
  canOperate: true,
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
  useAccess: () => ({
    canReadFinanceCommissions: true,
    canConfigureFinanceCommissions: true,
    canManageFinanceCommissions: true,
    canOperateOrganization: (id?: string) =>
      workspace.canOperate && Boolean(id) && id === workspace.organizationId,
  }),
}));
const serviceMocks = vi.hoisted(() => ({
  createCommissionRule: vi.fn(),
  updateCommissionRule: vi.fn(),
  copyCommissionRule: vi.fn(),
  assignCommissionRuleEmployees: vi.fn(),
  removeCommissionRuleEmployees: vi.fn(),
  listCommissionRules: vi.fn(),
  listCommissionEmployees: vi.fn(),
}));

const modalState = vi.hoisted(() => ({
  forms: {} as Record<string, Record<string, any>>,
  table: undefined as Record<string, any> | undefined,
  sourceOrganizationId: 'org-a' as string | undefined,
}));

vi.mock('@ant-design/pro-components', () => ({
  ModalForm: (props: Record<string, any>) => {
    // 标题可能带 ⓘ 说明图标，取其中的文字部分作为表单键。
    const title: string =
      typeof props.title === 'string'
        ? props.title
        : (([] as unknown[])
            .concat(props.title?.props?.children ?? [])
            .find((child): child is string => typeof child === 'string') ?? '');
    if (props.formRef) {
      props.formRef.current = {
        getFieldValue: (field: string) =>
          field === 'organizationId' ? 'org-a' : undefined,
      };
    }
    modalState.forms[title] = props;
    return <div>{props.children}</div>;
  },
  ProFormDateRangePicker: () => null,
  ProFormDatePicker: () => null,
  ProFormDigit: () => null,
  ProFormSelect: () => null,
  ProFormSearchableSelect: () => null,
  ProFormSwitch: () => null,
  ProFormText: () => null,
  ProFormTextArea: () => null,
  ProTable: (props: Record<string, any>) => {
    modalState.table = props;
    const sample = {
      id: 'rule-source',
      name: '旧方案',
      organizationId: modalState.sourceOrganizationId,
      version: 3,
      assignments: [
        {
          id: 'assignment-1',
          employeeId: 'employee-1',
          employeeName: '张三',
          effectiveFrom: '2026-11-01',
          effectiveTo: '2026-11-30',
        },
      ],
    };
    return (
      <div>
        {/* 真实 ProTable 会按列 key 为每个单元格容器补 key；替身直接铺开 option
            列渲染结果时同样需要按列提供稳定 key，否则触发 React 缺 key 警告。 */}
        {(props.columns ?? [])
          .filter(
            (column: any) =>
              column.valueType === 'option' ||
              column.dataIndex === 'activeEmployeeCount',
          )
          .map((column: any) => (
            <div key={column.key ?? column.dataIndex ?? 'option'}>
              {column.render ? column.render(undefined, sample) : null}
            </div>
          ))}
      </div>
    );
  },
}));

vi.mock('@/components/ui', async () => ({
  HintTip: (await import('@/components/ui/hint-tip')).HintTip,
  ReasonButton: (await import('@/components/ui/hint-tip')).ReasonButton,
  GuardedModalForm: (await import('@/components/ui/GuardedModalForm'))
    .GuardedModalForm,
  ResponsiveProTable: (await import('@ant-design/pro-components')).ProTable,
  ResponsiveTable: (await import('antd')).Table,
  BusinessModal: (await import('@/components/ui/business-modal')).BusinessModal,
  MODAL_SIZE: { SM: 520, MD: 680, LG: 960, XL: 1200, FULL: '90vw' },
  ProFormSearchableSelect: () => null,
}));

vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceAssignCommissionRuleEmployees:
    serviceMocks.assignCommissionRuleEmployees,
  settlementServiceCopyCommissionRule: serviceMocks.copyCommissionRule,
  settlementServiceCreateCommissionRule: serviceMocks.createCommissionRule,
  settlementServiceListCommissionEmployees:
    serviceMocks.listCommissionEmployees,
  settlementServiceListCommissionRules: serviceMocks.listCommissionRules,
  settlementServiceRemoveCommissionRuleEmployees:
    serviceMocks.removeCommissionRuleEmployees,
  settlementServiceUpdateCommissionRule: serviceMocks.updateCommissionRule,
}));

import CommissionRulesModal from './CommissionRulesModal';

describe('提成方案抽屉', () => {
  beforeEach(() => {
    workspace.organizationId = 'org-a';
    workspace.userId = 'user-1';
    workspace.canOperate = true;
    modalState.forms = {};
    modalState.table = undefined;
    modalState.sourceOrganizationId = 'org-a';
    for (const mock of Object.values(serviceMocks)) {
      mock.mockReset();
    }
    serviceMocks.listCommissionEmployees.mockResolvedValue({
      data: [
        { id: 'employee-1', displayName: '张三' },
        { id: 'employee-2', displayName: '李四' },
      ],
      total: 2,
      page: 1,
      pageSize: 200,
    });
  });

  it('新建启用方案必须携带初始员工列表', async () => {
    render(
      <App>
        <CommissionRulesModal open onClose={vi.fn()} canManage />
      </App>,
    );
    await screen.findByText('适用员工');

    const createForm = modalState.forms.新建提成方案;
    expect(createForm).toBeTruthy();

    // 启用方案缺少员工时不发起请求；提交走表单异步回调，包进 act 收敛消息与状态更新。
    await act(async () => {
      await createForm.onFinish({
        name: '销售方案',
        personnelRole: 'SALES',
        calculationBasis: 'REALIZED_PROFIT',
        ratePercent: 10,
        enabled: true,
        employeeIds: [],
      });
    });
    expect(serviceMocks.createCommissionRule).not.toHaveBeenCalled();

    await act(async () => {
      await createForm.onFinish({
        name: '销售方案',
        personnelRole: 'SALES',
        calculationBasis: 'REALIZED_PROFIT',
        ratePercent: 10,
        enabled: true,
        employeeIds: ['employee-1', 'employee-2'],
      });
    });
    await waitFor(() =>
      expect(serviceMocks.createCommissionRule).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-a',
          rule: expect.objectContaining({
            name: '销售方案',
            personnelRole: 'SALES',
            employeeIds: ['employee-1', 'employee-2'],
          }),
        }),
      ),
    );
  });

  it('关闭员工表单取消在途候选，重开后不接收旧请求结果', async () => {
    let oldSignal: AbortSignal | undefined;
    let resolveOld: ((response: unknown) => void) | undefined;
    serviceMocks.listCommissionEmployees.mockImplementationOnce(
      (_params, options) => {
        oldSignal = options.signal;
        expect(options.skipErrorHandler).toBe(true);
        return new Promise((resolve) => {
          resolveOld = resolve;
        });
      },
    );
    const view = render(
      <App>
        <CommissionRulesModal open onClose={vi.fn()} canManage />
      </App>,
    );
    fireEvent.click(screen.getByText('编辑'));
    await waitFor(() => expect(oldSignal).toBeDefined());
    await act(async () => {
      modalState.forms.编辑提成方案.modalProps.onCancel();
    });
    expect(oldSignal?.aborted).toBe(true);
    fireEvent.click(screen.getByText('编辑'));
    await waitFor(() =>
      expect(serviceMocks.listCommissionEmployees).toHaveBeenCalledTimes(2),
    );
    await act(async () => {
      resolveOld?.({ data: [{ id: 'old-employee', displayName: '迟到员工' }] });
    });
    const candidates = view.queryClient
      .getQueriesData<{ value: string }[]>({
        queryKey: ['finance', 'commission-rule-employees'],
      })
      .flatMap(([, options]) => options ?? []);
    expect(candidates.some((option) => option.value === 'employee-1')).toBe(
      true,
    );
    expect(candidates.some((option) => option.value === 'old-employee')).toBe(
      false,
    );
  });

  it('名单只展示一次纯日期有效区间', async () => {
    render(
      <App>
        <CommissionRulesModal open onClose={vi.fn()} canManage />
      </App>,
    );
    fireEvent.click(screen.getByText('0 人'));
    expect(
      await screen.findByText('2026-11-01 ~ 2026-11-30'),
    ).toBeInTheDocument();
    expect(screen.queryByText('记录时间')).not.toBeInTheDocument();
    expect(screen.queryByText(/00:00:00/)).not.toBeInTheDocument();
  });

  it('复制为新方案提交新起始日与员工列表', async () => {
    render(
      <App>
        <CommissionRulesModal open onClose={vi.fn()} canManage />
      </App>,
    );
    await screen.findByText('适用员工');

    fireEvent.click(screen.getByText('复制为新方案'));
    await waitFor(() => expect(modalState.forms.复制为新方案).toBeTruthy());
    const copyForm = modalState.forms.复制为新方案;

    // 提交走表单异步回调，包进 act 收敛消息与状态更新。
    await act(async () => {
      await copyForm.onFinish({
        name: '旧方案-新方案',
        personnelRole: 'SALES',
        calculationBasis: 'REALIZED_PROFIT',
        ratePercent: 12,
        effectiveFrom: dayjs('2026-09-20'),
        employeeIds: ['employee-1'],
      });
    });
    await waitFor(() =>
      expect(serviceMocks.copyCommissionRule).toHaveBeenCalledWith(
        { id: 'rule-source' },
        expect.objectContaining({
          id: 'rule-source',
          name: '旧方案-新方案',
          personnelRole: 'SALES',
          effectiveFrom: '2026-09-20',
          employeeIds: ['employee-1'],
        }),
      ),
    );
  });

  it('复制表单缺少生效起始日或员工时不提交', async () => {
    render(
      <App>
        <CommissionRulesModal open onClose={vi.fn()} canManage />
      </App>,
    );
    await screen.findByText('适用员工');

    fireEvent.click(screen.getByText('复制为新方案'));
    await waitFor(() => expect(modalState.forms.复制为新方案).toBeTruthy());
    const copyForm = modalState.forms.复制为新方案;
    // 缺起始日/缺员工均不提交；提交走表单异步回调，包进 act 收敛消息与状态更新。
    await act(async () => {
      await copyForm.onFinish({
        name: '旧方案-新方案',
        personnelRole: 'SALES',
        calculationBasis: 'REALIZED_PROFIT',
        ratePercent: 12,
        employeeIds: ['employee-1'],
      });
    });
    await act(async () => {
      await copyForm.onFinish({
        name: '旧方案-新方案',
        personnelRole: 'SALES',
        calculationBasis: 'REALIZED_PROFIT',
        ratePercent: 12,
        effectiveFrom: dayjs('2026-09-20'),
        employeeIds: [],
      });
    });
    expect(serviceMocks.copyCommissionRule).not.toHaveBeenCalled();
  });

  it('方案列表与复制员工候选固定当前公司，旧表单公司不改变新建目标', async () => {
    serviceMocks.listCommissionRules.mockResolvedValue({ data: [], total: 0 });
    serviceMocks.createCommissionRule.mockResolvedValue({
      data: { id: 'new-rule' },
    });
    render(
      <App>
        <CommissionRulesModal open onClose={vi.fn()} canManage />
      </App>,
    );
    await act(async () => {
      await modalState.table?.request({
        current: 2,
        pageSize: 40,
        organizationId: 'org-b',
      });
    });
    expect(serviceMocks.listCommissionRules).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-a',
        page: 2,
        pageSize: 40,
      }),
    );
    fireEvent.click(screen.getByText('复制为新方案'));
    await waitFor(() =>
      expect(serviceMocks.listCommissionEmployees).toHaveBeenCalledWith(
        {
          page: 1,
          pageSize: 200,
          organizationId: 'org-a',
        },
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          skipErrorHandler: true,
        }),
      ),
    );
    await act(async () => {
      expect(
        await modalState.forms.新建提成方案.onFinish({
          organizationId: 'org-b',
          name: '当前公司方案',
          personnelRole: 'SALES',
          calculationBasis: 'REALIZED_PROFIT',
          ratePercent: 10,
          enabled: false,
        }),
      ).toBe(true);
    });
    expect(serviceMocks.createCommissionRule).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-a' }),
    );
  });

  it.each([undefined, 'org-b'])(
    '来源方案公司为%s时拒绝编辑和复制，不加载外公司员工',
    async (sourceOrganizationId) => {
      modalState.sourceOrganizationId = sourceOrganizationId;
      render(
        <App>
          <CommissionRulesModal open onClose={vi.fn()} canManage />
        </App>,
      );
      fireEvent.click(screen.getByText('复制为新方案'));
      fireEvent.click(screen.getByText('编辑'));
      expect(
        await screen.findAllByText('只能操作当前公司工作区的提成方案'),
      ).toHaveLength(2);
      expect(modalState.forms.复制为新方案.open).toBe(false);
      expect(modalState.forms.新建提成方案.open).toBe(false);
      expect(serviceMocks.listCommissionEmployees).not.toHaveBeenCalled();
      expect(serviceMocks.copyCommissionRule).not.toHaveBeenCalled();
      expect(serviceMocks.updateCommissionRule).not.toHaveBeenCalled();
    },
  );

  it.each(['missing-user', 'missing-company', 'non-company'])(
    '%s 不查询方案或允许提交',
    async (scenario) => {
      if (scenario === 'missing-user') workspace.userId = undefined;
      if (scenario === 'missing-company') workspace.organizationId = undefined;
      if (scenario === 'non-company') workspace.canOperate = false;
      render(
        <App>
          <CommissionRulesModal open onClose={vi.fn()} canManage />
        </App>,
      );
      await act(async () => {
        expect(
          await modalState.table?.request({ current: 1, pageSize: 20 }),
        ).toMatchObject({ success: false });
        expect(
          await modalState.forms.新建提成方案.onFinish({
            name: '无效提交',
            personnelRole: 'SALES',
            calculationBasis: 'REALIZED_PROFIT',
            ratePercent: 10,
            enabled: false,
          }),
        ).toBe(false);
      });
      expect(serviceMocks.listCommissionRules).not.toHaveBeenCalled();
      expect(serviceMocks.listCommissionEmployees).not.toHaveBeenCalled();
      expect(serviceMocks.createCommissionRule).not.toHaveBeenCalled();
    },
  );
});
