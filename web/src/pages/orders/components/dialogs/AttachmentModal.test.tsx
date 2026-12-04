import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  api,
  attachment,
  attachmentFile,
  dropFiles,
  fetchMock,
  openAttachmentModal,
  openUpload,
  selectFiles,
  submit,
  uploadAuthorization,
} from './AttachmentModal.fixtures';
import { MAX_ATTACHMENT_SIZE } from './attachmentFiles';

describe('订单附件上传', () => {
  it('类型默认其他，直接选文件即可上传，成功后刷新', async () => {
    await openAttachmentModal();
    const file = attachmentFile('提单.pdf');
    await selectFiles(await openUpload(), [file]);
    expect(
      screen.queryByLabelText('对象存储键 (Object Key)'),
    ).not.toBeInTheDocument();
    await submit();
    await waitFor(() => expect(api.register).toHaveBeenCalled());
    expect(api.prepare.mock.calls[0][1]).toMatchObject({
      docType: '其他',
      fileName: '提单.pdf',
      fileSize: '3',
      checksum:
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://oss.test/upload',
      expect.objectContaining({
        method: 'PUT',
        credentials: 'omit',
        body: file,
      }),
    );
    expect(api.register.mock.calls[0][1]).toEqual({
      orderId: 'order-1',
      uploadToken: 'authorized-upload',
    });
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1));
  });

  it('顺序上传多个拖入文件，显示进度并在全部成功后关闭', async () => {
    const firstRegister =
      Promise.withResolvers<API.RegisterAttachmentResponse>();
    const secondPut = Promise.withResolvers<{ ok: boolean }>();
    api.prepare
      .mockResolvedValueOnce(uploadAuthorization('first-token'))
      .mockResolvedValueOnce(uploadAuthorization('second-token'));
    api.register.mockReturnValueOnce(firstRegister.promise);
    fetchMock
      .mockResolvedValueOnce({ ok: true })
      .mockReturnValueOnce(secondPut.promise);

    await openAttachmentModal();
    const dialog = await openUpload();
    const form = within(dialog);
    const files = [attachmentFile('订舱单.pdf'), attachmentFile('发票.pdf')];
    await dropFiles(files);
    await submit();
    await waitFor(() => expect(api.register).toHaveBeenCalledTimes(1));
    expect(api.prepare).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(form.getByRole('status')).toHaveTextContent(
      '正在上传第 1/2 个文件：订舱单.pdf（正在保存附件）',
    );
    expect(form.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');

    await act(async () =>
      firstRegister.resolve({ success: true, data: attachment }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(
      form.queryByText('订舱单.pdf', { exact: true }),
    ).not.toBeInTheDocument();
    expect(form.getByRole('status')).toHaveTextContent(
      '正在上传第 2/2 个文件：发票.pdf（正在上传文件）',
    );
    expect(form.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '50',
    );
    expect(form.getByLabelText('文档类型')).toBeDisabled();
    expect(dialog.querySelector('input[type="file"]')).toBeDisabled();
    expect(form.getByRole('button', { name: /^取\s*消$/ })).toBeDisabled();
    expect(
      form.queryByRole('button', { name: '关闭' }),
    ).not.toBeInTheDocument();
    expect(api.register).toHaveBeenCalledTimes(1);

    await act(async () => secondPut.resolve({ ok: true }));
    expect(api.prepare.mock.calls.map(([, body]) => body.fileName)).toEqual(
      files.map((file) => file.name),
    );
    expect(fetchMock.mock.calls.map(([, options]) => options.body)).toEqual(
      files,
    );
    expect(api.register.mock.calls.map(([, body]) => body.uploadToken)).toEqual(
      ['first-token', 'second-token'],
    );
    expect(await screen.findByText('已成功上传 2 个附件')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('上传订单附件')).not.toBeInTheDocument();
      expect(api.list).toHaveBeenCalledTimes(2);
    });
  });

  it('从下拉选择类型，上传失败保留选择与文件，重试可成功', async () => {
    await openAttachmentModal();
    fetchMock.mockRejectedValueOnce(new Error('不可显示的签名 URL'));
    await selectFiles(await openUpload(), [attachmentFile()]);
    fireEvent.mouseDown(screen.getByLabelText('文档类型'));
    fireEvent.click(
      await screen.findByText('发票', {
        selector: '.ant-select-item-option-content',
      }),
    );
    await submit();
    expect(
      await screen.findByText(
        /已成功上传 0 个附件，1 个附件上传失败（待上传.pdf）/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('不可显示的签名 URL')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByLabelText('文档类型').closest('.ant-form-item'),
      ).toBeVisible(),
    );
    expect(
      screen.getByLabelText('文档类型').closest('.ant-form-item'),
    ).toHaveTextContent('发票');
    expect(api.prepare.mock.calls[0][1]).toMatchObject({ docType: '发票' });
    expect(api.register).not.toHaveBeenCalled();
    await submit();
    await waitFor(() => expect(api.register).toHaveBeenCalledTimes(1));
  });

  it('部分失败后刷新表格，仅保留失败文件并分别重用直传授权', async () => {
    api.prepare
      .mockResolvedValueOnce(uploadAuthorization('first-retry'))
      .mockResolvedValueOnce(uploadAuthorization('successful'))
      .mockResolvedValueOnce(uploadAuthorization('second-retry'));
    api.register
      .mockRejectedValueOnce(new Error('保存失败'))
      .mockResolvedValueOnce({ success: true, data: attachment })
      .mockResolvedValueOnce(undefined);
    await openAttachmentModal();
    api.list.mockResolvedValueOnce({
      data: [
        attachment,
        { ...attachment, id: 'attachment-2', fileName: '成功.pdf' },
      ],
    });
    const dialog = await openUpload();
    await selectFiles(dialog, [
      attachmentFile('待重试一.pdf'),
      attachmentFile('成功.pdf'),
      attachmentFile('待重试二.pdf'),
    ]);
    await submit();
    const form = within(dialog);
    expect(
      await form.findByText(
        /已成功上传 1 个附件，2 个附件上传失败（待重试一.pdf、待重试二.pdf）/,
      ),
    ).toBeInTheDocument();
    expect(form.getByText('待重试一.pdf')).toBeInTheDocument();
    expect(form.getByText('待重试二.pdf')).toBeInTheDocument();
    expect(form.queryByText('成功.pdf')).not.toBeInTheDocument();
    expect(await screen.findByText('成功.pdf')).toBeInTheDocument();
    expect(api.list).toHaveBeenCalledTimes(2);
    await submit();
    expect(await screen.findByText('已成功上传 2 个附件')).toBeInTheDocument();
    expect(api.register.mock.calls.map(([, body]) => body.uploadToken)).toEqual(
      [
        'first-retry',
        'successful',
        'second-retry',
        'first-retry',
        'second-retry',
      ],
    );
    expect(api.prepare).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
  });

  it.each([
    { method: '一次拖入', initial: 0, added: 11 },
    { method: '累计选择', initial: 9, added: 2 },
  ])('$method超过上限时提示并保留前十项', async ({ initial, added }) => {
    await openAttachmentModal();
    const dialog = await openUpload();
    const files = Array.from({ length: initial + added }, (_, index) =>
      attachmentFile(`附件-${index + 1}.pdf`),
    );
    if (initial) await selectFiles(dialog, files.slice(0, initial));
    await dropFiles(files.slice(initial));
    expect(
      await screen.findByText('单次最多上传 10 个附件，超出上限的文件未加入。'),
    ).toBeInTheDocument();
    for (const file of files.slice(0, 10)) {
      expect(within(dialog).getByText(file.name)).toBeInTheDocument();
    }
    expect(within(dialog).queryByText('附件-11.pdf')).not.toBeInTheDocument();
  });

  it('过滤空文件和超大文件，仅上传有效文件', async () => {
    await openAttachmentModal();
    const dialog = await openUpload();
    const empty = new File([], '空文件.pdf');
    const oversized = attachmentFile('超大文件.pdf');
    Object.defineProperty(oversized, 'size', {
      value: MAX_ATTACHMENT_SIZE + 1,
    });
    const valid = attachmentFile('有效.pdf');
    await dropFiles([empty, oversized, valid]);
    expect(await screen.findByText('不能上传空文件')).toBeInTheDocument();
    expect(
      await screen.findByText('单个附件不能超过 100 MB'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(empty.name)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(oversized.name)).not.toBeInTheDocument();
    await submit();
    expect(await screen.findByText('附件上传成功')).toBeInTheDocument();
    expect(api.prepare).toHaveBeenCalledTimes(1);
    expect(api.prepare.mock.calls[0][1]).toMatchObject({
      fileName: valid.name,
    });
  });

  it.each([
    {
      scenario: '授权已过期',
      expiresAt: '2000-01-01T00:00:00Z',
      changeDocType: false,
      docType: '其他',
    },
    {
      scenario: '文档类型已变更',
      expiresAt: undefined,
      changeDocType: true,
      docType: '发票',
    },
  ])(
    '$scenario时为失败文件重新直传',
    async ({ expiresAt, changeDocType, docType }) => {
      await openAttachmentModal();
      api.prepare.mockResolvedValueOnce(
        uploadAuthorization('original-token', expiresAt),
      );
      api.register.mockResolvedValueOnce(undefined);
      await selectFiles(await openUpload(), [attachmentFile()]);
      await submit();
      await screen.findByText(/1 个附件上传失败/);
      if (changeDocType) {
        fireEvent.mouseDown(screen.getByLabelText('文档类型'));
        fireEvent.click(
          await screen.findByText('发票', {
            selector: '.ant-select-item-option-content',
          }),
        );
      }
      await submit();
      expect(await screen.findByText('附件上传成功')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(api.prepare.mock.calls[1][1]).toMatchObject({ docType });
      expect(api.register.mock.calls[1][1]).toMatchObject({
        uploadToken: 'authorized-upload',
      });
    },
  );
});
