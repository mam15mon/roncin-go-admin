import { cleanup, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MasterDataPage from './index';

// Mock access & hooks（新模块源：@/app/access、@/router/history、react-router）
vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canReadMasterDataPorts: true,
    canReadMasterDataAirports: true,
    canReadMasterDataAirlines: true,
    canReadMasterDataShippingLines: true,
    canReadMasterDataItems: true,
    canReadMasterDataAdministrativeRegions: true,
    canReadMasterDataCurrencies: true,
  }),
}));

vi.mock('@/router/history', () => ({
  history: {
    replace: vi.fn(),
  },
}));

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {
    ...actual,
    useLocation: () => ({
      pathname: '/master-data',
      search: '',
    }),
  };
});

// Mock sub-panels to isolate test
vi.mock('./components/PortsPanel', () => ({
  default: () => <div data-testid="ports-panel">海运港口面板</div>,
}));
vi.mock('./components/AirportsPanel', () => ({
  default: () => <div data-testid="airports-panel">空运机场面板</div>,
}));
vi.mock('./components/AirlinesPanel', () => ({
  default: () => <div data-testid="airlines-panel">航空公司面板</div>,
}));
vi.mock('./components/ShippingLinesPanel', () => ({
  default: () => <div data-testid="shipping-lines-panel">船公司面板</div>,
}));
vi.mock('./components/ShippingAgentsPanel', () => ({
  default: () => <div data-testid="shipping-agents-panel">船代面板</div>,
}));
vi.mock('./components/CountriesPanel', () => ({
  default: () => <div data-testid="countries-panel">国家与地区面板</div>,
}));
vi.mock('./components/CitiesPanel', () => ({
  default: () => <div data-testid="cities-panel">城市与区划面板</div>,
}));
vi.mock('./components/CurrenciesPanel', () => ({
  default: () => <div data-testid="currencies-panel">货币与币种面板</div>,
}));

describe('MasterDataPage (主数据中心多Tab模板)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('正确渲染主数据中心标题、副标题与8个业务Tab', () => {
    render(<MasterDataPage />);

    expect(screen.getByText('货代主数据管理中心')).toBeInTheDocument();
    expect(
      screen.getByText(
        '统一维护全球港口五字码、机场三字码、航司二字码、船司 SCAC、船代、国家城市及货币币种基础资料',
      ),
    ).toBeInTheDocument();

    const tabs = [
      ['海运港口', 'compass'],
      ['空运机场', 'send'],
      ['航空公司', 'rocket'],
      ['船公司', 'cluster'],
      ['船代', 'team'],
      ['国家与地区', 'global'],
      ['城市区划', 'environment'],
      ['货币币种', 'dollar'],
    ];
    expect(screen.getAllByRole('tab')).toHaveLength(tabs.length);
    for (const [label, icon] of tabs) {
      const tab = screen.getByRole('tab', { name: new RegExp(label) });
      expect(within(tab).getByRole('img', { name: icon })).toBeInTheDocument();
    }

    // 默认展示 ports
    expect(screen.getByTestId('ports-panel')).toBeInTheDocument();
  });
});
