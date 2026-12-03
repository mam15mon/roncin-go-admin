import { renderWithApp } from '@root/tests/renderWithApp';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MasterDataTemplate } from './MasterDataTemplate';
import type { BaseMasterDataItem } from './types';

// Mock clipboard
Object.defineProperty(navigator, 'clipboard', {
  value: {
    writeText: vi.fn(),
  },
  configurable: true,
});

interface TestItem extends BaseMasterDataItem {
  countryCode?: string;
}

const mockItems: TestItem[] = [
  {
    id: '1',
    code: 'CNSHG',
    name: '上海港',
    nameEn: 'SHANGHAI',
    enabled: true,
    updatedAt: '2026-09-01 12:00:00',
    countryCode: 'CN',
  },
  {
    id: '2',
    code: 'USLAX',
    name: '洛杉矶港',
    nameEn: 'LOS ANGELES',
    enabled: false,
    updatedAt: '2026-09-02 12:00:00',
    countryCode: 'US',
  },
];

describe('MasterDataTemplate (紧凑一体化 ProTable 模板与单行6卡片)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('渲染六张统计卡与可配置的只读表头，工具栏不重复显示标题和总数', () => {
    const { container } = render(
      <MasterDataTemplate<TestItem>
        title="海运港口管理"
        subtitle="维护全球港口五字码"
        icon={<span>港口图标</span>}
        codeLabel="UN/LOCODE"
        codeWidth={175}
        nameLabel="港口名称"
        items={mockItems}
        total={mockItems.length}
        activeTotal={1}
        disabledTotal={1}
        extraStats={[
          { label: '海港枢纽', value: 1, color: '#1677ff' },
          { label: '铁路枢纽', value: 0, color: '#fa8c16' },
          { label: '多式联运港', value: 1, color: '#722ed1' },
        ]}
        formFields={[]}
      />,
    );

    // 基础3卡片 + 扩展3卡片 = 6张卡片
    expect(screen.getByText('全部海运港口')).toBeInTheDocument();
    expect(screen.getByText('启用中')).toBeInTheDocument();
    expect(screen.getByText('已停用')).toBeInTheDocument();
    expect(screen.getByText('海港枢纽')).toBeInTheDocument();
    expect(screen.getByText('铁路枢纽')).toBeInTheDocument();
    expect(screen.getByText('多式联运港')).toBeInTheDocument();

    expect(
      screen.getByRole('columnheader', { name: 'UN/LOCODE' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: '港口名称' }),
    ).toBeInTheDocument();
    expect(
      container.querySelector<HTMLTableColElement>('colgroup col')?.style.width,
    ).toBe('175px');
    expect(
      screen.queryByRole('columnheader', { name: '操作' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('海运港口')).not.toBeInTheDocument();
    expect(screen.queryByText('港口图标')).not.toBeInTheDocument();
    expect(screen.getAllByText('共 2 条')).toHaveLength(1);

    expect(screen.getByText('CNSHG')).toBeInTheDocument();
    expect(screen.getByText('上海港')).toBeInTheDocument();
    expect(screen.getByText('USLAX')).toBeInTheDocument();
    expect(screen.getByText('洛杉矶港')).toBeInTheDocument();
  });

  it('客户端关键词只筛选表格，统计卡始终按全量计算', async () => {
    const onRefresh = vi.fn();
    render(
      <MasterDataTemplate<TestItem>
        title="海运港口管理"
        items={mockItems}
        formFields={[]}
        extraStats={[{ label: '覆盖国家', value: 2 }]}
        searchPlaceholder="搜索代码或名称"
        onRefresh={onRefresh}
      />,
    );

    const input = screen.getByPlaceholderText('搜索代码或名称');
    await act(async () => {
      fireEvent.change(input, { target: { value: 'CNSHG' } });
    });

    expect(screen.getByText('CNSHG')).toBeInTheDocument();
    expect(screen.queryByText('USLAX')).not.toBeInTheDocument();
    expect(screen.getByText('共 1 条')).toBeInTheDocument();
    const stats = within(screen.getByTestId('stat-card-grid'));
    for (const [label, value] of [
      ['全部海运港口', '2'],
      ['启用中', '1'],
      ['已停用', '1'],
      ['覆盖国家', '2'],
    ]) {
      const card = stats.getByText(label).closest('.roncin-stat-card');
      expect(card).toHaveTextContent(new RegExp(`^${label}${value}$`));
    }
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
    });
    expect(input).toHaveValue('');
    expect(screen.getByText('USLAX')).toBeInTheDocument();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('点击新增按钮能正确唤起模态弹窗', () => {
    const handleCreate = vi.fn();
    render(
      <MasterDataTemplate<TestItem>
        title="海运港口管理"
        items={mockItems}
        onCreate={handleCreate}
        formFields={[
          {
            name: 'code',
            label: '港口代码',
            required: true,
          },
        ]}
      />,
    );

    const addBtn = screen.getByRole('button', { name: /新增海运港口/ });
    fireEvent.click(addBtn);

    expect(screen.getByText('港口代码')).toBeInTheDocument();
  });

  it('配置 notice 时在表头以 ⓘ 悬停显示组织治理说明，不铺横幅', async () => {
    render(
      <MasterDataTemplate<TestItem>
        title="国际货币与币种管理"
        items={mockItems}
        formFields={[]}
        notice="由系统管理员统一维护与共享"
      />,
    );

    expect(
      screen.queryByText('由系统管理员统一维护与共享'),
    ).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole('img', { name: '维护范围说明' }));
    expect(
      await screen.findByText('由系统管理员统一维护与共享'),
    ).toBeInTheDocument();
  });

  it('canEditRecord 返回 false 的行不渲染编辑与停用按钮', () => {
    // 模拟 B 型页签非系统管理视角：基线行（organizationId 为空）禁用编辑。
    render(
      <MasterDataTemplate<TestItem>
        title="海运港口管理"
        items={[
          { ...mockItems[0], organizationId: undefined },
          { ...mockItems[1], organizationId: 'org-1' },
        ]}
        onUpdate={vi.fn()}
        onToggleActive={vi.fn()}
        formFields={[]}
        canEditRecord={(record) => Boolean(record.organizationId)}
      />,
    );

    const baselineRow = screen.getByText('CNSHG').closest('tr');
    const localRow = screen.getByText('USLAX').closest('tr');
    expect(baselineRow).not.toBeNull();
    expect(localRow).not.toBeNull();

    expect(within(baselineRow as HTMLElement).queryByText('编辑')).toBeNull();
    expect(within(baselineRow as HTMLElement).queryByText('停用')).toBeNull();
    expect(
      within(localRow as HTMLElement).getByText('编辑'),
    ).toBeInTheDocument();
    // USLAX 处于停用状态，行级开关按钮显示「启用」。
    expect(
      within(localRow as HTMLElement).getByText('启用'),
    ).toBeInTheDocument();
  });

  it('配置任一写回调时显示操作列及相应行操作', () => {
    const props = { title: '海运港口管理', items: mockItems, formFields: [] };
    const { rerender } = render(
      <MasterDataTemplate {...props} onUpdate={vi.fn()} />,
    );

    expect(
      screen.getByRole('columnheader', { name: '操作' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('编辑')).toHaveLength(mockItems.length);

    rerender(<MasterDataTemplate {...props} onToggleActive={vi.fn()} />);
    expect(
      screen.getByRole('columnheader', { name: '操作' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '停用' })).toBeInTheDocument();
    expect(screen.queryByText('编辑')).not.toBeInTheDocument();
  });

  it('首次加载期间所有统计卡显示占位，空目录加载成功后显示零值', () => {
    const props = {
      title: '海运港口管理',
      formFields: [],
      extraStats: [{ label: '覆盖国家', value: 0 }],
    };
    const { rerender } = render(<MasterDataTemplate {...props} loading />);

    const stats = within(screen.getByTestId('stat-card-grid'));
    expect(stats.getAllByText('-')).toHaveLength(4);
    expect(stats.queryByText('0')).not.toBeInTheDocument();

    rerender(
      <MasterDataTemplate {...props} items={[]} hasLoadedData loading />,
    );
    expect(stats.getAllByText('0')).toHaveLength(4);
    expect(stats.queryByText('-')).not.toBeInTheDocument();
  });

  it('首次加载失败时仅展示错误与重试，重试成功后展示列表', async () => {
    const onRefresh = vi.fn();
    const props = {
      title: '海运港口管理',
      formFields: [],
      onRefresh,
    };
    const { rerender } = render(
      <MasterDataTemplate {...props} error={new Error('网关超时')} />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('海运港口数据加载失败');
    expect(alert).toHaveTextContent('网关超时');
    expect(screen.queryByText('全部海运港口')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: /重\s*试/ }));
    expect(onRefresh).toHaveBeenCalledOnce();
    rerender(<MasterDataTemplate {...props} items={mockItems} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('CNSHG')).toBeInTheDocument();
  });

  it('已有数据刷新失败时保留旧表格和统计，单独提示刷新错误', async () => {
    const { rerender } = render(
      <MasterDataTemplate
        title="海运港口管理"
        items={mockItems}
        error="网关超时"
        formFields={[]}
      />,
    );
    expect(screen.getByText('CNSHG')).toBeInTheDocument();
    expect(screen.getByText('全部海运港口')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole('img', { name: '数据刷新失败' }));
    expect(await screen.findByText('网关超时')).toBeInTheDocument();

    rerender(
      <MasterDataTemplate
        title="海运港口管理"
        items={[]}
        hasLoadedData
        error="网关超时"
        formFields={[]}
        notice="由系统管理员统一维护与共享"
      />,
    );
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('img', { name: '维护范围说明' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: '数据刷新失败' }),
    ).toBeInTheDocument();
  });

  it('创建与编辑成功后关闭弹窗，且不重复触发列表刷新', async () => {
    const onCreate = vi.fn(async () => true).mockResolvedValueOnce(false);
    const onUpdate = vi.fn(async () => true);
    const onRefresh = vi.fn();
    renderWithApp(
      <MasterDataTemplate
        title="海运港口管理"
        items={mockItems}
        formFields={[
          {
            name: 'code',
            label: '港口代码',
            required: true,
            initialValue: 'CNSZX',
          },
        ]}
        onCreate={onCreate}
        onUpdate={onUpdate}
        onRefresh={onRefresh}
      />,
      { motion: false },
    );

    fireEvent.click(screen.getByRole('button', { name: /新增海运港口/ }));
    const createInput = await screen.findByPlaceholderText('请输入港口代码');
    expect(createInput).toHaveValue('CNSZX');
    await act(async () => fireEvent.click(screen.getByText(/确\s*[定认]/)));
    expect(onCreate).toHaveBeenCalledExactlyOnceWith({ code: 'CNSZX' });
    expect(createInput).toBeInTheDocument();
    expect(onRefresh).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText(/确\s*[定认]/));
    await waitFor(() => expect(createInput).not.toBeInTheDocument());
    expect(onCreate).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('创建成功')).toBeInTheDocument();

    const row = screen.getByText('CNSHG').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByText('编辑'));
    const editInput = await screen.findByPlaceholderText('请输入港口代码');
    expect(editInput).toHaveValue('CNSHG');
    fireEvent.change(editInput, { target: { value: 'CNSHA' } });
    fireEvent.click(screen.getByText(/确\s*[定认]/));
    await waitFor(() => expect(editInput).not.toBeInTheDocument());
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith('1', { code: 'CNSHA' });
    expect(await screen.findByText('更新成功')).toBeInTheDocument();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('服务端搜索防抖沿用最新筛选条件，外部清空和重置按钮取消待提交关键词', () => {
    vi.useFakeTimers();
    const onQueryChange = vi.fn();
    const latestOnQueryChange = vi.fn();
    const props = {
      title: '海运港口管理',
      items: mockItems,
      total: 42,
      formFields: [],
    };
    const { rerender } = render(
      <MasterDataTemplate
        {...props}
        query={{ page: 2, pageSize: 10, keyword: '上海' }}
        onQueryChange={onQueryChange}
      />,
    );
    const search = screen.getByPlaceholderText('输入代码或名称搜索...');
    expect(search).toHaveValue('上海');
    fireEvent.change(search, { target: { value: '宁' } });
    act(() => vi.advanceTimersByTime(150));
    fireEvent.change(search, { target: { value: '宁波' } });
    act(() => vi.advanceTimersByTime(150));
    rerender(
      <MasterDataTemplate
        {...props}
        query={{ page: 3, pageSize: 20, keyword: '上海', enabled: false }}
        onQueryChange={latestOnQueryChange}
      />,
    );
    expect(latestOnQueryChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(150));
    expect(onQueryChange).not.toHaveBeenCalled();
    expect(latestOnQueryChange).toHaveBeenCalledExactlyOnceWith({
      page: 1,
      pageSize: 20,
      keyword: '宁波',
      enabled: false,
    });
    // 搜索交由服务端处理，本页记录不在模板中二次过滤。
    expect(screen.getByText('CNSHG')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '北仑' } });
    rerender(
      <MasterDataTemplate
        {...props}
        query={{ page: 1, pageSize: 20 }}
        onQueryChange={latestOnQueryChange}
      />,
    );
    expect(search).toHaveValue('');
    act(() => vi.advanceTimersByTime(300));
    expect(latestOnQueryChange).toHaveBeenCalledTimes(1);

    fireEvent.change(search, { target: { value: '北仑' } });
    fireEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
    expect(search).toHaveValue('');
    act(() => vi.advanceTimersByTime(300));
    expect(latestOnQueryChange).toHaveBeenCalledTimes(2);
    expect(latestOnQueryChange).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
    });
  });
});
