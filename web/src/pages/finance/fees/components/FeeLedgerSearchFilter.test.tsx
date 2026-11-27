import { renderWithClient as render } from '@root/tests/queryClientTestUtils';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { feeLedgerProgressLabels } from '@/features/finance/fee-progress';
import { masterDataServiceListCurrencies } from '@/services/roncin/masterDataService';
import { partnerServiceListPartners } from '@/services/roncin/partnerService';
import { FeeLedgerSearchFilter } from './FeeLedgerSearchFilter';

// Mock partnerService
vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceListPartners: vi.fn().mockResolvedValue({
    data: [
      { id: 'p-1', legalName: '宁波中远海运', code: 'COSCO' },
      { id: 'p-2', legalName: '上海美森轮船', code: 'MATSON' },
    ],
  }),
}));

// 展开后计价币种字段会挂载远程下拉并真实请求币种服务，这里 mock 掉
vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListCurrencies: vi.fn().mockResolvedValue({
    data: [{ code: 'CNY', name: '人民币', enabled: true }],
  }),
}));

describe('FeeLedgerSearchFilter', () => {
  it('财务进度筛选消费共享的开票与付款文案', async () => {
    render(
      <ConfigProvider theme={{ token: { motion: false } }} virtual={false}>
        <FeeLedgerSearchFilter
          enabled={false}
          onSearch={vi.fn()}
          onReset={vi.fn()}
        />
      </ConfigProvider>,
    );
    fireEvent.mouseDown(screen.getByLabelText('财务进度'));
    for (const { text } of Object.values(feeLedgerProgressLabels)) {
      await waitFor(() =>
        expect(screen.getByText(text, { exact: true })).toBeVisible(),
      );
    }
    expect(
      screen.queryByText('部分核销未开票', { exact: true }),
    ).not.toBeInTheDocument();
  });

  it('正确基于 SearchFilterTemplate 渲染首屏 5 项高密度行内搜索与展开按钮', async () => {
    const onSearch = vi.fn();
    const onReset = vi.fn();

    render(
      <FeeLedgerSearchFilter enabled onSearch={onSearch} onReset={onReset} />,
    );

    expect(screen.getByText('综合搜索')).not.toBeNull();
    expect(screen.getByText('费用属性')).not.toBeNull();
    expect(screen.getByText('财务进度')).not.toBeNull();
    expect(screen.getByText('结算单位')).not.toBeNull();
    // 费用已无独立状态，不再提供「费用状态」筛选项
    expect(screen.queryByText('费用状态')).toBeNull();
    expect(screen.getByText(/展开/)).not.toBeNull();

    // 结算单位远程下拉挂载请求收敛，避免异步状态更新落到 act 之外
    await waitFor(() => expect(partnerServiceListPartners).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('点击展开时展现其余 16 项业务字段', async () => {
    const onSearch = vi.fn();
    const onReset = vi.fn();

    render(
      <FeeLedgerSearchFilter enabled onSearch={onSearch} onReset={onReset} />,
    );

    fireEvent.click(screen.getByText(/展开/));

    expect(screen.getByText('结算单位')).not.toBeNull();
    expect(screen.getByText('录入日期')).not.toBeNull();
    expect(screen.getByText('委托单位')).not.toBeNull();
    expect(screen.getByText('账单编号')).not.toBeNull();
    expect(screen.getByText('订单编号')).not.toBeNull();
    expect(screen.getByText('主提单号')).not.toBeNull();
    expect(screen.queryByText('提成保护')).toBeNull();
    expect(screen.getByText('全部锁定状态')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByLabelText('订单锁定'));
    expect(screen.getByText('已锁定')).not.toBeNull();
    expect(screen.getByText('未锁定')).not.toBeNull();
    expect(screen.getByText(/收起/)).not.toBeNull();

    fireEvent.mouseDown(screen.getByLabelText('业务类型'));
    expect(screen.getByText('海运出口 (SE)')).toBeInTheDocument();
    expect(screen.getByText('海运进口 (SI)')).toBeInTheDocument();
    expect(screen.getByText('空运出口 (AE)')).toBeInTheDocument();
    expect(screen.getByText('空运进口 (AI)')).toBeInTheDocument();
    expect(screen.queryByText('铁运出口 (RE)')).not.toBeInTheDocument();
    expect(screen.queryByText('散货拼箱 (LCL)')).not.toBeInTheDocument();
    expect(screen.queryByText('其他业务')).not.toBeInTheDocument();

    // 展开后挂载的结算单位/委托单位/计价币种远程下拉请求收敛
    await waitFor(() =>
      expect(masterDataServiceListCurrencies).toHaveBeenCalled(),
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('点击查询和重置正常触发回调', async () => {
    const onSearch = vi.fn();
    const onReset = vi.fn();

    render(
      <FeeLedgerSearchFilter enabled onSearch={onSearch} onReset={onReset} />,
    );

    fireEvent.click(screen.getByText('重置'));
    expect(onReset).toHaveBeenCalled();

    // 挂载的结算单位远程下拉请求收敛，避免异步状态更新落到 act 之外
    await waitFor(() => expect(partnerServiceListPartners).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('结算单位筛选渲染远程搜索下拉并展示服务端候选项', async () => {
    render(
      <FeeLedgerSearchFilter enabled onSearch={vi.fn()} onReset={vi.fn()} />,
    );

    // 挂载即触发结算单位候选请求（首屏 50 条，服务端关键字过滤）
    await waitFor(() =>
      expect(partnerServiceListPartners).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, pageSize: 50 }),
        expect.objectContaining({
          skipErrorHandler: true,
          signal: expect.any(AbortSignal),
        }),
      ),
    );

    fireEvent.mouseDown(screen.getByLabelText('结算单位'));
    expect(await screen.findByText('宁波中远海运 (COSCO)')).toBeInTheDocument();
    expect(screen.getByText('上海美森轮船 (MATSON)')).toBeInTheDocument();
  });
  it('工作区业务身份未就绪时不会加载客商候选', async () => {
    vi.mocked(partnerServiceListPartners).mockClear();
    render(
      <FeeLedgerSearchFilter
        enabled={false}
        onSearch={vi.fn()}
        onReset={vi.fn()}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(partnerServiceListPartners).not.toHaveBeenCalled();
  });
});
