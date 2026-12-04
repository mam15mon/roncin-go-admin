import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  api,
  attachment,
  attachmentFile,
  fetchMock,
  openAttachmentModal,
  openUpload,
  revokeURL,
  selectFiles,
  submit,
  uploadAuthorization,
} from './AttachmentModal.fixtures';

describe('订单附件访问与生命周期', () => {
  it('预览按受控 MIME 读取且关闭时释放 Blob URL，无管理权限也可查看', async () => {
    api.list.mockResolvedValueOnce({
      data: [{ ...attachment, mimeType: 'image/png' }],
    });
    await openAttachmentModal(false);
    expect(
      screen.queryByRole('button', { name: /上传附件/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '解除引用' }),
    ).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^预\s*览$/ }));
    });
    const image = await screen.findByRole(
      'img',
      { name: '提单.pdf' },
      { timeout: 5000 },
    );
    expect(image).toHaveAttribute('src', 'blob:attachment-preview');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://oss.test/read',
      expect.objectContaining({ credentials: 'omit' }),
    );
    const closeButtons = screen.getAllByRole('button', { name: '关闭' });
    fireEvent.click(closeButtons.at(-1) as HTMLElement);
    await waitFor(() =>
      expect(revokeURL).toHaveBeenCalledWith('blob:attachment-preview'),
    );
  });

  it('换单后忽略迟到的准备上传结果，不上传或登记到新订单', async () => {
    const { ref } = await openAttachmentModal();
    const preparation =
      Promise.withResolvers<API.PrepareAttachmentUploadResponse>();
    api.prepare.mockReturnValueOnce(preparation.promise);
    await selectFiles(await openUpload(), [
      attachmentFile(),
      attachmentFile('下一项.pdf'),
    ]);
    await submit();
    await waitFor(() => expect(api.prepare).toHaveBeenCalled());
    const { signal } = api.prepare.mock.calls[0][2];
    await act(async () =>
      ref.current?.open({ id: 'order-2', orderNo: 'SE002' }),
    );
    expect(signal.aborted).toBe(true);
    await act(async () =>
      preparation.resolve(uploadAuthorization('old-order-token')),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(api.register).not.toHaveBeenCalled();
    expect(screen.queryByText('上传订单附件')).not.toBeInTheDocument();
  });

  it.each(['换公司', '卸载'])(
    '%s时中止批次和在途列表请求，忽略迟到登记结果',
    async (scenario) => {
      const { ref, unmount } = await openAttachmentModal();
      const registration =
        Promise.withResolvers<API.RegisterAttachmentResponse>();
      const listing = Promise.withResolvers<API.ListAttachmentsResponse>();
      api.register.mockReturnValueOnce(registration.promise);
      api.list.mockReturnValueOnce(listing.promise);
      await selectFiles(await openUpload(), [
        attachmentFile(),
        attachmentFile('下一项.pdf'),
      ]);
      await submit();
      await waitFor(() => expect(api.register).toHaveBeenCalledTimes(1));
      await act(async () => ref.current?.reload());
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
      const registrationSignal = api.register.mock.calls[0][2].signal;
      const listSignal = api.list.mock.calls[1][1].signal;
      await act(async () => {
        if (scenario === '换公司')
          fireEvent.click(screen.getByText('切换公司'));
        else unmount();
      });
      expect(registrationSignal.aborted).toBe(true);
      expect(listSignal.aborted).toBe(true);
      await act(async () => {
        registration.resolve({ success: true, data: attachment });
        listing.reject(new Error('旧工作区的迟到响应'));
      });
      expect(api.prepare).toHaveBeenCalledTimes(1);
      expect(api.list).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('上传订单附件')).not.toBeInTheDocument();
      expect(
        screen.queryByText(/附件上传成功|附件列表加载失败/),
      ).not.toBeInTheDocument();
    },
  );

  it('HTML/SVG 没有预览按钮，下载仍走权限链接', async () => {
    api.list.mockResolvedValue({
      data: [{ ...attachment, mimeType: 'image/svg+xml', fileName: '图.svg' }],
    });
    await openAttachmentModal(false, '图.svg');
    expect(
      screen.queryByRole('button', { name: /^预\s*览$/ }),
    ).not.toBeInTheDocument();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /^下\s*载$/ }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(api.access.mock.calls[0][0]).toEqual({
      orderId: 'order-1',
      id: 'attachment-1',
      download: true,
    });
    click.mockRestore();
  });
});
