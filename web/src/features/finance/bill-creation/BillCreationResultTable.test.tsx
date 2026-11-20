import { renderWithApp } from '@root/tests/renderWithApp';
import { act, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';
import BillCreationResultTable from './BillCreationResultTable';
import { type BillBatchOutcome, directionText } from './billWorkbenchHelpers';

const result: BillBatchOutcome = {
  batch: {
    id: 'batch-1',
    batchNo: 'BATCH-1',
    billCount: 2,
    feeCount: 4,
    nettings: [
      { id: 'netting-1', nettingNo: 'NET-1', amount: '20', currency: 'CNY' },
    ],
  },
  groups: [
    {
      groupKey: 'ar',
      bill: { id: 'bill-ar', billNo: 'AR-1', direction: 'RECEIVABLE' },
    },
    {
      groupKey: 'ap',
      bill: { id: 'bill-ap', billNo: 'AP-1', direction: 'PAYABLE' },
    },
  ],
  succeededCount: 2,
  failedCount: 0,
};

describe('建账结果摘要', () => {
  it('保留批次、成功数量和真实结果，不展示恒定单据状态列', async () => {
    renderWithApp(
      <BillCreationResultTable result={result} directionText={directionText} />,
    );

    expect(screen.getByText('批次 BATCH-1 生成成功')).toBeInTheDocument();
    expect(
      screen.getByText(
        '已生成 2 张账单和 1 张对冲结算单；核销前须登记发票或标记免票。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('AR-1')).toBeInTheDocument();
    expect(screen.getByText('AP-1')).toBeInTheDocument();
    expect(screen.getByText('NET-1')).toBeInTheDocument();
    expect(screen.getAllByText('成功')).toHaveLength(2);
    expect(
      screen.queryByRole('columnheader', { name: '状态' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('正常', { exact: true })).not.toBeInTheDocument();
    await act(async () => {});
  });

  it('部分失败保留逐组原因和重试入口', async () => {
    renderWithApp(
      <BillCreationResultTable
        result={{
          ...result,
          succeededCount: 1,
          failedCount: 1,
          groups: [
            result.groups[0],
            { groupKey: 'ap', errorMessage: '费用已变化' },
          ],
        }}
        directionText={directionText}
      />,
    );

    expect(
      screen.getByText('批次 BATCH-1：成功 1 组，失败 1 组'),
    ).toBeInTheDocument();
    expect(screen.getByText('费用已变化')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '重试失败组' }),
    ).toBeInTheDocument();
    await act(async () => {});
  });
});
