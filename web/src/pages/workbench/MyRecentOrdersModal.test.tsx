import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MyRecentOrdersModal from './MyRecentOrdersModal';

const { request, push } = vi.hoisted(() => ({
  request: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/services/roncin/workbenchService', () => ({
  workbenchServiceListMyRecentOrders: request,
}));
vi.mock('@/router/history', () => ({ history: { push } }));

it('向服务端申请下一页并按返回业务类型打开详情', async () => {
  request.mockImplementation(({ page }: { page: number }) =>
    Promise.resolve({
      success: true,
      total: '22',
      data:
        page === 1
          ? [{ orderId: 'a', orderNo: 'SE-001', businessType: 'SE' }]
          : [
              {
                orderId: 'b',
                orderNo: 'AI-002',
                businessType: 'AI',
                orderDate: '2026-12-03',
              },
            ],
    }),
  );
  const onClose = vi.fn();
  renderWithApp(<MyRecentOrdersModal onClose={onClose} />, { motion: false });
  const dialog = within(
    await screen.findByRole('dialog', { name: '我的全部协作订单' }),
  );
  expect(await dialog.findByText('SE-001')).toBeInTheDocument();
  expect(request).toHaveBeenNthCalledWith(1, { page: 1, pageSize: 20 });
  fireEvent.click(dialog.getByTitle('2'));
  expect(await dialog.findByText('AI-002')).toBeInTheDocument();
  expect(dialog.getByText('2026-12-03')).toBeInTheDocument();
  expect(dialog.queryByText('SE-001')).toBeNull();
  expect(request).toHaveBeenNthCalledWith(2, { page: 2, pageSize: 20 });
  fireEvent.click(dialog.getByRole('button', { name: '订单详情' }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(push).toHaveBeenCalledWith('/orders/air-import/b');
});
