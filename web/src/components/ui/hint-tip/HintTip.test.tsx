import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HintTip, ReasonButton } from './HintTip';

describe('HintTip / ReasonButton', () => {
  it('ⓘ 图标悬停显示标题与正文', async () => {
    render(<HintTip title="账单已有发票" content="请先撤销发票" />);
    fireEvent.mouseEnter(screen.getByRole('img', { name: '账单已有发票' }));
    await waitFor(() =>
      expect(screen.getByText('请先撤销发票')).toBeInTheDocument(),
    );
  });

  it('有原因时按钮置灰不触发点击，悬停说明原因；无原因时正常点击', async () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <ReasonButton disabledReason="请先撤销发票" onClick={onClick}>
        添加费用
      </ReasonButton>,
    );
    const button = screen.getByRole('button', { name: '添加费用' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.mouseEnter(button.parentElement as HTMLElement);
    await waitFor(() =>
      expect(screen.getByText('请先撤销发票')).toBeInTheDocument(),
    );
    rerender(<ReasonButton onClick={onClick}>添加费用</ReasonButton>);
    fireEvent.click(screen.getByRole('button', { name: '添加费用' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
