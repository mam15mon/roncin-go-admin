import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  adjustFinanceTerms,
  listFees,
  makeFee,
  makeProps,
  renderTabs,
  resetBulkActionMocks,
  saveFees,
} from './OrderFeeTableTabs.bulkActions.fixtures';

describe('订单费用财务专权', () => {
  beforeEach(() => {
    resetBulkActionMocks();
    adjustFinanceTerms.mockReset();
  });

  it('没有费用修改权限时仅调整汇率和零税率，同方向同币种变更一起提交', async () => {
    listFees.mockResolvedValue({
      data: [
        makeFee({
          id: 'first',
          feeName: '海运费',
          currency: 'USD',
          version: '3',
          exchangeRate: '7.00000000',
          baseCurrency: 'CNY',
          taxRate: '6.00',
        }),
        makeFee({
          id: 'second',
          feeName: '拖车费',
          currency: 'USD',
          version: '5',
          exchangeRate: '7.00000000',
          baseCurrency: 'CNY',
        }),
        makeFee({
          id: 'billed',
          feeName: '已建账费用',
          currency: 'CNY',
          version: '2',
          hasActiveBill: true,
        }),
      ],
    });
    adjustFinanceTerms.mockResolvedValue({
      success: true,
      feeContentVersion: '10',
    });
    const { props } = makeProps('order-1');

    await renderTabs({
      ...props,
      canCreateFees: false,
      canUpdateFees: false,
      canOverrideFeeExchangeRate: true,
      canEditFeeTaxRate: true,
    });

    const first = within(
      (await screen.findByText('海运费')).closest('tr') as HTMLElement,
    );
    const billed = within(
      (await screen.findByText('已建账费用')).closest('tr') as HTMLElement,
    );
    expect(
      first.queryByPlaceholderText('备注（可选）'),
    ).not.toBeInTheDocument();
    expect(first.queryByRole('combobox')).not.toBeInTheDocument();
    expect(billed.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('新增应收费用')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^删\s*除$/ }),
    ).not.toBeInTheDocument();
    fireEvent.change(first.getByRole('textbox', { name: '手工汇率' }), {
      target: { value: '7.2345' },
    });
    fireEvent.change(first.getByRole('textbox', { name: '税率' }), {
      target: { value: '0' },
    });

    await act(async () => {
      fireEvent.click(screen.getByText('保存应收费用'));
    });

    expect(adjustFinanceTerms).toHaveBeenCalledWith(
      { orderId: 'order-1' },
      {
        orderId: 'order-1',
        rows: [
          {
            feeId: 'first',
            expectedVersion: '3',
            exchangeRateOverride: '7.2345',
            taxRate: '0',
          },
          {
            feeId: 'second',
            expectedVersion: '5',
            exchangeRateOverride: '7.2345',
          },
        ],
      },
      { skipErrorHandler: true },
    );
    expect(saveFees).not.toHaveBeenCalled();
    await waitFor(() => expect(props.onFeeSaved).toHaveBeenCalledWith('10'));
  });
});
