import type { ProColumns } from '@ant-design/pro-components';
import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { act } from '@testing-library/react';
import { App } from 'antd';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ListQueryStateProvider,
  useListQueryState,
} from '@/components/ui/list-query-state';
import { paymentMethodOptions } from '@/features/finance/cashflow-entry';
import { settlementServiceListCashflows } from '@/services/roncin/settlementService';
import FinanceCashflowsPage from './index';
import { cashflowExportColumns } from './ledgerExport';

type LedgerProps = {
  columns: ProColumns<API.FinanceCashflow>[];
  customSearch: ReactElement<{
    initialValues: Record<string, unknown>;
    onReset: () => void;
    onSearch: (v: { direction: string; status: string }) => void;
  }>;
  pagination: { defaultCurrent: number; defaultPageSize: number };
  request: (p: {
    current: number;
    pageSize: number;
    direction?: string;
    status?: string;
  }) => Promise<unknown>;
};
const state = vi.hoisted(() => ({
  company: true,
  organizationId: 'workspace-org' as string | undefined,
  ledger: undefined as undefined | LedgerProps,
  searchForm: undefined as
    | undefined
    | { setFieldsValue: ReturnType<typeof vi.fn> },
}));
vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: {
        id: 'user',
        currentOrganization: { id: state.organizationId },
      },
    },
  }),
}));
vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canCreateFinanceCashflows: false,
    canOperateOrganization: () => state.company,
  }),
}));
vi.mock('@/components/ui', async () => ({
  HintTip: (await import('@/components/ui/hint-tip')).HintTip,
  ReasonButton: (await import('@/components/ui/hint-tip')).ReasonButton,
  CollapsibleNotesField: (
    await import('@/components/ui/collapsible-notes-field')
  ).CollapsibleNotesField,
  SearchFilterTemplate: () => null,
  GuardedModalForm: (await import('@/components/ui/GuardedModalForm'))
    .GuardedModalForm,
  FinanceLedgerTemplate: (p: LedgerProps) => {
    state.ledger = p;
    state.searchForm ??= { setFieldsValue: vi.fn() };
    return null;
  },
  ProFormSearchableSelect: () => null,
}));
vi.mock('@/features/finance/credit-control', () => ({
  useCreditLimitIntervention: () => false,
}));
vi.mock('@/features/master-data/currencies', () => ({
  getCurrencyOptions: vi.fn().mockResolvedValue([]),
}));
vi.mock('@ant-design/pro-components', () => ({
  ModalForm: () => null,
  ProFormDatePicker: () => null,
  ProFormText: () => null,
  ProFormTextArea: () => null,
}));
vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListCashflows: vi
    .fn()
    .mockResolvedValue({ data: [], total: 0, matchedSummary: {} }),
}));
function Seed() {
  const q = useListQueryState({
    tabKey: '/finance/cashflows',
    listId: 'finance:cashflows',
    defaultPageSize: 40,
    defaultFilters: {},
  });
  q.commit({ direction: 'PAYABLE', status: '2', organizationId: 'target-org' });
  q.pagination.onChange(2, 20);
  return null;
}
beforeEach(() => {
  vi.clearAllMocks();
  state.company = true;
  state.organizationId = 'workspace-org';
});
describe('流水原生搜索恢复消费', () => {
  it('支付方式列与登记选项和 CSV 使用一致的业务名称', async () => {
    renderWithClient(
      <App>
        <FinanceCashflowsPage />
      </App>,
    );
    await act(async () => {});
    const column = state.ledger?.columns.find(
      (item) => item.dataIndex === 'paymentMethod',
    );
    const exportColumn = cashflowExportColumns.find(
      (item) => item.header === '结算方式',
    );
    if (!column?.renderText || !exportColumn) {
      throw new Error('缺少支付方式展示配置');
    }
    const action = {
      reload: vi.fn(),
      isEditable: vi.fn(),
      startEditable: vi.fn(),
      cancelEditable: vi.fn(),
      addEditRecord: vi.fn(),
      saveEditable: vi.fn(),
      preEditableKeys: undefined,
      onValuesChange: vi.fn(),
      getRealIndex: undefined,
    };
    for (const [flowNo, paymentMethod, label] of [
      ['PR2026110600001', 'BANK_TRANSFER', '银行转账'],
      ['PR2026110600002', 'BANK_TRANSFER', '银行转账'],
      ['PR-CHECK', 'CHECK', '支票'],
      ['PR-CASH', 'CASH', '现金'],
      ['PR-THIRD-PARTY', 'THIRD_PARTY', '第三方支付'],
    ]) {
      const row = { flowNo, paymentMethod };
      expect(column.renderText(paymentMethod, row, 0, action)).toBe(label);
      expect(exportColumn.value(row)).toBe(label);
      expect(
        paymentMethodOptions.find((option) => option.value === paymentMethod)
          ?.label,
      ).toBe(label);
    }
  });

  it('恢复方向状态与初始化分页，重置清恢复条件与表单但保目标公司', async () => {
    const { rerender } = renderWithClient(
      <ListQueryStateProvider enabled>
        <Seed />
      </ListQueryStateProvider>,
    );
    rerender(
      <ListQueryStateProvider enabled>
        <App>
          <FinanceCashflowsPage />
        </App>
      </ListQueryStateProvider>,
    );
    expect(state.ledger?.customSearch.props.initialValues).toMatchObject({
      direction: 'PAYABLE',
      status: '2',
    });
    expect(state.ledger?.pagination).toMatchObject({
      defaultCurrent: 2,
      defaultPageSize: 20,
    });
    await act(async () => {
      await state.ledger?.request({ current: 2, pageSize: 20 });
    });
    expect(settlementServiceListCashflows).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 2,
        pageSize: 20,
        direction: 'PAYABLE',
        status: 2,
        organizationId: 'workspace-org',
      }),
      { skipErrorHandler: true },
    );
    act(() => state.ledger?.customSearch.props.onReset());
    await act(async () => {
      await state.ledger?.request({
        current: 1,
        pageSize: 20,
        direction: 'PAYABLE',
        status: '2',
      });
    });
    expect(settlementServiceListCashflows).toHaveBeenLastCalledWith(
      expect.objectContaining({
        direction: undefined,
        status: undefined,
        organizationId: 'workspace-org',
      }),
      { skipErrorHandler: true },
    );
    act(() =>
      state.ledger?.customSearch.props.onSearch({
        direction: 'RECEIVABLE',
        status: '1',
      }),
    );
    await act(async () => {
      await state.ledger?.request({ current: 1, pageSize: 20 });
    });
    expect(settlementServiceListCashflows).toHaveBeenLastCalledWith(
      expect.objectContaining({ direction: 'RECEIVABLE', status: 1 }),
      { skipErrorHandler: true },
    );
  });
  it.each(['未就绪', '系统工作台'])('%s不会查询经营数据', async (scenario) => {
    if (scenario === '未就绪') state.organizationId = undefined;
    else state.company = false;
    renderWithClient(
      <App>
        <FinanceCashflowsPage />
      </App>,
    );
    await expect(
      state.ledger?.request({ current: 1, pageSize: 20 }),
    ).resolves.toMatchObject({ success: false });
    expect(settlementServiceListCashflows).not.toHaveBeenCalled();
  });
});
