import { createTestQueryClient } from '@root/tests/queryClientTestUtils';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MasterDataKind } from '@/enums.generated';

// 组织身份与权限判定统一走 @/app/access 的 useAccess（access.ts 契约），
// 测试通过 hoisted 可变对象切换系统管理 / 非系统管理视角。
const accessRef = vi.hoisted(() => ({
  current: {} as Record<string, boolean>,
}));

vi.mock('@/app/access', () => ({
  useAccess: () => accessRef.current,
}));

const mockListAllItems = vi.hoisted(() => vi.fn());
const mockUpdateItem = vi.hoisted(() => vi.fn());
const mockListPorts = vi.hoisted(() => vi.fn());

vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListAllItems: mockListAllItems,
  masterDataServiceCreateItem: vi.fn(),
  masterDataServiceUpdateItem: mockUpdateItem,
  masterDataServiceListPorts: mockListPorts,
  masterDataServiceCreatePort: vi.fn(),
  masterDataServiceUpdatePort: vi.fn(),
}));

import CountriesPanel from './CountriesPanel';
import PortsPanel from './PortsPanel';

const countryItems = [
  {
    id: 'country-1',
    code: 'CN',
    name: '中国',
    nameEn: 'China',
    enabled: true,
    source: 'seed',
    sortOrder: 100,
    attributes: { continent: '亚洲', currencyCode: 'CNY' },
  },
  {
    id: 'country-2',
    code: 'US',
    name: '美国',
    nameEn: 'United States',
    enabled: true,
    source: 'seed',
    sortOrder: 100,
    attributes: { continent: '北美洲', currencyCode: 'USD' },
  },
];

const portItems = [
  {
    // 共享港口
    id: 'port-1',
    unLocode: 'CNSHG',
    nameZh: '上海港',
    nameEn: 'SHANGHAI',
    countryCode: 'CN',
    transportModes: ['SEA'],
    enabled: true,
    source: 'seed',
    sortOrder: 100,
  },
  {
    // 另一个共享港口
    id: 'port-2',
    unLocode: 'CNZJG',
    nameZh: '张家港港',
    nameEn: 'ZHANGJIAGANG',
    countryCode: 'CN',
    transportModes: ['SEA'],
    enabled: true,
    source: 'manual',
    sortOrder: 100,
  },
];

function renderPanel(ui: React.ReactElement) {
  // 面板数据层已迁移 React Query：每用例独立 QueryClient，防止缓存串味。
  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <App>{ui}</App>
    </QueryClientProvider>,
  );
}

