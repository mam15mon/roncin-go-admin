import { renderWithApp } from '@root/tests/renderWithApp';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EnterpriseResourcesPage from './index';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  partnerOptions: vi.fn(),
  partnerPrefill: vi.fn(),
  imageAccess: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/app/access', () => ({
  useAccess: () => ({
    canCreateEnterpriseResources: true,
    canUpdateEnterpriseResources: true,
    canOperateOrganization: () => false,
  }),
}));

vi.mock('@/services/roncin/enterpriseResourceService', () => ({
  enterpriseResourceServiceGetEnterpriseResourceCapabilities: vi
    .fn()
    .mockResolvedValue({ success: true, imageEnabled: true }),
  enterpriseResourceServiceListEnterpriseResources: api.list,
  enterpriseResourceServiceSearchEnterpriseResourceCountryOptions: vi
    .fn()
    .mockResolvedValue({
      success: true,
      data: [
        { code: 'CN', name: '中国', nameEn: 'China' },
        { code: 'US', name: '美国', nameEn: 'United States' },
      ],
    }),
  enterpriseResourceServiceListEnterpriseResourceRegionOptions: vi.fn(
    async ({
      level,
      parentCode,
    }: API.EnterpriseResourceServiceListEnterpriseResourceRegionOptionsParams) => {
      const options: Record<string, API.EnterpriseResourceRegionOption[]> = {
        '1:': [
          { code: '440000', name: '广东省' },
          { code: '120000', name: '天津市' },
        ],
        '2:440000': [{ code: '440100', name: '广州市' }],
        '3:120000': [
          { code: '120101', name: '和平区' },
          { code: '120102', name: '河东区' },
        ],
        '3:440100': [{ code: '440106', name: '天河区' }],
      };
      const key = `${level}:${parentCode ?? ''}`;
      return { success: true, data: options[key] ?? [] };
    },
  ),
  enterpriseResourceServiceSearchEnterpriseResourcePartnerOptions:
    api.partnerOptions,
  enterpriseResourceServiceGetEnterpriseResourcePartnerPrefill:
    api.partnerPrefill,
  enterpriseResourceServiceGetEnterpriseResourceImageAccess: api.imageAccess,
  enterpriseResourceServiceCreateEnterpriseResource: api.create,
  enterpriseResourceServiceUpdateEnterpriseResource: api.update,
}));

function renderPage(tab: 'addresses' | 'consignees' | 'images') {
  renderWithApp(<EnterpriseResourcesPage />, {
    motion: false,
    routerProps: {
      initialEntries: [`/enterprise-resources/config?tab=${tab}`],
    },
  });
}

async function chooseOption(dialog: HTMLElement, label: string, value: string) {
  const select = await within(dialog).findByLabelText(label);
  expect(select).toHaveRole('combobox');
  fireEvent.mouseDown(select);
  const option = await screen.findByText(value);
  await waitFor(() => expect(option).toBeVisible());
  await act(async () => {
    fireEvent.click(option);
  });
}

async function findVisibleDialog() {
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog).toBeVisible());
  return dialog;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue({ success: true, data: [], total: 0 });
  api.partnerOptions.mockResolvedValue({ success: true, data: [] });
  api.create.mockResolvedValue({ success: true, data: { id: 'new-resource' } });
});

