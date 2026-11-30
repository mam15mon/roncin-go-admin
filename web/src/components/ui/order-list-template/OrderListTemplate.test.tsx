import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ConfigProvider } from 'antd';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShipmentType } from '@/enums.generated';
import { OrderListSearchFilter } from './OrderListSearchFilter';
import { OrderListTemplate } from './OrderListTemplate';
import { OrderListToolbar } from './OrderListToolbar';
import type { OrderListItem } from './types';

// Mock matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

describe('OrderListTemplate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('不渲染面包屑和状态切签，并正确渲染标题、工具栏与数据表格', async () => {
    const mockQuery = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'order-1',
          orderNo: 'ORD202608260001',
          isLocked: true,
          customerName: '阿里巴巴国际站',
          customerReferenceNo: 'CUST-REF-888',
          vesselVoyage: 'COSCO STAR / 024W',
          masterBlNo: 'COSU632189472',
          originPortName: '上海港',
          originPortCode: 'CNSHA',
          destinationPortName: '洛杉矶港',
          destinationPortCode: 'USLAX',
          containerSummary: '2×40HQ',
          grossWeightKg: 18500,
          volumeCbm: 68,
          operatorName: '张强',
          operatorBranch: '上海分公司',
          stage: ['已退关', '已完结'],
          statusName: '已配舱',
          abnormalLevel: 'high',
          rawRecord: { shipmentType: ShipmentType.SHIPMENT_TYPE_LCL },
        } as OrderListItem,
        {
          id: 'order-2',
          orderNo: 'ORD202608260002',
          stage: ['正常运作'],
        } as OrderListItem,
      ],
      total: 2,
      success: true,
    });

    const { container } = render(
      <ConfigProvider theme={{ token: { motion: false } }}>
        <OrderListTemplate
          onOpenFees={vi.fn()}
          title="海运出口订单"
          subTitle="海运整箱与拼箱出口业务调度"
          queryOrders={mockQuery}
          onCreateOrder={vi.fn()}
          options={{ transportMode: 'sea' }}
        />
      </ConfigProvider>,
    );

    expect(screen.getByText('海运出口订单')).toBeInTheDocument();
    expect(container.querySelector('.ant-breadcrumb')).not.toBeInTheDocument();
    expect(container.querySelector('.ant-tabs')).not.toBeInTheDocument();
    expect(screen.queryByText('全部订单')).not.toBeInTheDocument();
    expect(screen.queryByText('待订舱')).not.toBeInTheDocument();
    expect(screen.getByText('新增海运出口订单')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /刷新/ })).toBeEnabled();
    expect(screen.queryByText('批量维护标签')).not.toBeInTheDocument();
    expect(screen.queryByText('批量操作')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('ORD202608260001')).toBeInTheDocument();
      expect(screen.getByText('阿里巴巴国际站')).toBeInTheDocument();
      expect(screen.getByText('COSCO STAR / 024W')).toBeInTheDocument();
      expect(screen.getByText('COSU632189472')).toBeInTheDocument();
    });

    expect(
      screen.getByRole('columnheader', { name: '操作进度' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: '订单状态' }),
    ).not.toBeInTheDocument();
    const orderRow = screen.getByText('ORD202608260001').closest('tr');
    expect(orderRow).not.toBeNull();
    const row = within(orderRow as HTMLElement);
    const orderNumberCell = row.getByText('ORD202608260001').closest('td');
    expect(
      orderNumberCell?.querySelector('.roncin-order-number-lock'),
    ).toHaveAttribute('aria-hidden', 'true');
    expect(row.getByText('ORD202608260001')).toHaveAccessibleName(
      'ORD202608260001，已锁定',
    );
    expect(
      screen
        .getByText('ORD202608260002')
        .closest('td')
        ?.querySelector('.roncin-order-number-lock'),
    ).toBeNull();
    const operatorCell = row.getByText('张强').closest('td');
    expect(operatorCell).toHaveTextContent(/^张强$/);
    expect(row.queryByText(/上海分公司/)).not.toBeInTheDocument();
    const unassignedRow = screen.getByText('ORD202608260002').closest('tr');
    expect(
      unassignedRow?.cells[(operatorCell as HTMLTableCellElement).cellIndex],
    ).toHaveTextContent(/^-$/);
    const processCell = row.getByText('已退关').closest('td');
    expect(processCell).not.toBeNull();
    expect(
      within(processCell as HTMLElement).getByText('已完结'),
    ).toBeVisible();
    expect(row.getByText('已配舱')).toBeVisible();
    expect(row.getByText('异常')).toBeVisible();
    expect(row.queryByText('异常挂起')).not.toBeInTheDocument();

    const checkbox = row.getByRole('checkbox');
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.queryByText('取消选择')).not.toBeInTheDocument();
    expect(container.querySelector('.ant-pro-table-alert')).toBeNull();
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();

    fireEvent.mouseEnter(row.getByRole('button', { name: /更多/ }));
    const feesAction = await screen.findByText('费用核算');
    await waitFor(() => expect(feesAction).toBeVisible());
    expect(screen.queryByText('自拼汇总')).not.toBeInTheDocument();
    expect(screen.queryByText('协作人员')).not.toBeInTheDocument();
    expect(screen.queryByText('履约里程碑')).not.toBeInTheDocument();
    expect(screen.queryByText('流转状态')).not.toBeInTheDocument();
  });

  it('异常入口仅在提供查看回调时出现，并打开选中订单', async () => {
    const order = {
      id: 'order-readable',
      orderNo: 'SE-READABLE',
      stage: ['正常运作'],
    } as OrderListItem;
    const onOpenAbnormal = vi.fn();
    const queryOrders = vi.fn().mockResolvedValue({
      data: [order],
      total: 1,
      success: true,
    });
    const view = render(
      <OrderListTemplate
        queryOrders={queryOrders}
        onOpenAbnormal={onOpenAbnormal}
      />,
    );
    await screen.findByText('SE-READABLE');
    fireEvent.mouseEnter(screen.getByRole('button', { name: /更多/ }));
    fireEvent.click(await screen.findByText('异常情况'));
    expect(onOpenAbnormal).toHaveBeenCalledWith(
      expect.objectContaining({ id: order.id }),
    );

    view.unmount();
    render(<OrderListTemplate queryOrders={queryOrders} />);
    await screen.findByText('SE-READABLE');
    fireEvent.mouseEnter(screen.getByRole('button', { name: /更多/ }));
    await screen.findByText('集装箱管理');
    expect(screen.queryByText('费用核算')).not.toBeInTheDocument();
    expect(screen.queryByText('异常情况')).not.toBeInTheDocument();
  });
});

