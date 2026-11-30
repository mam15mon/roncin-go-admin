import type { ActionType } from '@ant-design/pro-components';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FinanceLedgerTemplate } from './FinanceLedgerTemplate';

type Row = { id: string; name: string };
type Result = {
  data: Row[];
  total: number;
  summary: { metric: string };
  success?: boolean;
  matchedSummary: {
    count: number;
    amounts: { direction: string; currency: string; amount: string }[];
  };
};
function page(name: string, amount: string): Result {
  return {
    data: [{ id: name, name }],
    total: 20,
    summary: { metric: `${name}-${amount}` },
    matchedSummary: {
      count: 20,
      amounts: [{ direction: '', currency: 'USD', amount }],
    },
  };
}
const config = {
  groups: [{ direction: '', label: '金额' }],
  projectRow: () => ({ direction: '', currency: 'USD', amount: '1' }),
};
function setup(request: () => Promise<Result>) {
  const actionRef = { current: undefined as ActionType | undefined };
  const accepted = vi.fn();
  const download = vi
    .spyOn(URL, 'createObjectURL')
    .mockReturnValue('blob:ledger')
    .mockClear();
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  function Harness() {
    const [metric, setMetric] = useState('初始未加载');
    const [scope, setScope] = useState('A');
    return (
      <App>
        <button
          type="button"
          onClick={() => {
            setScope('B');
            void actionRef.current?.reload(true);
          }}
        >
          提交新筛选
        </button>
        <FinanceLedgerTemplate<Row, Record<string, unknown>, { metric: string }>
          actionRef={actionRef}
          selectionScope={scope}
          columns={[{ title: '名称', dataIndex: 'name' }]}
          exportColumns={[{ header: '名称', value: (row) => row.name }]}
          request={request}
          search={false}
          summaryConfig={config}
          metricCards={[{ key: 'metric', title: '业务指标', value: metric }]}
          onAcceptedSnapshot={(snapshot) => {
            accepted(snapshot);
            setMetric(snapshot.summary?.metric ?? '缺少业务指标');
          }}
        />
      </App>
    );
  }
  render(<Harness />);
  return { actionRef, accepted, download };
}

describe('财务台账官方采纳快照', () => {
  it('筛选 A 成功、筛选 B 等待及失败时，保留 A 的数据和合计并标明 CSV 范围', async () => {
    let failB!: (error: Error) => void;
    const request = vi
      .fn()
      .mockResolvedValueOnce(page('筛选A的数据', '300'))
      .mockReturnValueOnce(
        new Promise<Result>((_, reject) => {
          failB = reject;
        }),
      );
    const { accepted, download } = setup(request);
    const record = await screen.findByText('筛选A的数据');
    const row = record.closest('tr') as HTMLTableRowElement;
    const checkbox = within(row).getByRole('checkbox');
    const summary = screen.getByRole('status', { name: '金额合计' });
    fireEvent.click(checkbox);
    expect(summary).toHaveTextContent('已选 1 条');
    fireEvent.click(screen.getByRole('button', { name: '提交新筛选' }));
    const scopeNotice = await screen.findByText(/仍对应上一次成功的筛选/);
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeDisabled();
    expect(summary).toHaveTextContent('300.00 USD');
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await act(async () => failB(new Error('请求失败')));
    expect(
      await screen.findByText('财务列表加载失败，请稍后重试'),
    ).toBeVisible();
    expect(scopeNotice).toBeVisible();
    expect(record).toBeVisible();
    expect(screen.getByText('筛选A的数据-300')).toBeVisible();
    expect(summary).toHaveTextContent('筛选结果共 20 条');
    expect(summary).toHaveTextContent('300.00 USD');
    expect(accepted).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /导出上次筛选当前页/ }));
    expect(await (download.mock.calls[0][0] as Blob).text()).toContain(
      '筛选A的数据',
    );
    vi.restoreAllMocks();
  });

  it('首次请求失败使用中文提示，不显示成功零汇总或程序异常文本', async () => {
    const request = vi
      .fn()
      .mockRejectedValue(new TypeError('Cannot read properties of undefined'));
    const { accepted } = setup(request);
    await waitFor(() =>
      expect(screen.getByText('财务列表加载失败，请稍后重试')).toBeVisible(),
    );
    expect(screen.getByRole('status', { name: '金额合计' })).toHaveTextContent(
      '汇总尚未加载',
    );
    expect(
      screen.queryByText(/Cannot read properties/),
    ).not.toBeInTheDocument();
    expect(accepted).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('列表独立处理请求错误时保留服务端中文原因', async () => {
    const request = vi.fn().mockRejectedValue(
      Object.assign(new Error('Request failed with status code 403'), {
        response: { data: { message: '当前公司无权读取账单' } },
      }),
    );
    const { accepted } = setup(request);
    await waitFor(() =>
      expect(screen.getByText('当前公司无权读取账单')).toBeVisible(),
    );
    expect(
      screen.queryByText('财务列表加载失败，请稍后重试'),
    ).not.toBeInTheDocument();
    expect(accepted).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('B先返回后A迟到，表格、顶部、筛选底栏与导出均保持B', async () => {
    let finishA!: (value: Result) => void;
    const pending = new Promise<Result>((resolve) => {
      finishA = resolve;
    });
    const request = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValue(page('新B', '200'));
    const { actionRef, accepted, download } = setup(request);
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(screen.queryByText('初始未加载')).not.toBeInTheDocument();
    await act(async () => {
      await actionRef.current?.reload();
    });
    await screen.findByText('新B');
    expect(screen.getByText('新B-200')).toBeVisible();
    expect(screen.getByRole('status', { name: '金额合计' })).toHaveTextContent(
      '200.00 USD',
    );
    await act(async () => {
      finishA(page('旧A', '100'));
    });
    expect(screen.queryByText('旧A')).not.toBeInTheDocument();
    expect(screen.queryByText('旧A-100')).not.toBeInTheDocument();
    expect(accepted).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /导出当前页/ }));
    expect(await (download.mock.calls[0][0] as Blob).text()).toContain('新B');
    vi.restoreAllMocks();
  });

  it('失败结果携带金额也不覆盖上次成功快照', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(page('成功B', '200'))
      .mockResolvedValue({ ...page('失败A', '999'), success: false });
    const { actionRef, accepted } = setup(request);
    await screen.findByText('成功B');
    await act(async () => {
      await actionRef.current?.reload();
    });
    expect(screen.queryByText('失败A')).not.toBeInTheDocument();
    expect(screen.getByText('成功B-200')).toBeVisible();
    expect(screen.getByRole('status', { name: '金额合计' })).toHaveTextContent(
      '200.00 USD',
    );
    expect(accepted).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});
