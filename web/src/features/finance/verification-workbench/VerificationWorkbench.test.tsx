import { renderWithClient } from '@root/tests/queryClientTestUtils';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAnyDirtyTabKey } from '@/components/layout/tabCloseGuard';

const serviceMocks = vi.hoisted(() => ({
  createVerification: vi.fn(),
  organizationId: 'organization-a' as string | undefined,
  baseCurrency: undefined as string | undefined,
  canOperate: true,
  listFinanceOrganizationOptions: vi.fn(),
  listFinanceSettlementPartyOptions: vi.fn(),
  candidateFixture: vi.fn(),
  listCashflowCandidates: vi.fn(),
  listBillCandidates: vi.fn(),
  getCreditLimitControlPolicy: vi.fn(),
}));

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: {
        id: 'user',
        currentOrganization: {
          id: serviceMocks.organizationId,
          baseCurrency: serviceMocks.baseCurrency,
        },
      },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canCreateFinanceVerifications: serviceMocks.canOperate,
    canCreateFinanceCashflows: serviceMocks.canOperate,
    canUpdateFinanceCashflows: serviceMocks.canOperate,
    canOperateOrganization: (id?: string) =>
      serviceMocks.canOperate &&
      Boolean(id) &&
      id === serviceMocks.organizationId,
  }),
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceCreateVerification: serviceMocks.createVerification,
  settlementServiceListFinanceOrganizationOptions:
    serviceMocks.listFinanceOrganizationOptions,
  settlementServiceListFinanceSettlementPartyOptions:
    serviceMocks.listFinanceSettlementPartyOptions,
  settlementServiceListVerificationCashflowCandidates:
    serviceMocks.listCashflowCandidates,
  settlementServiceListVerificationBillCandidates:
    serviceMocks.listBillCandidates,
  // 默认仅提醒模式（超额后仍允许选择），不触发超额禁用；干预模式用例单独覆写。
  settlementServiceGetCreditLimitControlPolicy:
    serviceMocks.getCreditLimitControlPolicy,
}));

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui')>();
  const React = await import('react');
  const { Table } = await import('antd');
  return {
    ...actual,
    ResponsiveProTable: (props: any) => {
      const [data, setData] = React.useState<any[]>([]);
      React.useEffect(() => {
        let active = true;
        void props.request({ current: 1, pageSize: 20 }).then((result: any) => {
          if (active) setData(result.data);
        });
        return () => {
          active = false;
        };
      }, [props.request]);
      return React.createElement(Table, {
        ...props,
        dataSource: data,
        rowSelection: {
          ...props.rowSelection,
          onChange: (keys: string[]) =>
            props.rowSelection.onChange(
              keys,
              data.filter((row: any) => keys.includes(row.id)),
            ),
        },
      });
    },
  };
});

