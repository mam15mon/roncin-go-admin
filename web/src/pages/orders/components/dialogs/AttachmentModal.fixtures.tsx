import { renderWithApp } from '@root/tests/renderWithApp';
import { act, fireEvent, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { useInitialState } from '@/app/AppProvider';
import AttachmentModal, { type AttachmentModalRef } from './AttachmentModal';

export { api };

const api = vi.hoisted(() => ({
  list: vi.fn(),
  prepare: vi.fn(),
  register: vi.fn(),
  access: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('@/services/roncin/orderAttachmentService', () => ({
  orderAttachmentServiceListAttachments: api.list,
  orderAttachmentServicePrepareAttachmentUpload: api.prepare,
  orderAttachmentServiceRegisterAttachment: api.register,
  orderAttachmentServiceGetAttachmentAccess: api.access,
  orderAttachmentServiceRemoveAttachmentReference: api.remove,
}));

export const attachment = {
  id: 'attachment-1',
  orderId: 'order-1',
  docType: '提单',
  fileName: '提单.pdf',
  mimeType: 'application/pdf',
  fileSize: '3',
};
export let fetchMock: ReturnType<typeof vi.fn>;
export let createURL = vi.fn(
  (_value: Blob | MediaSource) => 'blob:attachment-preview',
);
export let revokeURL = vi.fn((_url: string) => {});

export function uploadAuthorization(
  uploadToken = 'authorized-upload',
  expiresAt = '2099-01-01T00:00:00Z',
) {
  return {
    data: {
      uploadUrl: 'https://oss.test/upload',
      uploadToken,
      headers: { 'Content-Type': 'application/pdf' },
      expiresAt,
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.list.mockResolvedValue({ data: [attachment] });
  api.prepare.mockResolvedValue(uploadAuthorization());
  api.register.mockResolvedValue({ success: true, data: attachment });
  api.access.mockResolvedValue({ data: { url: 'https://oss.test/read' } });
  fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  });
  vi.stubGlobal('fetch', fetchMock);
  createURL = vi.fn((_value: Blob | MediaSource) => 'blob:attachment-preview');
  revokeURL = vi.fn((_url: string) => {});
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(obj: Blob | MediaSource): string {
        return createURL(obj) as string;
      }
      static revokeObjectURL(url: string): void {
        revokeURL(url);
      }
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function SwitchCompany() {
  const { setInitialState } = useInitialState();
  return (
    <button
      type="button"
      onClick={() =>
        setInitialState({
          currentUser: {
            id: 'user-1',
            currentOrganization: { id: 'company-2' },
          },
        })
      }
    >
      切换公司
    </button>
  );
}

export async function openAttachmentModal(
  canRegister = true,
  expectedFileName = '提单.pdf',
) {
  const ref = createRef<AttachmentModalRef>();
  const view = renderWithApp(
    <>
      <SwitchCompany />
      <AttachmentModal ref={ref} canRegister={canRegister} />
    </>,
    {
      motion: false,
      user: { id: 'user-1', currentOrganization: { id: 'company-1' } },
    },
  );
  await act(async () => ref.current?.open({ id: 'order-1', orderNo: 'SE001' }));
  await screen.findByText(expectedFileName, {}, { timeout: 5000 });
  return { ref, ...view };
}

export async function openUpload() {
  fireEvent.click(screen.getByRole('button', { name: /上传附件/ }));
  const title = await screen.findByText('上传订单附件');
  const dialog = title.closest<HTMLElement>('[role="dialog"]');
  if (!dialog) throw new Error('没有上传弹窗');
  return dialog;
}

export function attachmentFile(name = '待上传.pdf') {
  return new File(['abc'], name, { type: 'application/pdf' });
}

export async function selectFiles(dialog: HTMLElement, files: File[]) {
  const input = dialog.querySelector('input[type="file"]');
  if (!input) throw new Error('没有文件选择器');
  await act(async () => fireEvent.change(input, { target: { files } }));
}

export async function dropFiles(files: File[]) {
  await act(async () =>
    fireEvent.drop(screen.getByText(/点击或拖拽文件到此处/), {
      dataTransfer: { files },
    }),
  );
}

export async function submit() {
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: /^上\s*传$/ })),
  );
}
