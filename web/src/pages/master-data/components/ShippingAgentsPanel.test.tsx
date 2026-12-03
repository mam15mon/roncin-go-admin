import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MasterDataKind } from '@/enums.generated';
import ShippingAgentsPanel from './ShippingAgentsPanel';

const state = vi.hoisted(() => ({
  access: {
    isSystemWorkspace: true,
    canCreateMasterDataItems: true,
    canUpdateMasterDataItems: true,
  },
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/app/access', () => ({ useAccess: () => state.access }));
vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListAllItems: state.list,
  masterDataServiceCreateItem: state.create,
  masterDataServiceUpdateItem: state.update,
}));

const agent: API.MasterDataItem = {
  id: 'agent-1',
  code: 'HGJ-1',
  name: '上海船代',
  nameEn: 'Shanghai Agent',
  enabled: true,
  source: 'seed',
  sortOrder: 10,
};

function renderPanel() {
  return renderWithApp(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <ShippingAgentsPanel />
    </ConfigProvider>,
  );
}

describe('船代公共主数据维护', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.access = {
      isSystemWorkspace: true,
      canCreateMasterDataItems: true,
      canUpdateMasterDataItems: true,
    };
    state.list.mockResolvedValue({ data: [agent] });
    state.create.mockResolvedValue({ data: { ...agent, id: 'agent-new' } });
    state.update.mockResolvedValue({ data: agent });
  });

  it.each([
    { system: false, write: true, notice: true },
    { system: true, write: false, notice: false },
  ])('工作台与权限共同限制写入口：%s', async ({ system, write, notice }) => {
    state.access = {
      isSystemWorkspace: system,
      canCreateMasterDataItems: write,
      canUpdateMasterDataItems: write,
    };
    renderPanel();
    expect(await screen.findByText('HGJ-1')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '操作' })).toBeNull();
    expect(screen.queryByRole('button', { name: /新增船代/ })).toBeNull();
    expect(screen.queryByText('编辑')).toBeNull();
    expect(screen.queryByText('停用')).toBeNull();
    // 维护范围说明以表头 ⓘ 悬停显示。
    expect(Boolean(screen.queryByRole('img', { name: '维护范围说明' }))).toBe(
      notice,
    );
  });

  it('全量包含停用记录，本地翻页与搜索不再次请求', async () => {
    state.list.mockResolvedValue({
      data: Array.from({ length: 29 }, (_, index) => ({
        ...agent,
        id: `agent-${index}`,
        code: `HGJ-${index + 1}`,
        name: `船代${index + 1}`,
        // 模拟 ProtoJSON：首条零排序、停用记录 false 均不输出字段。
        sortOrder: index === 0 ? undefined : index,
        enabled: index === 28 ? undefined : true,
      })),
    });
    renderPanel();
    expect(await screen.findByText('HGJ-20')).toBeInTheDocument();
    expect(screen.getByText('HGJ-1')).toBeInTheDocument();
    expect(screen.queryByText('HGJ-21')).not.toBeInTheDocument();
    expect(screen.queryByTitle('3')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle('2'));
    expect(await screen.findByText('HGJ-29')).toBeInTheDocument();
    expect(screen.getByText('船代29')).toBeInTheDocument();
    const lastRow = screen.getByText('HGJ-29').closest('tr');
    if (!lastRow) throw new Error('缺少船代行');
    expect(within(lastRow).getByText('停用')).toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText('搜索船代编码 / 中文名称 / 英文名称...'),
      {
        target: { value: 'HGJ-29' },
      },
    );
    await waitFor(() =>
      expect(screen.queryByText('HGJ-28')).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('HGJ-29')).toBeInTheDocument();
    expect(state.list).toHaveBeenCalledExactlyOnceWith(
      { kind: MasterDataKind.MASTER_DATA_KIND_SHIPPING_AGENT },
      { signal: expect.any(AbortSignal), skipErrorHandler: true },
    );
  });

  it('首次加载失败显示错误并允许重试', async () => {
    state.list.mockRejectedValueOnce(new Error('船代目录暂不可用'));
    renderPanel();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('船代主数据加载失败');
    expect(alert).toHaveTextContent('船代目录暂不可用');
    fireEvent.click(within(alert).getByRole('button', { name: /重\s*试/ }));
    expect(await screen.findByText('HGJ-1')).toBeInTheDocument();
    expect(alert).not.toBeInTheDocument();
    expect(state.list).toHaveBeenCalledTimes(2);
  });

  it('新增失败保留弹窗与输入，成功后刷新全量列表', async () => {
    state.create.mockResolvedValueOnce(undefined);
    renderPanel();
    await screen.findByText('HGJ-1');
    expect(screen.queryByRole('columnheader', { name: '排序' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /新增船代/ }));
    const modal = await screen.findByRole('dialog');
    expect(within(modal).queryByLabelText('排序')).toBeNull();
    fireEvent.change(within(modal).getByLabelText('船代编码'), {
      target: { value: 'NEW-1' },
    });
    fireEvent.change(within(modal).getByLabelText('中文名称'), {
      target: { value: '新船代' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: /确.*定/ }));
    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    expect(within(modal).getByLabelText('中文名称')).toHaveValue('新船代');
    expect(state.list).toHaveBeenCalledOnce();
    fireEvent.click(within(modal).getByRole('button', { name: /确.*定/ }));
    await waitFor(() => expect(state.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.create).toHaveBeenLastCalledWith({
      kind: 11,
      code: 'NEW-1',
      name: '新船代',
      nameEn: '',
      source: 'manual',
      sortOrder: 100,
    });
    expect(state.list).toHaveBeenCalledTimes(2);
  });

  it('编辑与启停保持来源、原编码和排序，刷新后显示更新值', async () => {
    renderPanel();
    await screen.findByText('HGJ-1');
    fireEvent.click(screen.getByText('编辑'));
    const modal = await screen.findByRole('dialog');
    expect(within(modal).getByLabelText('船代编码')).toBeDisabled();
    expect(within(modal).queryByLabelText('排序')).toBeNull();
    fireEvent.change(within(modal).getByLabelText('中文名称'), {
      target: { value: '修改船代' },
    });
    state.list.mockResolvedValue({ data: [{ ...agent, name: '修改船代' }] });
    fireEvent.click(within(modal).getByRole('button', { name: /确.*定/ }));
    await waitFor(() => expect(state.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('修改船代')).toBeInTheDocument();
    expect(state.list).toHaveBeenCalledTimes(2);
    expect(state.update).toHaveBeenCalledWith(
      { id: 'agent-1' },
      {
        id: 'agent-1',
        kind: 11,
        name: '修改船代',
        nameEn: 'Shanghai Agent',
        source: 'seed',
        sortOrder: 10,
        enabled: true,
      },
    );
    fireEvent.click(screen.getByText('停用'));
    state.list.mockResolvedValue({
      data: [{ ...agent, name: '修改船代', enabled: false }],
    });
    const confirm = await screen.findByRole('button', { name: /确.*定/ });
    fireEvent.click(confirm);
    await waitFor(() => expect(state.update).toHaveBeenCalledTimes(2));
    expect(state.update).toHaveBeenLastCalledWith(
      { id: 'agent-1' },
      expect.objectContaining({
        name: '修改船代',
        enabled: false,
        source: 'seed',
        sortOrder: 10,
      }),
    );
    expect(await screen.findByText('启用')).toBeInTheDocument();
    await waitFor(() => expect(confirm).not.toBeVisible());
    expect(state.list).toHaveBeenCalledTimes(3);
  });
});
