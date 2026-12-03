import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  masterDataServiceListPorts,
  masterDataServiceListShippingLines,
} from '@/services/roncin/masterDataService';
import PortsPanel from './PortsPanel';
import ShippingLinesPanel from './ShippingLinesPanel';

vi.mock('@/services/roncin/masterDataService', () => ({
  masterDataServiceListPorts: vi.fn(),
  masterDataServiceListShippingLines: vi.fn(),
  masterDataServiceCreatePort: vi.fn(),
  masterDataServiceUpdatePort: vi.fn(),
  masterDataServiceCreateShippingLine: vi.fn(),
  masterDataServiceUpdateShippingLine: vi.fn(),
}));

const port: API.Port = {
  id: 'port-1',
  source: 'seed',
  unLocode: 'CNSHG',
  nameZh: '上海港',
  nameEn: 'SHANGHAI',
  countryCode: 'CN',
  transportModes: ['SEA', 'RAIL'],
  enabled: true,
};
const shippingLine: API.ShippingLine = {
  id: 'shipping-line-1',
  source: 'seed',
  scacCode: 'COSU',
  nameZh: '中远',
  nameEn: 'COSCO',
  countryCode: 'CN',
  alliance: 'Ocean Alliance',
  enabled: true,
};

const listPorts = vi.mocked(masterDataServiceListPorts);
const listShippingLines = vi.mocked(masterDataServiceListShippingLines);

describe('服务端分页主数据面板', () => {
  beforeEach(() => {
    listPorts.mockReset().mockImplementation(async ({ enabled, keyword }) => ({
      data: [port],
      total: enabled === true ? 78 : enabled === false ? 15 : keyword ? 27 : 93,
    }));
    listShippingLines
      .mockReset()
      .mockImplementation(async ({ enabled, keyword }) => ({
        data: [shippingLine],
        total:
          enabled === true ? 78 : enabled === false ? 15 : keyword ? 27 : 93,
      }));
  });

  it.each([
    { entity: '港口', code: 'CNSHG', Panel: PortsPanel },
    { entity: '船司', code: 'COSU', Panel: ShippingLinesPanel },
  ])(
    '$entity只展示筛选结果和两项全目录计数',
    async ({ entity, code, Panel }) => {
      renderWithApp(<Panel />, { motion: false });

      expect(await screen.findByText(code)).toBeInTheDocument();
      const grid = screen.getByTestId('stat-card-grid');
      expect(within(grid).getByText('93')).toBeInTheDocument();
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: code },
      });

      await waitFor(() => {
        expect(grid.children).toHaveLength(3);
        expect(grid.children[0]).toHaveTextContent(`筛选结果${entity}27`);
        expect(grid.children[1]).toHaveTextContent('全目录启用中78');
        expect(grid.children[2]).toHaveTextContent('全目录已停用15');
      });
      expect(screen.getByText('全部状态')).toBeInTheDocument();
      expect(screen.queryByText('全部国家')).not.toBeInTheDocument();
      expect(screen.queryByText('全部联盟')).not.toBeInTheDocument();
    },
  );

  it('港口首次加载失败时显示错误，点击重试后恢复列表', async () => {
    listPorts.mockRejectedValueOnce(new Error('网关超时'));
    renderWithApp(<PortsPanel />, { motion: false });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('海运港口主数据加载失败');
    expect(alert).toHaveTextContent('网关超时');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: /重\s*试/ }));

    expect(await screen.findByText('CNSHG')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