describe('企业资源易用性', () => {
  it('新建地址不展示排序输入，国家下拉离开中国后清空省市区', async () => {
    renderPage('addresses');
    fireEvent.click(screen.getByText('新建地址'));
    const dialog = await findVisibleDialog();
    const form = within(dialog);
    expect(form.queryByText('排序')).not.toBeInTheDocument();
    expect(form.queryByRole('spinbutton')).not.toBeInTheDocument();

    await chooseOption(dialog, '省', '广东省');
    await chooseOption(dialog, '市', '广州市');
    await chooseOption(dialog, '区县', '天河区');
    expect(form.getByTitle('天河区')).toBeVisible();

    await chooseOption(dialog, '国家/地区', 'US - 美国 (United States)');
    expect(form.getByTitle('US - 美国 (United States)')).toBeVisible();
    await waitFor(() => {
      for (const name of ['省', '市', '区县']) {
        expect(form.queryByLabelText(name)).not.toBeInTheDocument();
      }
    });

    await chooseOption(dialog, '国家/地区', 'CN - 中国 (China)');
    expect(await form.findByText('请选择省份')).toBeVisible();
    expect(form.getByLabelText('市')).toBeDisabled();
    expect(form.getByLabelText('区县')).toBeDisabled();
    expect(form.queryByText('广州市')).not.toBeInTheDocument();
    expect(form.queryByText('天河区')).not.toBeInTheDocument();
  });

  it('新建天津地址可跳过城市，搜索区县并保存', async () => {
    renderPage('addresses');
    fireEvent.click(screen.getByText('新建地址'));
    const dialog = await findVisibleDialog();
    const form = within(dialog);
    await chooseOption(dialog, '省', '天津市');

    expect(await form.findByText('直辖市无需选择')).toBeVisible();
    expect(form.getByLabelText('市')).toBeDisabled();
    const district = form.getByLabelText('区县');
    expect(district).toBeEnabled();
    fireEvent.mouseDown(district);
    const otherDistrict = await screen.findByText('河东区');
    await waitFor(() => expect(otherDistrict).toBeVisible());
    fireEvent.change(district, { target: { value: '和平' } });
    await waitFor(() => expect(otherDistrict).not.toBeInTheDocument());
    const districtOption = await screen.findByText('和平区');
    await act(async () => {
      fireEvent.click(districtOption);
    });
    expect(form.getByTitle('和平区')).toBeVisible();

    fireEvent.change(form.getByLabelText('简称/名称'), {
      target: { value: '天津仓库' },
    });
    fireEvent.change(form.getByLabelText('详细地址'), {
      target: { value: '南京路 1 号' },
    });
    await act(async () => {
      fireEvent.click(form.getByRole('button', { name: /确\s*定/ }));
    });
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        resource: expect.objectContaining({
          shortName: '天津仓库',
          address: expect.objectContaining({
            countryCode: 'CN',
            provinceCode: '120000',
            cityCode: undefined,
            districtCode: '120101',
            addressDetail: '南京路 1 号',
          }),
        }),
      }),
    );
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('新建收货人选择关联企业时只填空白，手动带入覆盖并生成单证文本', async () => {
    api.partnerOptions.mockResolvedValue({
      success: true,
      data: [{ id: 'partner-1', name: '远洋供应链' }],
    });
    api.partnerPrefill.mockResolvedValue({
      success: true,
      data: {
        partnerId: 'partner-1',
        legalName: '远洋供应链',
        addressDetail: '海港路 9 号',
        contactName: '张三',
        contactPhone: '021-55551111',
        email: 'docs@example.test',
      },
    });
    renderPage('consignees');
    fireEvent.click(screen.getByText('新建收货人'));
    const dialog = await findVisibleDialog();
    const form = within(dialog);
    const shortName = form.getByLabelText('简称/名称');
    const companyName = form.getByLabelText('企业/单证主体名称');
    const address = form.getByLabelText('企业地址');
    fireEvent.change(shortName, { target: { value: '手工简称' } });
    fireEvent.change(address, { target: { value: '手工地址' } });

    fireEvent.focus(form.getByLabelText('关联企业'));
    await chooseOption(dialog, '关联企业', '远洋供应链');
    await waitFor(() => expect(companyName).toHaveValue('远洋供应链'));
    expect(form.getByLabelText('联系人')).toHaveValue('张三');
    expect(shortName).toHaveValue('手工简称');
    expect(address).toHaveValue('手工地址');
    expect(api.partnerPrefill).toHaveBeenCalledOnce();

    await act(async () => {
      fireEvent.click(form.getByRole('button', { name: '带入企业资料' }));
    });
    await waitFor(() => expect(address).toHaveValue('海港路 9 号'));
    expect(shortName).toHaveValue('远洋供应链');
    expect(api.partnerPrefill).toHaveBeenCalledTimes(2);
    expect(api.partnerPrefill).toHaveBeenLastCalledWith(
      { partnerId: 'partner-1' },
      expect.objectContaining({ skipErrorHandler: true }),
    );

    expect(
      form.queryByRole('textbox', { name: '单证展示内容' }),
    ).not.toBeInTheDocument();
    fireEvent.click(form.getByLabelText('自定义单证展示文本'));
    fireEvent.click(await form.findByText('按上方资料一键生成'));
    expect(form.getByRole('textbox', { name: '单证展示内容' })).toHaveValue(
      '远洋供应链\n海港路 9 号\n张三\n021-55551111\ndocs@example.test',
    );
  });

  it('列表显示关联企业名称，复制行打开新建弹窗并创建新记录', async () => {
    api.list.mockResolvedValue({
      success: true,
      total: 1,
      data: [
        {
          id: 'address-1',
          resourceType: 1,
          shortName: '港口仓库',
          address: { countryCode: 'CN', addressDetail: '港口路 1 号' },
          partnerIds: ['partner-1'],
          partners: [{ id: 'partner-1', name: '远洋供应链' }],
        },
      ],
    });
    renderPage('addresses');
    const row = (await screen.findByText('港口仓库')).closest('tr');
    if (!row) throw new Error('缺少资源列表行');
    expect(within(row).getByRole('cell', { name: '远洋供应链' })).toBeVisible();
    fireEvent.click(within(row).getByText('复制'));
    const dialog = await findVisibleDialog();
    const form = within(dialog);
    expect(form.getByText('新建地址管理')).toBeVisible();
    expect(form.getByLabelText('简称/名称')).toHaveValue('港口仓库 - 副本');
    expect(form.getByLabelText('详细地址')).toHaveValue('港口路 1 号');
    await act(async () => {
      fireEvent.click(form.getByRole('button', { name: /确\s*定/ }));
    });
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        resource: expect.objectContaining({ shortName: '港口仓库 - 副本' }),
      }),
    );
    expect(api.update).not.toHaveBeenCalled();
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('点击图片文件后在站内弹窗展示图片，并可关闭预览', async () => {
    const fileName = '仓库正面.png';
    const imageUrl =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    api.list.mockResolvedValue({
      success: true,
      total: 1,
      data: [
        {
          id: 'image-1',
          resourceType: 3,
          shortName: '仓库图片',
          image: { fileName },
        },
      ],
    });
    api.imageAccess.mockResolvedValue({ success: true, url: imageUrl });
    renderPage('images');

    fireEvent.click(await screen.findByText(fileName));
    const dialog = await findVisibleDialog();
    expect(within(dialog).getByText(fileName)).toBeVisible();
    const image = await within(dialog).findByRole('img', { name: fileName });
    expect(image).toBeVisible();
    expect(image).toHaveAttribute('src', imageUrl);
    expect(api.imageAccess).toHaveBeenCalledWith(
      { id: 'image-1' },
      expect.objectContaining({ skipErrorHandler: true }),
    );
    fireEvent.click(within(dialog).getByText(/关\s*闭/));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });
});
