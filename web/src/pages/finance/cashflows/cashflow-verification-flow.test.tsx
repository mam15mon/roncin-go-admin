import type { ProColumns } from '@ant-design/pro-components';
import { renderWithClient } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { App, Form } from 'antd';
import dayjs from 'dayjs';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerificationWorkbenchProps } from '@/features/finance/verification-workbench';
import {
  settlementServiceCreateCashflow,
  settlementServiceListCashflows,
} from '@/services/roncin/settlementService';
import FinanceCashflowsPage from './index';

type LedgerProps = {
  columns: ProColumns<API.FinanceCashflow>[];
  customSearch: ReactElement<{
    onSearch: (v: Record<string, unknown>) => void;
  }>;
  request: (p: { current: number; pageSize: number }) => Promise<unknown>;
  actionRef: { current: unknown };
  onPrimaryAction?: () => void;
};

const state = vi.hoisted(() => ({
  reload: vi.fn(),
  ledger: undefined as LedgerProps | undefined,
  workbench: undefined as VerificationWorkbenchProps | undefined,
}));

vi.mock('@/app/AppProvider', () => ({
  useInitialState: () => ({
    initialState: {
      currentUser: {
        id: 'user-1',
        currentOrganization: { id: 'org-a' },
      },
    },
  }),
}));

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canCreateFinanceCashflows: true,
    canUpdateFinanceCashflows: true,
    canCreateFinanceVerifications: true,
    canOperateOrganization: (id?: string) => id === 'org-a',
  }),
}));

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  SearchFilterTemplate: () => null,
  ProFormSearchableSelect: () => null,
  FinanceLedgerTemplate: (props: LedgerProps) => {
    state.ledger = props;
    props.actionRef.current = { reload: state.reload };
    return (
      <button type="button" onClick={props.onPrimaryAction}>
        登记流水
      </button>
    );
  },
}));

vi.mock('@/features/finance/credit-control', () => ({
  useCreditLimitIntervention: () => false,
  disableCreditExceededOptions: (options: unknown) => options,
}));

vi.mock('@/features/master-data/currencies', () => ({
  getCurrencyOptions: vi.fn().mockResolvedValue([]),
  fetchCurrencyOptions: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/features/partners', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/partners')>()),
  PartnerQuickCreateSelect: () => null,
}));

vi.mock('@/features/finance/verification-workbench', () => ({
  VerificationWorkbench: (props: VerificationWorkbenchProps) => {
    state.workbench = props;
    return props.open ? (
      <div data-testid="verification-workbench">
        {props.initialContext?.initialCashflows?.[0]?.flowNo}
      </div>
    ) : null;
  },
}));

vi.mock('@ant-design/pro-components', () => ({
  ModalForm: (props: {
    open: boolean;
    onFinish: (values: Record<string, unknown>) => Promise<boolean>;
    submitter?: {
      render?: (props: unknown, dom: ReactNode[]) => ReactNode[];
    };
    children: ReactNode;
  }) => {
    if (!props.open) return null;
    const submitValues = {
      direction: 'RECEIVABLE',
      settlementPartyId: 'party-a',
      currency: 'USD',
      amount: '500',
      transactionDate: dayjs('2026-11-27'),
      ourAccount: 'CN-BANK',
      paymentMethod: 'BANK_TRANSFER',
    };
    const defaultDom = [
      <button
        key="submit"
        type="button"
        onClick={() => void props.onFinish(submitValues)}
      >
        保存
      </button>,
    ];
    const renderedSubmitter = props.submitter?.render
      ? props.submitter.render({}, defaultDom)
      : defaultDom;
    return (
      <Form component={false}>
        {props.children}
        {renderedSubmitter}
      </Form>
    );
  },
  ProFormDatePicker: () => null,
  ProFormText: () => null,
  ProFormTextArea: () => null,
}));

vi.mock('antd', async (importOriginal) => {
  const actual = await importOriginal<typeof import('antd')>();
  return {
    ...actual,
    Form: Object.assign(actual.Form, {
      useForm: () => [
        {
          submit: () => {
            const btn = document.querySelector(
              'button',
            ) as HTMLButtonElement | null;
            void btn;
          },
          getFieldValue: () => undefined,
          setFieldsValue: vi.fn(),
          resetFields: vi.fn(),
        },
      ],
      useWatch: () => undefined,
    }),
  };
});