vi.mock('antd', async () => {
  const React = await import('react');
  const passthrough = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children);
  const message = {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  };
  const App = Object.assign(passthrough, {
    useApp: () => ({ message }),
  });
  const Select = ({
    options = [],
    value,
    onChange,
    disabled,
    'aria-label': ariaLabel,
  }: any) =>
    React.createElement(
      'select',
      {
        'aria-label': ariaLabel,
        value: value ?? '',
        disabled,
        onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
          onChange?.(event.target.value),
      },
      React.createElement('option', { value: '' }),
      ...options.map(
        (option: { label: string; value: string; disabled?: boolean }) =>
          React.createElement(
            'option',
            {
              key: option.value,
              value: option.value,
              disabled: option.disabled,
            },
            option.label,
          ),
      ),
    );
  const Table = ({ dataSource = [], columns = [], rowSelection }: any) =>
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        ...dataSource.map((record: Record<string, unknown>, index: number) =>
          React.createElement(
            'tr',
            { key: String(record.id ?? index) },
            rowSelection
              ? React.createElement(
                  'td',
                  null,
                  React.createElement('input', {
                    type: 'checkbox',
                    checked: rowSelection.selectedRowKeys.includes(record.id),
                    onChange: () => {
                      const selected = new Set(rowSelection.selectedRowKeys);
                      if (selected.has(record.id)) selected.delete(record.id);
                      else selected.add(record.id);
                      rowSelection.onChange([...selected]);
                    },
                  }),
                )
              : null,
            ...columns.map((column: any) =>
              React.createElement(
                'td',
                { key: column.dataIndex ?? column.title },
                column.render
                  ? column.render(record[column.dataIndex], record, index)
                  : String(record[column.dataIndex] ?? ''),
              ),
            ),
          ),
        ),
      ),
    );
  const Input = ({ suffix: _suffix, ...props }: any) =>
    React.createElement('input', props);
  Input.TextArea = (props: any) => React.createElement('textarea', props);
  return {
    Alert: ({ title, message: alertMessage, children }: any) =>
      React.createElement('div', { role: 'alert' }, title ?? alertMessage ?? children),
    App,
    Button: ({
      children,
      icon: _icon,
      loading: _loading,
      type: _type,
      ...props
    }: any) => React.createElement('button', props, children),
    Card: ({ children, extra }: any) =>
      React.createElement(React.Fragment, null, extra, children),
    Col: passthrough,
    ConfigProvider: Object.assign(passthrough, {
      useConfig: () => ({ componentDisabled: false }),
    }),
    DatePicker: (props: any) => React.createElement('input', props),
    Descriptions: passthrough,
    Empty: ({ description }: { description?: React.ReactNode }) =>
      React.createElement('div', null, description),
    Input,
    Modal: ({
      children,
      footer,
      open,
    }: {
      children?: React.ReactNode;
      footer?: React.ReactNode;
      open?: boolean;
    }) =>
      open ? React.createElement(React.Fragment, null, children, footer) : null,
    Row: passthrough,
    Select,
    Space: passthrough,
    Table,
    Tag: passthrough,
    Tooltip: passthrough,
    Typography: { Text: passthrough },
    // 统一列设置浮层内容在组件渲染期即会取用以下导出（浮层关闭时不实际展示）。
    Checkbox: ({ children, checked, onChange }: any) =>
      React.createElement(
        'label',
        null,
        React.createElement('input', { type: 'checkbox', checked, onChange }),
        children,
      ),
    Radio: Object.assign(passthrough, { Group: passthrough }),
    Tabs: () => null,
    Popover: () => null,
  };
});

vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListCurrencies: vi.fn().mockResolvedValue({
    success: true,
    data: [
      { code: 'CNY', name: '人民币', enabled: true },
      { code: 'USD', name: '美元', enabled: true },
    ],
  }),
}));

import VerificationWorkbench from './VerificationWorkbench';