describe('公共主数据按工作台控制维护入口', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAllItems.mockResolvedValue({ data: countryItems, total: 2 });
    mockListPorts.mockResolvedValue({ data: portItems, total: 2 });
  });

  afterEach(() => {
    cleanup();
  });

  it('国家和港口省略零排序及停用字段时仍展示记录', async () => {
    accessRef.current = { isSystemWorkspace: true };
    mockListAllItems.mockResolvedValue({
      data: [{ id: 'country-zero', code: 'CN', name: '中国', source: 'seed' }],
      total: 1,
    });
    mockListPorts.mockResolvedValue({
      data: [
        {
          id: 'port-zero',
          unLocode: 'CNSHG',
          nameEn: 'SHANGHAI',
          countryCode: 'CN',
          source: 'seed',
        },
      ],
      total: 1,
    });
    renderPanel(
      <>
        <CountriesPanel />
        <PortsPanel />
      </>,
    );

    for (const label of ['中国', 'CNSHG']) {
      const row = (await screen.findByText(label)).closest('tr');
      if (!row) throw new Error('缺少主数据行');
      expect(within(row).getByText('停用')).toBeInTheDocument();
    }
  });

  it('A 型页签：非系统管理组织显示系统管理维护横幅并隐藏全部写按钮', async () => {
    accessRef.current = {
      isSystemWorkspace: false,
      canCreateMasterDataItems: true,
      canUpdateMasterDataItems: true,
    };
    renderPanel(<CountriesPanel />);

    await waitFor(() => expect(screen.getByText('CN')).toBeInTheDocument());
    expect(
      screen.getByRole('img', { name: '维护范围说明' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /新增国家与地区/ })).toBeNull();
    expect(screen.queryByText('编辑')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: '操作' })).toBeNull();
  });

  it('国家与地区按大洲在本地筛选，统计仍使用全量数据', async () => {
    accessRef.current = { isSystemWorkspace: true };
    renderPanel(<CountriesPanel />);

    expect(await screen.findByText('CN')).toBeInTheDocument();
    expect(screen.getByText('US')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText('全部大洲'));
    fireEvent.click(
      await screen.findByText('北美洲', {
        selector: '.ant-select-item-option-content',
      }),
    );

    expect(screen.queryByText('CN')).not.toBeInTheDocument();
    expect(screen.getByText('US')).toBeInTheDocument();
    expect(
      screen.getByText('亚洲国家与地区').closest('.roncin-stat-card'),
    ).toHaveTextContent('亚洲国家与地区1');
    expect(mockListAllItems).toHaveBeenCalledExactlyOnceWith(
      { kind: MasterDataKind.MASTER_DATA_KIND_COUNTRY },
      { signal: expect.any(AbortSignal), skipErrorHandler: true },
    );
  });

  it('A 型页签：系统管理组织且持有写权限时入口正常且无横幅', async () => {
    accessRef.current = {
      isSystemWorkspace: true,
      canCreateMasterDataItems: true,
      canUpdateMasterDataItems: true,
    };
    renderPanel(<CountriesPanel />);

    await waitFor(() => expect(screen.getByText('CN')).toBeInTheDocument());
    expect(screen.queryByText('由系统管理员统一维护与共享')).toBeNull();
    expect(
      screen.getByRole('button', { name: /新增国家与地区/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('编辑')).toHaveLength(countryItems.length);
  });

  it('切换国家启停时保留大洲和货币，并允许可选字段省略', async () => {
    accessRef.current = {
      isSystemWorkspace: true,
      canUpdateMasterDataItems: true,
    };
    const [china] = countryItems;
    const unclassified = {
      id: 'country-unclassified',
      code: 'AQ',
      name: '南极洲',
      source: 'seed',
    };
    mockListAllItems.mockResolvedValue({ data: [china, unclassified] });
    mockUpdateItem
      .mockResolvedValueOnce({ data: { ...china, enabled: false } })
      .mockResolvedValueOnce({ data: { ...unclassified, enabled: true } });
    renderPanel(<CountriesPanel />);

    const chinaRow = await screen.findByRole('row', { name: /中国/ });
    fireEvent.click(within(chinaRow).getByRole('button', { name: /停\s*用/ }));
    fireEvent.click(await screen.findByRole('button', { name: /确\s*定/ }));
    await waitFor(() => expect(mockListAllItems).toHaveBeenCalledTimes(2));
    expect(mockUpdateItem).toHaveBeenNthCalledWith(
      1,
      { id: china.id },
      expect.objectContaining({ enabled: false, attributes: china.attributes }),
    );

    const antarcticaRow = screen.getByRole('row', { name: /南极洲/ });
    fireEvent.click(
      within(antarcticaRow).getByRole('button', { name: /启\s*用/ }),
    );
    const confirmation = await screen.findByText('确定要启用【南极洲】吗？');
    const popover = confirmation.closest('.ant-popover');
    if (!(popover instanceof HTMLElement)) throw new Error('缺少启停确认框');
    fireEvent.click(within(popover).getByRole('button', { name: /确\s*定/ }));
    await waitFor(() => expect(mockListAllItems).toHaveBeenCalledTimes(3));
    expect(mockUpdateItem).toHaveBeenNthCalledWith(
      2,
      { id: unclassified.id },
      expect.objectContaining({ enabled: true, attributes: {} }),
    );
  });

  it('A 型页签：系统管理组织但无写权限码时同样隐藏写按钮', async () => {
    accessRef.current = {
      isSystemWorkspace: true,
      canCreateMasterDataItems: false,
      canUpdateMasterDataItems: false,
    };
    renderPanel(<CountriesPanel />);

    await waitFor(() => expect(screen.getByText('CN')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /新增国家与地区/ })).toBeNull();
    expect(screen.queryByText('编辑')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: '操作' })).toBeNull();
  });

  it('公司只读共享港口，不显示新增或编辑入口', async () => {
    accessRef.current = {
      isSystemWorkspace: false,
      canCreateMasterDataPorts: true,
      canUpdateMasterDataPorts: true,
    };
    renderPanel(<PortsPanel />);
    await waitFor(() => expect(screen.getByText('CNSHG')).toBeInTheDocument());
    expect(
      screen.getByRole('img', { name: '维护范围说明' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /新增海运港口/ })).toBeNull();
    expect(screen.queryByText('编辑')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: '操作' })).toBeNull();
    expect(screen.queryByText('归属')).toBeNull();
  });

  it('系统管理有权限时可维护全部公共港口', async () => {
    accessRef.current = {
      isSystemWorkspace: true,
      canCreateMasterDataPorts: true,
      canUpdateMasterDataPorts: true,
    };
    renderPanel(<PortsPanel />);

    await waitFor(() => expect(screen.getByText('CNSHG')).toBeInTheDocument());
    expect(screen.queryByText('由系统管理员统一维护与共享')).toBeNull();
    expect(screen.getAllByText('编辑')).toHaveLength(portItems.length);
  });
});
