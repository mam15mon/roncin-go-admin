import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatCardGrid, statCardBasis } from './StatCardGrid';

const items = Array.from({ length: 5 }, (_, index) => ({
  key: `k${index}`,
  title: `指标${index}`,
  value: index * 10,
}));

describe('StatCardGrid', () => {
  it('按卡片数平分一行，5 张卡不再留出栅格空位', () => {
    render(<StatCardGrid items={items} />);
    // 每张卡基准宽度取「(100% - 4 个间距) / 5」且可拉伸，一行恰好 5 张并铺满；
    // 浏览器内的实际宽度与换行由真实浏览器核对（测试 DOM 不解析 max/calc）。
    expect(statCardBasis(5)).toBe('max(180px, calc((100% - 48px) / 5))');
    expect(screen.getByTestId('stat-card-grid').children).toHaveLength(5);
    expect(screen.getAllByText(/^指标\d$/)).toHaveLength(5);
    expect(screen.getByText('40')).toBeInTheDocument();
  });

  it('数据未取得时显示「-」而不是零值；没有卡片时不渲染', () => {
    const { rerender } = render(<StatCardGrid items={items} pending />);
    expect(screen.getAllByText('-')).toHaveLength(5);
    expect(screen.queryByText('40')).not.toBeInTheDocument();
    rerender(<StatCardGrid items={[]} />);
    expect(screen.queryByTestId('stat-card-grid')).not.toBeInTheDocument();
  });

  it('对数字添加千分位并按精度四舍五入，字符串按原样显示', () => {
    render(
      <StatCardGrid
        items={[
          { key: 'count', title: '条目数', value: 17524 },
          { key: 'amount', title: '金额', value: 1234.567, precision: 2 },
          { key: 'rate', title: '比率', value: 0.5, precision: 2 },
          { key: 'text', title: '文本', value: '00124.50', precision: 0 },
        ]}
      />,
    );

    expect(screen.getByText('17,524')).toBeInTheDocument();
    expect(screen.getByText('1,234.57')).toBeInTheDocument();
    expect(screen.getByText('0.50')).toBeInTheDocument();
    expect(screen.getByText('00124.50')).toBeInTheDocument();
  });

  it('用独立卡片容器和前后缀元素呈现指标', () => {
    render(
      <StatCardGrid
        items={[
          {
            key: 'amount',
            title: '金额',
            value: 40,
            prefix: '¥',
            suffix: '元',
          },
        ]}
      />,
    );

    const card = screen.getByTestId('stat-card-grid').firstElementChild;
    expect(card).toHaveClass('roncin-stat-card');
    expect(card).not.toHaveClass('ant-card-small');
    expect(screen.getByText('¥')).toHaveClass('roncin-stat-card-prefix');
    expect(screen.getByText('40')).toHaveClass('roncin-stat-card-value');
    expect(screen.getByText('元')).toHaveClass('roncin-stat-card-suffix');
  });
});