describe('核销创建工作台组织候选', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/finance/verifications');
    serviceMocks.organizationId = 'organization-a';
    serviceMocks.baseCurrency = undefined;
    serviceMocks.canOperate = true;
    serviceMocks.createVerification.mockReset();
    serviceMocks.listFinanceOrganizationOptions.mockReset();
    serviceMocks.listFinanceSettlementPartyOptions.mockReset();
    serviceMocks.candidateFixture.mockReset();
    serviceMocks.listCashflowCandidates.mockReset();
    serviceMocks.listBillCandidates.mockReset();
    serviceMocks.listCashflowCandidates.mockImplementation(async (params) => {
      const fixture = await serviceMocks.candidateFixture(params);
      const data = fixture?.data?.cashflows ?? [];
      return fixture && { success: fixture.success, data, total: data.length };
    });
    serviceMocks.listBillCandidates.mockImplementation(async (params) => {
      const fixture = await serviceMocks.candidateFixture(params);
      const data = fixture?.data?.bills ?? [];
      return fixture && { success: fixture.success, data, total: data.length };
    });
    serviceMocks.getCreditLimitControlPolicy.mockReset();
    // 默认「超额后允许选择」为 true：true 会正常序列化，仅提醒模式生效。
    serviceMocks.getCreditLimitControlPolicy.mockResolvedValue({
      success: true,
      data: { allowSelectionWhenCreditExceeded: true },
    });
    serviceMocks.listFinanceOrganizationOptions.mockResolvedValue({
      data: [
        { id: 'organization-a', code: 'A', name: '公司 A' },
        { id: 'organization-b', code: 'B', name: '公司 B' },
      ],
    });
    serviceMocks.listFinanceSettlementPartyOptions.mockImplementation(
      ({ organizationId }) =>
        Promise.resolve({
          data: [
            {
              id: `party-${organizationId}`,
              code: 'PARTY',
              name: `结算单位 ${organizationId}`,
            },
          ],
        }),
    );
    serviceMocks.candidateFixture.mockResolvedValue({
      data: {
        cashflows: [
          {
            id: 'cashflow-a',
            flowNo: 'FLOW-A',
            unverifiedAmount: '10',
            organizationId: 'organization-a',
          },
        ],
        bills: [
          {
            id: 'bill-a',
            billNo: 'BILL-A',
            unverifiedAmount: '10',
            organizationId: 'organization-a',
          },
        ],
      },
    });
    serviceMocks.createVerification.mockResolvedValue({
      data: { id: 'verification-new' },
    });
  });

  const selectOrganizationAndParty = async (organizationName: string) => {
    await waitFor(() =>
      expect(
        serviceMocks.listFinanceSettlementPartyOptions,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId:
            organizationName === '公司 A' ? 'organization-a' : 'organization-b',
          purpose: 9,
        }),
      ),
    );
    await screen.findByRole('option', {
      name: `结算单位 ${organizationName === '公司 A' ? 'organization-a' : 'organization-b'} (PARTY)`,
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('结算单位'), {
        target: {
          value: `party-${organizationName === '公司 A' ? 'organization-a' : 'organization-b'}`,
        },
      });
      await Promise.resolve();
    });
  };

  it('默认当前公司及其本位币请求候选并能自动分配提交', async () => {
    serviceMocks.baseCurrency = 'USD';
    const onCreated = vi.fn();
    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={vi.fn()} onCreated={onCreated} />
      </App>,
    );

    expect(serviceMocks.listFinanceOrganizationOptions).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('所属公司')).not.toBeInTheDocument();

    await selectOrganizationAndParty('公司 A');

    await waitFor(() =>
      expect(serviceMocks.candidateFixture).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'organization-a',
          direction: 'RECEIVABLE',
          settlementPartyId: 'party-organization-a',
          currency: 'USD',
        }),
      ),
    );
    expect(screen.getByLabelText('核销币种')).toHaveValue('USD');
    expect(await screen.findByText('FLOW-A')).toBeInTheDocument();
    expect(screen.getByText('BILL-A')).toBeInTheDocument();

    expect(getAnyDirtyTabKey()).toBeUndefined();
    const cashflowRow = screen.getByText('FLOW-A').closest('tr');
    const billRow = screen.getByText('BILL-A').closest('tr');
    if (!cashflowRow || !billRow) throw new Error('候选表格行不存在');
    fireEvent.click(within(cashflowRow).getByRole('checkbox'));
    fireEvent.click(within(billRow).getByRole('checkbox'));
    await waitFor(() => {
      expect(within(cashflowRow).getByRole('checkbox')).toBeChecked();
      expect(within(billRow).getByRole('checkbox')).toBeChecked();
    });
    expect(getAnyDirtyTabKey()).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
    expect(getAnyDirtyTabKey()).toBe('/finance/verifications');
    fireEvent.change(screen.getByLabelText('第 1 行核销金额'), {
      target: { value: '9' },
    });
    fireEvent.change(screen.getByLabelText('第 1 行核销金额'), {
      target: { value: '10.00000000' },
    });
    expect(getAnyDirtyTabKey()).toBe('/finance/verifications');
    expect(await screen.findByLabelText('第 1 行核销金额')).toHaveValue(
      '10.00000000',
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(serviceMocks.createVerification).toHaveBeenCalledWith(
        expect.objectContaining({
          allocations: [
            {
              cashflowId: 'cashflow-a',
              billId: 'bill-a',
              amount: '10.00000000',
            },
          ],
        }),
      ),
    );
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(getAnyDirtyTabKey()).toBeUndefined();
    fireEvent.change(screen.getByLabelText('第 1 行核销金额'), {
      target: { value: '9' },
    });
    expect(getAnyDirtyTabKey()).toBe('/finance/verifications');
  });

  it('切换工作区重建后只请求新公司结算单位并清空选择', async () => {
    const view = renderWithClient(
      <App>
        <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
      </App>,
    );
    await selectOrganizationAndParty('公司 A');
    expect(await screen.findByText('FLOW-A')).toBeInTheDocument();
    view.unmount();
    serviceMocks.organizationId = 'organization-b';
    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
      </App>,
    );
    expect(screen.queryByText('FLOW-A')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        serviceMocks.listFinanceSettlementPartyOptions,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({
          organizationId: 'organization-b',
          purpose: 9,
        }),
      ),
    );
  });

  it.each([undefined, 'system'])(
    '身份%s不在公司工作区时不请求经营候选',
    async (id) => {
      serviceMocks.organizationId = id;
      serviceMocks.canOperate = false;
      renderWithClient(
        <App>
          <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
        </App>,
      );
      expect(
        serviceMocks.listFinanceSettlementPartyOptions,
      ).not.toHaveBeenCalled();
      expect(serviceMocks.candidateFixture).not.toHaveBeenCalled();
      expect(serviceMocks.createVerification).not.toHaveBeenCalled();
    },
  );

  it('直接干预模式下超额客户置灰禁用，仅提醒模式可选', async () => {
    // 服务端省略 false 布尔：直接以「缺省 = 干预模式」覆写策略响应。
    let resolvePolicy: ((response: unknown) => void) | undefined;
    serviceMocks.getCreditLimitControlPolicy.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePolicy = resolve;
        }),
    );
    serviceMocks.listFinanceSettlementPartyOptions.mockImplementation(
      ({ organizationId }) =>
        Promise.resolve({
          data: [
            {
              id: `party-${organizationId}`,
              code: 'PARTY',
              name: `结算单位 ${organizationId}`,
            },
            {
              id: 'party-exceeded',
              code: 'EXCEED',
              name: '超额客户',
              creditExceeded: true,
            },
          ],
        }),
    );

    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
      </App>,
    );
    await selectOrganizationAndParty('公司 A');

    const exceededOption = await screen.findByRole('option', {
      name: '超额客户 (EXCEED)',
    });
    expect(exceededOption).toBeEnabled();
    await act(async () => resolvePolicy?.({ success: true, data: {} }));
    // 直接干预模式：策略迟到仍更新超额候选禁用，label 保持纯净文本。
    await waitFor(() => expect(exceededOption).toBeDisabled());
    const normalOption = screen.getByRole('option', {
      name: '结算单位 organization-a (PARTY)',
    });
    expect(normalOption).toBeEnabled();
  });
  it.each(['cashflows', 'bills'])(
    '候选混入外公司%s时拒绝核销分配和提交',
    async (source) => {
      serviceMocks.candidateFixture.mockResolvedValue({
        data: {
          cashflows: [
            {
              id: 'cashflow-a',
              flowNo: 'FLOW-A',
              unverifiedAmount: '10',
              organizationId:
                source === 'cashflows' ? 'foreign' : 'organization-a',
            },
          ],
          bills: [
            {
              id: 'bill-a',
              billNo: 'BILL-A',
              unverifiedAmount: '10',
              organizationId: source === 'bills' ? 'foreign' : 'organization-a',
            },
          ],
        },
      });
      renderWithClient(
        <App>
          <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
        </App>,
      );
      await selectOrganizationAndParty('公司 A');
      const cashflowRow = (await screen.findByText('FLOW-A')).closest('tr');
      const billRow = screen.getByText('BILL-A').closest('tr');
      if (!cashflowRow || !billRow) throw new Error('候选行不存在');
      fireEvent.click(within(cashflowRow).getByRole('checkbox'));
      fireEvent.click(within(billRow).getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
      expect(
        screen.queryByLabelText('第 1 行核销金额'),
      ).not.toBeInTheDocument();
      expect(serviceMocks.createVerification).not.toHaveBeenCalled();
    },
  );

  it('纯 state 备注输入会保护，关闭后清理', async () => {
    const view = renderWithClient(
      <App>
        <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
      </App>,
    );
    expect(getAnyDirtyTabKey()).toBeUndefined();
    fireEvent.change(screen.getByLabelText('核销备注'), {
      target: { value: '待保存备注' },
    });
    expect(getAnyDirtyTabKey()).toBe('/finance/verifications');
    view.unmount();
    expect(getAnyDirtyTabKey()).toBeUndefined();
  });
  it('补录差额只在最终核销提交且失败重试沿用同一意图键', async () => {
    serviceMocks.candidateFixture.mockResolvedValue({
      data: {
        cashflows: [
          {
            id: 'cashflow-a',
            flowNo: 'FLOW-A',
            unverifiedAmount: '600',
            organizationId: 'organization-a',
          },
        ],
        bills: [
          {
            id: 'bill-a',
            billNo: 'BILL-A',
            unverifiedAmount: '1000',
            organizationId: 'organization-a',
          },
        ],
      },
    });
    serviceMocks.createVerification
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ data: { id: 'verification-new' } });
    const onClose = vi.fn();
    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={onClose} onCreated={vi.fn()} />
      </App>,
    );
    await selectOrganizationAndParty('公司 A');
    const cashRow = (await screen.findByText('FLOW-A')).closest('tr');
    const billRow = screen.getByText('BILL-A').closest('tr');
    if (!cashRow || !billRow) throw new Error('候选行不存在');
    fireEvent.click(within(cashRow).getByRole('checkbox'));
    fireEvent.click(within(billRow).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('checkbox', { name: /补录差额收付款/ }));
    fireEvent.click(screen.getByRole('button', { name: '按已选余额填写差额' }));
    fireEvent.change(screen.getByLabelText('差额我方账户'), {
      target: { value: '差额账户' },
    });
    fireEvent.change(screen.getByLabelText('差额结算汇率'), {
      target: { value: '7.12345' },
    });
    fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
    expect(screen.getByRole('button', { name: /提交核销/ })).toBeDisabled();
    expect(
      screen.getByText('差额结算汇率必须大于 0 且最多 4 位小数'),
    ).toBeInTheDocument();
    expect(serviceMocks.createVerification).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('差额结算汇率'), {
      target: { value: '7.1234' },
    });
    expect(screen.getByRole('button', { name: /提交核销/ })).toBeEnabled();
    expect(serviceMocks.createVerification).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
    await waitFor(() =>
      expect(serviceMocks.createVerification).toHaveBeenCalledTimes(1),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('差额我方账户')).toHaveValue('差额账户');
    expect(screen.getByLabelText('差额结算汇率')).toHaveValue('7.1234');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /提交核销/ })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
    await waitFor(() =>
      expect(serviceMocks.createVerification).toHaveBeenCalledTimes(2),
    );
    const [first] = serviceMocks.createVerification.mock.calls[0];
    const [second] = serviceMocks.createVerification.mock.calls[1];
    expect(first.idempotencyKey).toBe(second.idempotencyKey);
    expect(first.shortfallCashflow).toEqual(
      expect.objectContaining({
        amount: '400',
        exchangeRate: '7.1234',
        organizationId: 'organization-a',
        ourAccount: '差额账户',
      }),
    );
    expect(first.allocations).toEqual([
      { cashflowId: 'cashflow-a', billId: 'bill-a', amount: '600.00000000' },
      { cashflowId: '', billId: 'bill-a', amount: '400.00000000' },
    ]);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('取消差额输入不会创建流水或核销', async () => {
    const onClose = vi.fn();
    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={onClose} onCreated={vi.fn()} />
      </App>,
    );
    await selectOrganizationAndParty('公司 A');
    fireEvent.click(screen.getByRole('checkbox', { name: /补录差额收付款/ }));
    fireEvent.change(screen.getByLabelText('差额金额'), {
      target: { value: '400' },
    });
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(serviceMocks.createVerification).not.toHaveBeenCalled();
  });
  it('提交后继续修改分配时旧成功不关闭或清空新输入', async () => {
    let resolveWrite: ((response: unknown) => void) | undefined;
    serviceMocks.createVerification.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveWrite = resolve;
        }),
    );
    const onClose = vi.fn();
    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={onClose} onCreated={vi.fn()} />
      </App>,
    );
    await selectOrganizationAndParty('公司 A');
    const cashRow = (await screen.findByText('FLOW-A')).closest('tr');
    const billRow = screen.getByText('BILL-A').closest('tr');
    if (!cashRow || !billRow) throw new Error('候选行不存在');
    fireEvent.click(within(cashRow).getByRole('checkbox'));
    fireEvent.click(within(billRow).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
    await waitFor(() =>
      expect(serviceMocks.createVerification).toHaveBeenCalledOnce(),
    );
    fireEvent.change(screen.getByLabelText('第 1 行核销金额'), {
      target: { value: '9' },
    });
    await act(async () => resolveWrite?.({ data: { id: 'verification-old' } }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('第 1 行核销金额')).toHaveValue('9');
    expect(getAnyDirtyTabKey()).toBe('/finance/verifications');
  });

  it.each(['新增资金', '移除资金', '移除账单', '全清并生成空分配'])(
    '提交后%s时旧成功不关闭新选择',
    async (change) => {
      let resolveWrite: ((response: unknown) => void) | undefined;
      serviceMocks.createVerification.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveWrite = resolve;
          }),
      );
      serviceMocks.candidateFixture.mockResolvedValue({
        data: {
          cashflows: [
            {
              id: 'cashflow-a',
              flowNo: 'FLOW-A',
              unverifiedAmount: '10',
              organizationId: 'organization-a',
            },
            {
              id: 'cashflow-b',
              flowNo: 'FLOW-B',
              unverifiedAmount: '10',
              organizationId: 'organization-a',
            },
          ],
          bills: [
            {
              id: 'bill-a',
              billNo: 'BILL-A',
              unverifiedAmount: '20',
              organizationId: 'organization-a',
            },
          ],
        },
      });
      const onClose = vi.fn();
      const onCreated = vi.fn();
      renderWithClient(
        <App>
          <VerificationWorkbench open onClose={onClose} onCreated={onCreated} />
        </App>,
      );
      await selectOrganizationAndParty('公司 A');
      const cashRow = (await screen.findByText('FLOW-A')).closest('tr');
      const otherCashRow = screen.getByText('FLOW-B').closest('tr');
      const billRow = screen.getByText('BILL-A').closest('tr');
      if (!cashRow || !otherCashRow || !billRow)
        throw new Error('候选行不存在');
      fireEvent.click(within(cashRow).getByRole('checkbox'));
      fireEvent.click(within(billRow).getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
      fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
      await waitFor(() =>
        expect(serviceMocks.createVerification).toHaveBeenCalledOnce(),
      );
      if (change === '新增资金') {
        fireEvent.click(within(otherCashRow).getByRole('checkbox'));
      } else if (change === '移除资金') {
        fireEvent.click(within(cashRow).getByRole('checkbox'));
      } else {
        fireEvent.click(within(billRow).getByRole('checkbox'));
        if (change === '全清并生成空分配') {
          fireEvent.click(within(cashRow).getByRole('checkbox'));
          fireEvent.click(
            screen.getByRole('button', { name: /按余额自动分配/ }),
          );
          expect(
            screen.queryByLabelText('第 1 行核销金额'),
          ).not.toBeInTheDocument();
        }
      }
      await act(async () =>
        resolveWrite?.({ data: { id: 'verification-old' } }),
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(onCreated).not.toHaveBeenCalled();
      expect(getAnyDirtyTabKey()).toBe('/finance/verifications');
    },
  );

  it('未知结果后仅重排相同分配仍沿用原意图键', async () => {
    serviceMocks.createVerification.mockResolvedValue(undefined);
    serviceMocks.candidateFixture.mockResolvedValue({
      data: {
        cashflows: [
          {
            id: 'cashflow-a',
            flowNo: 'FLOW-A',
            unverifiedAmount: '10',
            organizationId: 'organization-a',
          },
          {
            id: 'cashflow-b',
            flowNo: 'FLOW-B',
            unverifiedAmount: '10',
            organizationId: 'organization-a',
          },
        ],
        bills: [
          {
            id: 'bill-a',
            billNo: 'BILL-A',
            unverifiedAmount: '100',
            organizationId: 'organization-a',
          },
        ],
      },
    });
    renderWithClient(
      <App>
        <VerificationWorkbench open onClose={vi.fn()} onCreated={vi.fn()} />
      </App>,
    );
    await selectOrganizationAndParty('公司 A');
    const cashRow = (await screen.findByText('FLOW-A')).closest('tr');
    const otherCashRow = screen.getByText('FLOW-B').closest('tr');
    const billRow = screen.getByText('BILL-A').closest('tr');
    if (!cashRow || !otherCashRow || !billRow) throw new Error('候选行不存在');
    fireEvent.click(within(cashRow).getByRole('checkbox'));
    fireEvent.click(within(otherCashRow).getByRole('checkbox'));
    fireEvent.click(within(billRow).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
    await waitFor(() =>
      expect(serviceMocks.createVerification).toHaveBeenCalledOnce(),
    );
    fireEvent.click(within(cashRow).getByRole('checkbox'));
    fireEvent.click(within(cashRow).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
    fireEvent.click(screen.getByRole('button', { name: /提交核销/ }));
    await waitFor(() =>
      expect(serviceMocks.createVerification).toHaveBeenCalledTimes(2),
    );
    const [first] = serviceMocks.createVerification.mock.calls[0];
    const [second] = serviceMocks.createVerification.mock.calls[1];
    expect(first.allocations).not.toEqual(second.allocations);
    expect(second.allocations).toEqual([...first.allocations].reverse());
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
  });

  it('带上下文预填打开时自动锁定作用域与预选单据，切换单位清空并拒绝外公司来源', async () => {
    serviceMocks.baseCurrency = 'CNY';
    const prefilledBill: API.FinanceBill = {
      id: 'bill-a',
      billNo: 'BILL-A',
      direction: 'PAYABLE',
      settlementPartyId: 'party-organization-a',
      settlementPartyName: '结算单位 organization-a',
      currency: 'USD',
      unverifiedAmount: '10',
      organizationId: 'organization-a',
    };
    const prefilledCashflow: API.FinanceCashflow = {
      id: 'cashflow-a',
      flowNo: 'FLOW-A',
      direction: 'PAYABLE',
      settlementPartyId: 'party-organization-a',
      settlementPartyName: '结算单位 organization-a',
      currency: 'USD',
      unverifiedAmount: '10',
      organizationId: 'organization-a',
    };
    renderWithClient(
      <App>
        <VerificationWorkbench
          open
          onClose={vi.fn()}
          onCreated={vi.fn()}
          initialContext={{
            direction: 'PAYABLE',
            settlementPartyId: 'party-organization-a',
            settlementPartyName: '结算单位 organization-a (PARTY)',
            currency: 'USD',
            initialBills: [prefilledBill],
            initialCashflows: [prefilledCashflow],
          }}
        />
      </App>,
    );

    await waitFor(() =>
      expect(serviceMocks.candidateFixture).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'organization-a',
          direction: 'PAYABLE',
          settlementPartyId: 'party-organization-a',
          currency: 'USD',
        }),
      ),
    );
    expect(await screen.findByText('FLOW-A')).toBeInTheDocument();
    const cashRow = screen.getByText('FLOW-A').closest('tr');
    const billRow = screen.getByText('BILL-A').closest('tr');
    if (!cashRow || !billRow) throw new Error('候选表格行不存在');
    expect(within(cashRow).getByRole('checkbox')).toBeChecked();
    expect(within(billRow).getByRole('checkbox')).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /按余额自动分配/ }));
    expect(screen.getByLabelText('第 1 行核销金额')).toHaveValue('10.00000000');

    // 切换方向清空已选和分配
    fireEvent.change(screen.getByLabelText('核销方向'), {
      target: { value: 'RECEIVABLE' },
    });
    await waitFor(() =>
      expect(screen.queryByLabelText('第 1 行核销金额')).not.toBeInTheDocument(),
    );

    // 外公司来源应被拒绝，不预填也不覆盖当前公司
    renderWithClient(
      <App>
        <VerificationWorkbench
          open
          onClose={vi.fn()}
          onCreated={vi.fn()}
          initialContext={{
            direction: 'RECEIVABLE',
            settlementPartyId: 'party-organization-b',
            settlementPartyName: '结算单位 B',
            currency: 'CNY',
            initialBills: [
              {
                ...prefilledBill,
                id: 'bill-b',
                organizationId: 'organization-b',
              },
            ],
          }}
        />
      </App>,
    );
    expect(
      screen.getAllByText('请先选择结算单位，再选择同方向、同币种的资金与账单')
        .length,
    ).toBeGreaterThan(0);
  });
});
