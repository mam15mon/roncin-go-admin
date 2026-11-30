import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  partnerServiceListPartnerShippingPresets,
  partnerServiceUnlinkPartnerShippingPreset,
  partnerServiceUpdatePartnerShippingPreset,
} from '@/services/roncin/partnerService';
import ShippingPresetSection from './ShippingPresetSection';

vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceListPartnerShippingPresets: vi.fn(),
  partnerServiceCreatePartnerShippingPreset: vi.fn(),
  partnerServiceUpdatePartnerShippingPreset: vi.fn(),
  partnerServiceUnlinkPartnerShippingPreset: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());

it.each([undefined, false, true])(
  '预设 enabled=%s 展示实际状态',
  async (enabled) => {
    vi.mocked(partnerServiceListPartnerShippingPresets).mockResolvedValue({
      data: [
        {
          id: 'preset-wire',
          title: '状态测试预设',
          presetType: 1,
          party: { companyName: '测试收发主体' },
          ...(enabled === undefined ? {} : { enabled }),
        },
      ],
    });
    renderWithApp(
      <ShippingPresetSection
        partnerId="partner"
        canCreate={false}
        canUpdate={false}
      />,
    );
    await waitFor(() =>
      expect(partnerServiceListPartnerShippingPresets).toHaveBeenCalledOnce(),
    );
    expect(await screen.findByText('状态测试预设')).toBeInTheDocument();
    if (enabled === true)
      expect(screen.queryByText('已停用')).not.toBeInTheDocument();
    else expect(screen.getByText('已停用')).toBeInTheDocument();
  },
);

it('共用预设只有客商编辑权时只发送本客商的默认标记或解除关联', async () => {
  const item = {
    id: 'shared',
    title: '共享发货人',
    presetType: 1,
    shared: true,
    enabled: true,
  };
  vi.mocked(partnerServiceListPartnerShippingPresets).mockResolvedValue({
    data: [item],
  });
  vi.mocked(partnerServiceUpdatePartnerShippingPreset).mockResolvedValue({
    data: { ...item, isDefault: true },
  });
  vi.mocked(partnerServiceUnlinkPartnerShippingPreset).mockResolvedValue({
    success: true,
  });
  renderWithApp(<ShippingPresetSection partnerId="partner" canUpdate />);
  expect(await screen.findByText('共享发货人')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '编辑' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '停用' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '设为本单位默认' }));
  await waitFor(() =>
    expect(partnerServiceUpdatePartnerShippingPreset).toHaveBeenCalledWith(
      { partnerId: 'partner', id: 'shared' },
      { partnerId: 'partner', id: 'shared', isDefault: true },
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: '解除本单位关联' }));
  expect(await screen.findByText('解除本单位关联？')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
  await waitFor(() =>
    expect(partnerServiceUnlinkPartnerShippingPreset).toHaveBeenCalledWith({
      partnerId: 'partner',
      id: 'shared',
    }),
  );
});
