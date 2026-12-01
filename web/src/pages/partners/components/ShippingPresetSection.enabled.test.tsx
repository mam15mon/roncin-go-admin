import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PartnerShippingPresetType } from '@/enums.generated';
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

it('发货人页签只显示一个新增图标，卡片底栏操作排在正文之后', async () => {
  vi.mocked(partnerServiceListPartnerShippingPresets).mockResolvedValue({
    data: [
      {
        id: 'shipper-1',
        title: '常用发货预设',
        presetType:
          PartnerShippingPresetType.PARTNER_SHIPPING_PRESET_TYPE_SHIPPER,
        party: { companyName: '发货主体公司' },
        enabled: true,
      },
    ],
  });
  renderWithApp(
    <ShippingPresetSection partnerId="partner" canCreate canUpdate />,
  );

  const shipperTab = await screen.findByRole('tab', { name: '发货人 (1)' });
  fireEvent.click(shipperTab);
  expect(shipperTab).toHaveAttribute('aria-selected', 'true');
  const create = screen.getByRole('button', { name: /新增发货人/ });
  expect(create).toHaveTextContent(/^新增发货人$/);
  expect(within(create).getAllByRole('img', { name: 'plus' })).toHaveLength(1);
  expect(
    screen.queryByRole('button', { name: /新增预设/ }),
  ).not.toBeInTheDocument();

  const body = screen.getByText('发货主体公司');
  for (const name of ['停用', '设为本单位默认', '解除本单位关联']) {
    const action = screen.getByRole('button', { name });
    expect(
      body.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});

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