vi.mock('@/services/roncin/settlementService', () => ({
  settlementServiceListCashflows: vi.fn(),
  settlementServiceCreateCashflow: vi.fn(),
  settlementServiceDeleteCashflow: vi.fn(),
  settlementServiceListFinanceSettlementPartyOptions: vi
    .fn()
    .mockResolvedValue({ data: [] }),
}));

describe('收付管理直达核销与待分配筛选', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.workbench = undefined;
    vi.mocked(settlementServiceListCashflows).mockResolvedValue({
      success: true,
      data: [],
      total: '0',
      matchedSummary: {},
    });
    vi.mocked(settlementServiceCreateCashflow).mockResolvedValue({
      success: true,
      data: {
        id: 'cf-new',
        flowNo: 'CF-NEW-001',
        organizationId: 'org-a',
        direction: 'RECEIVABLE',
        settlementPartyId: 'party-a',
        settlementPartyName: '客户 A',
        currency: 'USD',
        unverifiedAmount: '500',
      },
    });
  });

  it('支持仅看待分配状态筛选透传及待分配行内直接发起核销', async () => {
    renderWithClient(
      <App>
        <FinanceCashflowsPage />
      </App>,
    );

    act(() => {
      state.ledger?.customSearch.props.onSearch({
        onlyUnverified: 'true',
        settlementPartyId: 'party-a',
        currency: 'USD',
      });
    });
    await act(async () => {
      await state.ledger?.request({ current: 1, pageSize: 20 });
    });

    expect(settlementServiceListCashflows).toHaveBeenLastCalledWith(
      expect.objectContaining({
        organizationId: 'org-a',
        onlyUnverified: true,
        settlementPartyId: 'party-a',
        currency: 'USD',
      }),
      { skipErrorHandler: true },
    );

    const actionCol = state.ledger?.columns.find(
      (col) => col.valueType === 'option',
    );
    const unverifiedRow: API.FinanceCashflow = {
      id: 'cf-1',
      flowNo: 'CF-001',
      organizationId: 'org-a',
      direction: 'PAYABLE',
      settlementPartyId: 'party-b',
      settlementPartyName: '供应商 B',
      currency: 'CNY',
      unverifiedAmount: '200.00000000',
      canDelete: true,
    };
    const nodes = actionCol?.render?.(
      undefined,
      unverifiedRow,
      0,
      {} as never,
      {} as never,
    );
    const { container } = renderWithClient(<App>{nodes as ReactNode}</App>);
    const verifyBtn = Array.from(container.querySelectorAll('a,button')).find(
      (el) => el.textContent?.includes('去核销'),
    );
    expect(verifyBtn).toBeDefined();
    if (!verifyBtn) throw new Error('缺少去核销入口');
    fireEvent.click(verifyBtn);

    await waitFor(() =>
      expect(state.workbench).toMatchObject({
        open: true,
        initialContext: {
          direction: 'PAYABLE',
          settlementPartyId: 'party-b',
          settlementPartyName: '供应商 B',
          currency: 'CNY',
          initialCashflows: [unverifiedRow],
        },
      }),
    );
  });

  it('登记流水弹窗渲染保存并去核销入口，保存后自动打开核销工作台', async () => {
    renderWithClient(
      <App>
        <FinanceCashflowsPage />
      </App>,
    );
    fireEvent.click(screen.getByText('登记流水'));
    const saveAndVerifyBtn = await screen.findByRole('button', {
      name: '保存并去核销',
    });
    expect(saveAndVerifyBtn).toBeInTheDocument();
    // 触发保存并去核销标记，再通过测试提交按钮模拟校验通过后的 onFinish
    fireEvent.click(saveAndVerifyBtn);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() =>
      expect(settlementServiceCreateCashflow).toHaveBeenCalledOnce(),
    );
    await waitFor(() =>
      expect(screen.getByTestId('verification-workbench')).toHaveTextContent(
        'CF-NEW-001',
      ),
    );
  });
});
