import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RowAction } from './RowAction';

describe('RowAction', () => {
  it('可用时为可点击链接，危险操作为红色', () => {
    const onClick = vi.fn();
    render(
      <RowAction danger onClick={onClick}>
        删除
      </RowAction>,
    );
    const link = screen.getByText('删除');
    expect(link.tagName).toBe('A');
    expect(link).toHaveStyle({ color: '#ff4d4f' });
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('提供原因时置灰不可点击，悬停展示原因', async () => {
    const onClick = vi.fn();
    render(
      <RowAction danger onClick={onClick} disabledReason="请先反核销 WO001">
        取消
      </RowAction>,
    );
    const disabled = screen.getByText('取消');
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(disabled);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.mouseEnter(disabled);
    expect(await screen.findByText('请先反核销 WO001')).toBeInTheDocument();
  });
});
