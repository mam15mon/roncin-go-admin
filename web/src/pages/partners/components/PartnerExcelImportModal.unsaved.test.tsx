import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { App } from 'antd';
import { beforeEach, expect, it, vi } from 'vitest';
import { getAnyDirtyTabKey } from '@/components/layout/tabCloseGuard';
import { PartnerImportMode, PartnerRoleType } from '@/enums.generated';
import PartnerExcelImportModal from './PartnerExcelImportModal';

const mocks = vi.hoisted(() => ({
  downloadTemplate: vi.fn(),
  importPartners: vi.fn(),
  parseExcel: vi.fn(),
}));
vi.mock('@/services/roncin/partnerService', () => ({
  partnerServiceDownloadPartnerImportTemplate: mocks.downloadTemplate,
  partnerServiceImportPartners: mocks.importPartners,
  partnerServiceParsePartnerImportExcel: mocks.parseExcel,
}));
beforeEach(() => {
  window.history.replaceState({}, '', '/partners/customers');
  vi.clearAllMocks();
});
it('Excel实际载入后保护，提交失败保留，取消清理', async () => {
  mocks.importPartners.mockResolvedValue(undefined);
  const item = { code: 'CUST', legalName: '测试客商' };
  mocks.parseExcel.mockResolvedValue({
    success: true,
    items: [item],
    errors: ['第 3 行: 单位编码缺失'],
  });
  const onClose = vi.fn();
  render(
    <App>
      <PartnerExcelImportModal
        open
        onClose={onClose}
        onSuccess={vi.fn()}
        currentRoleType={PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER}
        currentRoleLabel="客户"
        canOverwrite
      />
    </App>,
  );
  expect(getAnyDirtyTabKey()).toBeUndefined();
  const input = document.querySelector('input[type="file"]');
  if (!input) throw new Error('缺少Excel文件输入');
  const file = new File(['data'], 'partners.xlsx');
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
  await screen.findByText('测试客商');
  expect(screen.getByText('第 3 行: 单位编码缺失')).toBeInTheDocument();
  expect(mocks.parseExcel).toHaveBeenCalledExactlyOnceWith(
    { fileName: 'partners.xlsx', fileContent: 'ZGF0YQ==' },
    expect.anything(),
  );
  expect(mocks.importPartners).not.toHaveBeenCalled();
  expect(getAnyDirtyTabKey()).toBe('/partners/customers');
  fireEvent.click(screen.getByRole('button', { name: /确认导入/ }));
  await waitFor(() =>
    expect(mocks.importPartners).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: PartnerImportMode.PARTNER_IMPORT_MODE_CREATE_ONLY,
        defaultRole: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
        items: [item],
      }),
      expect.anything(),
    ),
  );
  expect(getAnyDirtyTabKey()).toBe('/partners/customers');
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }));
  expect(getAnyDirtyTabKey()).toBeUndefined();
});
it('用户修改导入模式属于待提交配置，关闭后清理', () => {
  const view = render(
    <App>
      <PartnerExcelImportModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentRoleType={PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER}
        currentRoleLabel="客户"
        canOverwrite
      />
    </App>,
  );
  expect(getAnyDirtyTabKey()).toBeUndefined();
  expect(screen.getByRole('radio', { name: /仅新建/ })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: /按单位编码更新或新建/ }));
  expect(screen.getByText('请确认覆盖范围')).toBeInTheDocument();
  expect(getAnyDirtyTabKey()).toBe('/partners/customers');
  view.unmount();
  expect(getAnyDirtyTabKey()).toBeUndefined();
});

it('文件解析无有效行时不误提示，导入模式删除文件时一起恢复', async () => {
  mocks.parseExcel.mockResolvedValueOnce({
    success: true,
    errors: ['未在 Excel 中解析到任何有效数据行'],
  });
  render(
    <App>
      <PartnerExcelImportModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentRoleType={PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER}
        currentRoleLabel="客户"
        canOverwrite
      />
    </App>,
  );
  const input = document.querySelector('input[type="file"]');
  if (!input) throw new Error('缺少Excel文件输入');
  const file = new File(['data'], 'empty.xlsx');
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
  await screen.findByText('未在 Excel 中解析到任何有效数据行');
  expect(getAnyDirtyTabKey()).toBeUndefined();
  expect(screen.getByRole('radio', { name: /仅新建/ })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: /按单位编码更新或新建/ }));
  expect(screen.getByText('请确认覆盖范围')).toBeInTheDocument();
  expect(getAnyDirtyTabKey()).toBe('/partners/customers');
  fireEvent.click(screen.getByRole('button', { name: 'Remove file' }));
  expect(getAnyDirtyTabKey()).toBeUndefined();
  expect(screen.getByRole('radio', { name: /仅新建/ })).toBeChecked();
});

it('仅导入权时锁定仅新建模式', () => {
  render(
    <App>
      <PartnerExcelImportModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        currentRoleType={PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER}
        currentRoleLabel="客户"
        canOverwrite={false}
      />
    </App>,
  );
  expect(screen.getByRole('radio', { name: /仅新建/ })).toBeChecked();
  expect(
    screen.getByRole('radio', { name: /按单位编码更新或新建/ }),
  ).toBeDisabled();
  expect(
    screen.getByText(/按编码更新需具备编辑往来单位权限/),
  ).toBeInTheDocument();
});

it('模板从后端下载并保存原始 Excel 文件', async () => {
  const fileName = '往来单位导入模板.xlsx';
  const contentType =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  mocks.downloadTemplate.mockResolvedValueOnce({
    success: true,
    fileName,
    contentType,
    content: 'UEs=',
  });
  const create = vi
    .spyOn(URL, 'createObjectURL')
    .mockReturnValue('blob:partner-template');
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe(fileName);
      expect(this.href).toBe('blob:partner-template');
    });
  try {
    render(
      <App>
        <PartnerExcelImportModal
          open
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          currentRoleType={PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER}
          currentRoleLabel="客户"
          canOverwrite
        />
      </App>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: /下载 Excel 导入模板/ }),
    );
    expect(await screen.findByText('导入模板下载成功')).toBeInTheDocument();
    expect(mocks.downloadTemplate).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    const blob = create.mock.calls[0][0] as Blob;
    expect(blob.type).toBe(contentType);
    expect(await blob.text()).toBe('PK');
  } finally {
    click.mockRestore();
    create.mockRestore();
  }
});
