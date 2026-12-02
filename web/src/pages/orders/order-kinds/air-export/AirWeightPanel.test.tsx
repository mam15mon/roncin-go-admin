import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderBusinessType } from '@/enums.generated';
import {
  airWeightServiceConfirmAirWeight,
  airWeightServicePreviewAirWeight,
} from '@/services/roncin/airWeightService';
import AirWeightPanel from './AirWeightPanel';

vi.mock('@/services/roncin/airWeightService', () => ({
  airWeightServicePreviewAirWeight: vi.fn(),
  airWeightServiceConfirmAirWeight: vi.fn(),
  airWeightServiceListAirWeightConfirmations: vi
    .fn()
    .mockResolvedValue({ data: [], total: 0 }),
}));
const preview = vi.mocked(airWeightServicePreviewAirWeight);
const confirm = vi.mocked(airWeightServiceConfirmAirWeight);

describe('空运重量参考与人工确认', () => {
  beforeEach(() => {
    preview.mockReset();
    confirm.mockReset();
    preview.mockResolvedValue({
      data: {
        scope: 'ORDER',
        targetId: 'order',
        source: 'ACTUAL',
        inputFingerprint: 'fp-new',
        available: true,
        grossWeightKg: '100',
        volumeCbm: '1.2',
        volumetricWeightKg: '200',
        bubbleDifferenceKg: '100',
        sharedBubbleWeightKg: '100',
        suggestedChargeableWeightKg: '200',
        currentConfirmation: {
          id: 'old',
          version: '2',
          confirmedWeightKg: '125',
        },
        confirmationStale: true,
      },
    });
  });

  it('输入变化保留旧确认值与过期提示，调整确认携带当前指纹和确认版本', async () => {
    confirm.mockResolvedValue({ success: true, data: { id: 'new' } });
    renderWithApp(<AirWeightPanel scope="ORDER" targetId="order" canUpdate />);
    expect(await screen.findByText('确认依据已变化')).toBeInTheDocument();
    const ruleRow = screen
      .getByRole('radiogroup', { name: '重量货量来源' })
      .closest('[style*="row-gap: 4px"]');
    expect(ruleRow?.children).toHaveLength(4);
    expect(ruleRow?.children[0]).toHaveTextContent('货量来源');
    ['体积重除数', '分泡分子', '分泡分母'].forEach((name, index) => {
      expect(ruleRow?.children[index + 1]).toContainElement(
        screen.getByRole('spinbutton', { name }),
      );
      expect(ruleRow?.children[index + 1]).not.toHaveStyle({
        gridColumn: 'span 2',
      });
    });
    expect(screen.getByText('125')).toBeInTheDocument();
    expect(screen.getAllByText('200').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '确认或调整计费重' }));
    fireEvent.change(await screen.findByLabelText('最终确认重量（KG）'), {
      target: { value: '130' },
    });
    fireEvent.change(screen.getByLabelText('确认依据 / 调整原因'), {
      target: { value: '客户确认' },
    });
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          inputFingerprint: 'fp-new',
          expectedVersion: '2',
          confirmedWeightKg: '130',
          reason: '客户确认',
          scope: 'ORDER',
          source: 'ACTUAL',
        }),
      ),
    );
  });

  it.each(['ORDER', 'MASTER'] as const)(
    'AI %s参考与历史独立，只读不出现确认按钮，计划来源不自动确认',
    async (scope) => {
      const view = renderWithApp(
        <AirWeightPanel
          scope={scope}
          targetId="ai-target"
          businessType={OrderBusinessType.BUSINESS_TYPE_AI}
          canUpdate={false}
        />,
      );
      expect(await screen.findByText('确认依据已变化')).toBeVisible();
      expect(preview).toHaveBeenCalledWith(
        expect.objectContaining({
          scope,
          targetId: 'ai-target',
          source: 'ACTUAL',
        }),
        expect.anything(),
      );
      expect(
        screen.queryByRole('button', { name: '确认或调整计费重' }),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('radio', { name: '订单委托货量' }));
      await waitFor(() =>
        expect(preview).toHaveBeenCalledWith(
          expect.objectContaining({
            scope,
            targetId: 'ai-target',
            source: 'PLANNED',
          }),
          expect.anything(),
        ),
      );
      expect(
        view.queryClient
          .getQueryCache()
          .findAll({ queryKey: ['air-weight', 'preview'] })
          .every(
            (query) =>
              query.queryKey[2] &&
              typeof query.queryKey[2] === 'object' &&
              'businessType' in query.queryKey[2] &&
              query.queryKey[2].businessType ===
                OrderBusinessType.BUSINESS_TYPE_AI,
          ),
      ).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    },
  );

  it('重查失败隐藏旧参考，不能继续确认缓存结果', async () => {
    renderWithApp(<AirWeightPanel scope="ORDER" targetId="order" canUpdate />);
    await screen.findByRole('button', { name: '确认或调整计费重' });
    preview.mockRejectedValueOnce(new Error('读取失败'));
    fireEvent.click(screen.getByRole('button', { name: '重新核对' }));
    await screen.findByText('重量参考加载失败');
    expect(
      screen.queryByRole('button', { name: '确认或调整计费重' }),
    ).not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });
});