describe('订单列表批量操作', () => {
  afterEach(() => {
    cleanup();
  });

  it('选中订单后保留刷新和选择提示且没有业务标签入口', () => {
    const selectedRows = [
      { id: 'order-1', orderNo: 'SE-001' } as OrderListItem,
    ];
    render(
      <OrderListToolbar selectedRows={selectedRows} onRefresh={vi.fn()} />,
    );

    expect(screen.getByRole('button', { name: /刷新/ })).toBeEnabled();
    expect(screen.queryByText('批量维护标签')).not.toBeInTheDocument();
    expect(screen.queryByText('批量操作')).not.toBeInTheDocument();
  });
});

describe('OrderListSearchFilter', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('提交复合单号类型和关键词', async () => {
    const onSearch = vi.fn();
    render(<OrderListSearchFilter onSearch={onSearch} onReset={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText('输入单号'), {
      target: { value: 'SE202608280001' },
    });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));

    await waitFor(() => {
      expect(onSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          numberType: 'order',
          numberKeyword: 'SE202608280001',
        }),
        {},
      );
    });
  });

  it('提供客户业务号与 Booking No 筛选类型', () => {
    render(<OrderListSearchFilter onSearch={vi.fn()} onReset={vi.fn()} />);

    const numberTypeSelect = document.querySelector('#numberType');
    expect(numberTypeSelect).not.toBeNull();
    fireEvent.mouseDown(numberTypeSelect as HTMLElement);

    expect(screen.getByText('客户业务号')).toBeInTheDocument();
    expect(screen.getByText('Booking No')).toBeInTheDocument();
  });

  it('展开全量筛选并按服务端方式加载动态候选项', async () => {
    const loadPorts = vi.fn().mockResolvedValue([]);
    const loadPartners = vi.fn().mockResolvedValue([]);
    const loadCarriers = vi.fn().mockResolvedValue([]);
    const loadPersonnel = vi.fn().mockResolvedValue([]);
    render(
      <OrderListSearchFilter
        onSearch={vi.fn()}
        onReset={vi.fn()}
        options={{ loadPorts, loadPartners, loadCarriers, loadPersonnel }}
      />,
    );

    await waitFor(() => {
      expect(loadPorts).toHaveBeenCalled();
      expect(loadPartners).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole('button', { name: /展开更多筛选/ }));

    expect(screen.getByText('创建时间')).toBeInTheDocument();
    expect(screen.getByText('ETA（预计到港时间）')).toBeInTheDocument();
    expect(screen.getByText('订单状态时间')).toBeInTheDocument();
    expect(screen.getByText('订单锁定时间')).toBeInTheDocument();
    expect(screen.getByText('船公司')).toBeInTheDocument();
    expect(screen.getByText('操作人员')).toBeInTheDocument();
    expect(screen.getByText('业务人员')).toBeInTheDocument();
    expect(screen.getByText('客服人员')).toBeInTheDocument();
    expect(screen.getByText('订单创建人员')).toBeInTheDocument();
    expect(screen.queryByText('订单标签')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(loadPorts).toHaveBeenCalled();
      expect(loadPartners).toHaveBeenCalled();
      expect(loadCarriers).toHaveBeenCalled();
      expect(loadPersonnel).toHaveBeenCalledTimes(1);
    });
  });
});
