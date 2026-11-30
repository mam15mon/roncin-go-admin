import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MonthlyLines } from './MonthlyLines';

it('展示服务端每组方案的岗位、计提口径、基数、比例与累计差额', () => {
  render(
    <MonthlyLines
      lines={[
        {
          orderId: 'order-1',
          orderNo: 'SE001',
          lineType: 'ORDER',
          personnelRole: 'OPERATOR',
          receivableSnapshot: '5500.00000000',
          payableSnapshot: '1200.00000000',
          cumulativeAmount: '202.50000000',
          previouslyAppliedAmount: '150.00000000',
          commissionAmount: '52.50000000',
          baseCurrency: 'CNY',
          rulesSnapshot: JSON.stringify({
            bases: [
              {
                ruleId: '1',
                ruleVersion: 1,
                basis: 'REALIZED_PROFIT',
                rate: '3.12500000',
                baseAmount: '4000.00000000',
              },
              {
                ruleId: '2',
                ruleVersion: 1,
                basis: 'REALIZED_REVENUE',
                rate: '5.50000000',
                baseAmount: '1409.09090909',
              },
            ],
          }),
        },
      ]}
    />,
  );
  const row = within(screen.getByRole('row', { name: /SE001/ }));
  for (const text of [
    '操作人员',
    '已实现毛利 · 3.125% · 基数 4,000.00',
    '已实现收入 · 5.5% · 基数 1,409.09',
    '不含税应收 5,500.00 · 应付 1,200.00',
    '202.50',
    '150.00',
    '52.50',
  ])
    expect(row.getByText(text)).toBeVisible();
});
