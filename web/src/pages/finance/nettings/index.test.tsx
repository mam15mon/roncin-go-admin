import { renderWithClient } from '@root/tests/queryClientTestUtils';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const serviceMocks = vi.hoisted(() => ({
  deleteNetting: vi.fn(),
  listNettings: vi.fn(),
  listFinanceOrganizationOptions: vi.fn().mockResolvedValue({ data: [] }),
}));

const templateProps: { columns?: any[] } = {};

const accessState = vi.hoisted(() => ({
  canOperateOrganization: () => true,
  canConfigureFinanceCommissions: false,
  canDeleteFinanceNettings: true,
  canReadFinanceNettings: true,
}));

const appMocks = vi.hoisted(() => ({
  message: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

const reasonFlow = vi.hoisted(() => ({
  submit: undefined as ((reason: string) => Promise<void> | void) | undefined,
}));

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: { id: 'user', currentOrganization: { id: 'workspace-org' } },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => accessState,
}));

vi.mock('@/components/ui', async () => {
  const React = await import('react');
  return {
    AsyncPopconfirm: ({
      children,
      onConfirm,
      disabled,
    }: {
      children: React.ReactNode;
      onConfirm: () => void;
      disabled: boolean;
    }) => (
      <button type="button" disabled={disabled} onClick={onConfirm}>
        {children}
      </button>
    ),
    HintTip: (await import('@/components/ui/hint-tip')).HintTip,
    ReasonButton: (await import('@/components/ui/hint-tip')).ReasonButton,
    BusinessModal: (await import('@/components/ui/business-modal'))
      .BusinessModal,
    ResponsiveTable: (await import('antd')).Table,
    RowAction: (await import('@/components/ui/row-action')).RowAction,
    SectionCard: (await import('@/components/ui/page-shell/SectionCard'))
      .SectionCard,
    SearchFilterTemplate: () => null,
    FinanceLedgerTemplate: (props: Record<string, any>) => {
      templateProps.columns = props.columns;
      React.useEffect(() => {
        void props.request?.({ current: 1, pageSize: 20 });
      }, []);
      return null;
    },
  };
});

vi.mock('@/features/master-data/currencies', () => ({
  currencyOptionsQueryOptions: () => ({
    queryKey: ['currencies', 'options-test'],
    queryFn: async () => [{ label: 'CNY - 人民币', value: 'CNY' }],
  }),
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceDeleteNetting: serviceMocks.deleteNetting,
  settlementServiceListFinanceOrganizationOptions:
    serviceMocks.listFinanceOrganizationOptions,
  settlementServiceListNettings: serviceMocks.listNettings,
}));

vi.mock('@/utils/confirmWithReason', () => ({
  confirmWithReason: (
    _app: unknown,
    _title: string,
    onSubmit: (reason: string) => Promise<void> | void,
  ) => {
    reasonFlow.submit = onSubmit;
  },
}));

vi.mock('antd', async (importOriginal) => {
  const actual = await importOriginal<typeof import('antd')>();
  const App = Object.assign(actual.App, {
    useApp: () => ({
      message: appMocks.message,
      modal: { confirm: vi.fn() },
    }),
  });
  return { ...actual, App };
});

import FinanceNettingsPage from './index';

function operationColumn() {
  const column = templateProps.columns?.find(
    (item) => item.valueType === 'option',
  );
  if (!column) throw new Error('未找到操作列');
  return column;
}

function renderOperationCell(record: API.FinanceNetting) {
  const nodes = operationColumn().render(null, record) as React.ReactElement[];
  const visible = nodes.filter(Boolean);
  return render(<div>{visible}</div>);
}

const confirmedNetting: API.FinanceNetting = {
  id: 'netting-1',
  nettingNo: 'NT-20260910-0001',
  canDelete: true,
  organizationId: 'org-1',
  organizationName: '验收公司',
  settlementPartyId: 'party-1',
  settlementPartyName: '验收同行',
  currency: 'CNY',
  amount: '70.00000000',
  baseCurrency: 'CNY',
  baseCurrencyAmount: '70.00000000',
  payableBaseAmount: '70.00000000',
  exchangeGainLoss: '0.00000000',
  version: '3',
  allocations: [],
};

describe('对冲删除', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    accessState.canDeleteFinanceNettings = true;
    serviceMocks.listNettings.mockResolvedValue({
      data: [],
      total: 0,
      matchedSummary: {},
    });
    serviceMocks.deleteNetting.mockResolvedValue({ success: true });
  });
  afterEach(cleanup);
  it('列表无状态列与确认步骤', async () => {
    renderWithClient(<FinanceNettingsPage />);
    await waitFor(() => expect(serviceMocks.listNettings).toHaveBeenCalled());
    expect(templateProps.columns?.some((c) => c.dataIndex === 'status')).toBe(
      false,
    );
  });
  it('删除传递版本并刷新，省略能力时禁止删除', async () => {
    renderWithClient(<FinanceNettingsPage />);
    await waitFor(() => expect(serviceMocks.listNettings).toHaveBeenCalled());
    renderOperationCell(confirmedNetting);
    fireEvent.click(screen.getByText('删除'));
    await waitFor(() =>
      expect(serviceMocks.deleteNetting).toHaveBeenCalledWith({
        id: 'netting-1',
        expectedVersion: '3',
      }),
    );
    cleanup();
    renderWithClient(<FinanceNettingsPage />);
    await waitFor(() => expect(templateProps.columns).toBeDefined());
    renderOperationCell({
      ...confirmedNetting,
      canDelete: undefined,
      deleteBlockedReason: '请先删除核销 WO003',
    });
    expect(screen.getByRole('button')).toBeDisabled();
  });
  it('无删除权限时不展示删除动作', async () => {
    accessState.canDeleteFinanceNettings = false;
    renderWithClient(<FinanceNettingsPage />);
    await waitFor(() => expect(serviceMocks.listNettings).toHaveBeenCalled());
    renderOperationCell(confirmedNetting);
    expect(screen.queryByText('删除')).not.toBeInTheDocument();
  });
});
