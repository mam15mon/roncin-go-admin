import { UploadOutlined } from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import type { UploadFile } from 'antd';
import {
  Alert,
  App,
  Button,
  Form,
  Modal,
  Progress,
  Space,
  Tag,
  Upload,
} from 'antd';
import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useInitialState } from '@/app/AppProvider';
import {
  AsyncPopconfirm,
  BusinessModal,
  GuardedModalForm,
  ProFormSearchableSelect,
  ResponsiveProTable,
  useColumnSettings,
} from '@/components/ui';
import type { SubEntityModalRef } from '@/components/ui/sub-entity-modal';
import {
  orderAttachmentServiceGetAttachmentAccess,
  orderAttachmentServiceListAttachments,
  orderAttachmentServicePrepareAttachmentUpload,
  orderAttachmentServiceRegisterAttachment,
  orderAttachmentServiceRemoveAttachmentReference,
} from '@/services/roncin/orderAttachmentService';
import { isWriteResponse, toTableRequest } from '@/utils/api';
import { formatDate } from '@/utils/format';
import {
  attachmentChecksum,
  attachmentPreviewType,
  attachmentSize,
  MAX_ATTACHMENT_SIZE,
} from './attachmentFiles';

export type AttachmentModalRef = SubEntityModalRef<API.Order>;
type AttachmentModalProps = { canRegister: boolean };
type UploadValues = { docType: string; files: UploadFile[] };
type UploadedFile = { uploadToken: string; expiresAt: number };
type UploadProgress = {
  index: number;
  total: number;
  fileName: string;
  stage: string;
};
type Preview = { url: string; name: string; type: 'image' | 'pdf' };

const MAX_ATTACHMENT_COUNT = 10;

function originalFile(item: UploadFile): File | undefined {
  return item.originFileObj ?? (item instanceof File ? item : undefined);
}

function hasValidAttachmentSize(file: File): boolean {
  return file.size > 0 && file.size <= MAX_ATTACHMENT_SIZE;
}

const AttachmentModal = forwardRef<AttachmentModalRef, AttachmentModalProps>(
  function AttachmentModal({ canRegister }, ref) {
    const { initialState } = useInitialState();
    const workspace = `${initialState?.currentUser?.id}:${initialState?.currentUser?.currentOrganization?.id}`;
    const [selection, setSelection] = useState<{
      order: API.Order;
      workspace: string;
      generation: number;
    }>();
    const generation = useRef(0);
    const actionRef = useRef<ActionType | undefined>(undefined);
    useImperativeHandle(
      ref,
      () => ({
        open: (order) =>
          setSelection({ order, workspace, generation: ++generation.current }),
        close: () => setSelection(undefined),
        reload: () => {
          actionRef.current?.reload();
        },
      }),
      [workspace],
    );
    return selection?.workspace === workspace ? (
      <AttachmentModalContent
        key={`${workspace}:${selection.generation}`}
        order={selection.order}
        canRegister={canRegister}
        actionRef={actionRef}
        onClose={() => setSelection(undefined)}
      />
    ) : null;
  },
);

function AttachmentModalContent({
  order,
  canRegister,
  actionRef,
  onClose,
}: AttachmentModalProps & {
  order: API.Order;
  actionRef: React.RefObject<ActionType | undefined>;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [uploadForm] = Form.useForm<UploadValues>();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress>();
  const [uploadError, setUploadError] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [accessing, setAccessing] = useState<string>();
  const requests = useRef(new Set<AbortController>());
  const uploadController = useRef<AbortController | undefined>(undefined);
  const previewURL = useRef<string | undefined>(undefined);
  const uploaded = useRef(new Map<File, Map<string, UploadedFile>>());

  useLayoutEffect(() => {
    return () => {
      for (const controller of requests.current) controller.abort();
      requests.current.clear();
      if (previewURL.current) URL.revokeObjectURL(previewURL.current);
    };
  }, []);

  const closePreview = () => {
    if (previewURL.current) URL.revokeObjectURL(previewURL.current);
    previewURL.current = undefined;
    setPreview(undefined);
  };

  const accessFile = async (record: API.OrderAttachment, download: boolean) => {
    if (!record.id || !order.id) return;
    const controller = new AbortController();
    requests.current.add(controller);
    setAccessing(`${record.id}:${download}`);
    try {
      const response = await orderAttachmentServiceGetAttachmentAccess(
        { orderId: order.id, id: record.id, download },
        { signal: controller.signal, skipErrorHandler: true },
      );
      if (controller.signal.aborted || !response?.data?.url) return;
      if (download) {
        const link = document.createElement('a');
        link.href = response.data.url;
        link.download = record.fileName ?? '附件';
        link.rel = 'noopener noreferrer';
        link.referrerPolicy = 'no-referrer';
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        const type = attachmentPreviewType(record.mimeType);
        if (!type) return;
        const file = await fetch(response.data.url, {
          credentials: 'omit',
          signal: controller.signal,
          referrerPolicy: 'no-referrer',
        });
        if (!file.ok) throw new Error('附件读取失败');
        const bytes = await file.arrayBuffer();
        if (controller.signal.aborted) return;
        closePreview();
        // 使用已登记的受控 MIME，不能信任下载响应提供的任意活动内容类型。
        const url = URL.createObjectURL(
          new Blob([bytes], { type: record.mimeType }),
        );
        previewURL.current = url;
        setPreview({ url, name: record.fileName ?? '附件预览', type });
      }
    } catch {
      if (!controller.signal.aborted) message.error('附件读取失败，请重试。');
    } finally {
      requests.current.delete(controller);
      if (!controller.signal.aborted) setAccessing(undefined);
    }
  };

  const columns: ProColumns<API.OrderAttachment>[] = [
    {
      title: '文档类型',
      dataIndex: 'docType',
      width: 130,
      render: (type) => <Tag color="geekblue">{type}</Tag>,
    },
    { title: '文件名', dataIndex: 'fileName', ellipsis: true },
    {
      title: '文件大小',
      dataIndex: 'fileSize',
      width: 110,
      render: (_, record) => attachmentSize(record.fileSize),
    },
    {
      title: '上传时间',
      dataIndex: 'createdAt',
      width: 165,
      render: (_, record) => formatDate(record.createdAt, 'minute'),
    },
    {
      title: '操作',
      key: 'action',
      valueType: 'option',
      width: canRegister ? 220 : 140,
      fixed: 'right',
      align: 'right',
      render: (_, record) => (
        <Space size={0}>
          {attachmentPreviewType(record.mimeType) && (
            <Button
              type="link"
              size="small"
              disabled={Boolean(accessing)}
              loading={accessing === `${record.id}:false`}
              onClick={() => void accessFile(record, false)}
            >
              预览
            </Button>
          )}
          <Button
            type="link"
            size="small"
            disabled={Boolean(accessing)}
            loading={accessing === `${record.id}:true`}
            onClick={() => void accessFile(record, true)}
          >
            下载
          </Button>
          {canRegister && (
            <AsyncPopconfirm
              title="解除附件引用"
              description="其他订单仍引用时文件会保留；最后一条引用解除后文件会删除。确定继续？"
              okText="确定解除"
              cancelText="取消"
              onConfirm={async () => {
                if (!order.id || !record.id) return false;
                const controller = new AbortController();
                requests.current.add(controller);
                try {
                  const response =
                    await orderAttachmentServiceRemoveAttachmentReference(
                      { orderId: order.id, id: record.id },
                      { signal: controller.signal, skipErrorHandler: true },
                    );
                  if (controller.signal.aborted || !isWriteResponse(response))
                    return false;
                  message.success('已解除附件引用');
                  actionRef.current?.reload();
                  return true;
                } catch {
                  if (!controller.signal.aborted)
                    message.error('解除附件引用失败，请重试。');
                  return false;
                } finally {
                  requests.current.delete(controller);
                }
              }}
            >
              <Button type="link" danger size="small">
                解除引用
              </Button>
            </AsyncPopconfirm>
          )}
        </Space>
      ),
    },
  ];
  const columnSettings = useColumnSettings({
    tableKey: 'orders:sub-entity:附件',
    columns,
    structuralKeys: ['action'],
  });

  const submitUpload = async (values: UploadValues): Promise<boolean> => {
    const orderId = order.id;
    if (!orderId || !canRegister || uploadController.current) return false;
    let remaining = uploadForm.getFieldsValue().files ?? [];
    const queue = remaining.flatMap((item) => {
      const file = originalFile(item);
      return file ? [{ item, file }] : [];
    });
    if (!queue.length) return false;

    const controller = new AbortController();
    const { signal } = controller;
    const options = { signal, skipErrorHandler: true };
    uploadController.current = controller;
    requests.current.add(controller);
    const docType = values.docType.trim();
    const failed: string[] = [];

    const registerFile = async (
      file: File,
      setStage: (stage: string) => void,
    ) => {
      const byType =
        uploaded.current.get(file) ?? new Map<string, UploadedFile>();
      let prepared = byType.get(docType);
      if (!(prepared && prepared.expiresAt > Date.now())) {
        byType.delete(docType);
        setStage('正在校验文件');
        const checksum = await attachmentChecksum(file);
        signal.throwIfAborted();
        const response = await orderAttachmentServicePrepareAttachmentUpload(
          { orderId },
          {
            orderId,
            docType,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileSize: String(file.size),
            checksum,
          },
          options,
        );
        signal.throwIfAborted();
        const authorization = response?.data;
        if (!authorization?.uploadUrl || !authorization.uploadToken)
          throw new Error('无法准备上传');
        setStage('正在上传文件');
        const result = await fetch(authorization.uploadUrl, {
          method: 'PUT',
          body: file,
          headers: authorization.headers,
          credentials: 'omit',
          signal,
          referrerPolicy: 'no-referrer',
        });
        signal.throwIfAborted();
        if (!result.ok) throw new Error('文件上传失败');
        prepared = {
          uploadToken: authorization.uploadToken,
          expiresAt: Date.parse(authorization.expiresAt ?? ''),
        };
        byType.set(docType, prepared);
        uploaded.current.set(file, byType);
      }
      setStage('正在保存附件');
      const response = await orderAttachmentServiceRegisterAttachment(
        { orderId },
        { orderId, uploadToken: prepared.uploadToken },
        options,
      );
      signal.throwIfAborted();
      if (!isWriteResponse(response, true)) throw new Error('保存附件失败');
    };

    setUploadError('');
    try {
      for (const [index, { item, file }] of queue.entries()) {
        try {
          await registerFile(file, (stage) =>
            setUploadProgress({
              index,
              total: queue.length,
              fileName: file.name,
              stage,
            }),
          );
        } catch {
          if (signal.aborted) return false;
          failed.push(file.name);
          continue;
        }
        if (signal.aborted) return false;
        uploaded.current.delete(file);
        remaining = remaining.filter((entry) => entry !== item);
        uploadForm.setFieldValue('files', remaining);
      }

      const succeeded = queue.length - failed.length;
      if (succeeded) actionRef.current?.reload();
      if (failed.length) {
        setUploadError(
          `已成功上传 ${succeeded} 个附件，${failed.length} 个附件上传失败（${failed.join('、')}）。失败文件已保留，请重试。`,
        );
        return false;
      }
      uploaded.current.clear();
      message.success(
        succeeded === 1 ? '附件上传成功' : `已成功上传 ${succeeded} 个附件`,
      );
      return true;
    } finally {
      requests.current.delete(controller);
      uploadController.current = undefined;
      if (!signal.aborted) setUploadProgress(undefined);
    }
  };

  return (
    <>
      <BusinessModal
        title={`订单附件 - ${order.orderNo || order.id}`}
        open
        onClose={() => {
          if (!uploadController.current) onClose();
        }}
        size="XL"
      >
        <ResponsiveProTable<API.OrderAttachment>
          actionRef={actionRef}
          rowKey="id"
          columns={columnSettings.columns}
          bordered
          search={false}
          pagination={false}
          options={{ reload: true, density: true, setting: false }}
          request={async () => {
            const controller = new AbortController();
            requests.current.add(controller);
            try {
              const response = await orderAttachmentServiceListAttachments(
                { orderId: order.id as string },
                { signal: controller.signal, skipErrorHandler: true },
              );
              if (!controller.signal.aborted && response)
                return toTableRequest(response);
            } catch {
              if (!controller.signal.aborted)
                message.error('附件列表加载失败，请重试。');
            } finally {
              requests.current.delete(controller);
            }
            return { data: [], success: false };
          }}
          toolBarRender={() => [
            columnSettings.entry,
            canRegister && (
              <Button
                key="upload"
                type="primary"
                icon={<UploadOutlined />}
                disabled={uploadOpen}
                onClick={() => {
                  setUploadError('');
                  setUploadOpen(true);
                }}
              >
                上传附件
              </Button>
            ),
          ]}
        />
      </BusinessModal>
      <GuardedModalForm<UploadValues>
        form={uploadForm}
        guardIdentity={order.id}
        title="上传订单附件"
        initialValues={{ docType: '其他', files: [] }}
        open={uploadOpen}
        onOpenChange={(open) => {
          if (uploadController.current) return;
          if (!open) uploaded.current.clear();
          setUploadOpen(open);
        }}
        modalProps={{
          destroyOnHidden: true,
          mask: { closable: false },
          closable: !uploadProgress,
          keyboard: !uploadProgress,
        }}
        submitter={{
          searchConfig: { submitText: '上传' },
          resetButtonProps: { disabled: Boolean(uploadProgress) },
        }}
        onFinish={submitUpload}
      >
        <ProFormSearchableSelect
          name="docType"
          label="文档类型"
          allowClear={false}
          options={[
            '提单',
            '运单',
            '订舱确认',
            '发票',
            '装箱单',
            '报关单',
            '费用凭证',
            '其他',
          ].map((type) => ({ label: type, value: type }))}
          rules={[{ required: true, message: '请选择文档类型' }]}
          disabled={Boolean(uploadProgress)}
        />
        <Form.Item
          name="files"
          label="附件文件"
          valuePropName="fileList"
          getValueFromEvent={(event) => event.fileList}
          rules={[{ required: true, message: '请选择附件文件' }]}
        >
          <Upload.Dragger
            name="attachment"
            maxCount={MAX_ATTACHMENT_COUNT}
            multiple={true}
            disabled={Boolean(uploadProgress)}
            beforeUpload={(file, batch) => {
              if (uploadController.current) return Upload.LIST_IGNORE;
              const available =
                MAX_ATTACHMENT_COUNT -
                (uploadForm.getFieldsValue().files?.length ?? 0);
              const validFiles = batch.filter(hasValidAttachmentSize);
              if (
                file === batch[0] &&
                (batch.length > MAX_ATTACHMENT_COUNT ||
                  validFiles.length > available)
              ) {
                message.warning(
                  `单次最多上传 ${MAX_ATTACHMENT_COUNT} 个附件，超出上限的文件未加入。`,
                );
              }
              if (!hasValidAttachmentSize(file)) {
                message.error(
                  file.size <= 0 ? '不能上传空文件' : '单个附件不能超过 100 MB',
                );
                return Upload.LIST_IGNORE;
              }
              return validFiles.indexOf(file) >= available
                ? Upload.LIST_IGNORE
                : false;
            }}
            onRemove={(item) => {
              if (uploadController.current) return false;
              const file = originalFile(item);
              if (file) uploaded.current.delete(file);
              return true;
            }}
          >
            <p>
              <UploadOutlined />
            </p>
            <p>点击或拖拽文件到此处（单次最多 10 个，单个最大 100 MB）</p>
          </Upload.Dragger>
        </Form.Item>
        {uploadProgress && (
          <>
            <Progress
              percent={Math.round(
                (uploadProgress.index / uploadProgress.total) * 100,
              )}
              status="active"
            />
            <p role="status">
              正在上传第 {uploadProgress.index + 1}/{uploadProgress.total}{' '}
              个文件：
              {uploadProgress.fileName}（{uploadProgress.stage}）
            </p>
          </>
        )}
        {uploadError && <Alert type="error" showIcon title={uploadError} />}
      </GuardedModalForm>
      <Modal
        open={Boolean(preview)}
        title={preview?.name}
        onCancel={closePreview}
        footer={null}
        width="85vw"
        destroyOnHidden
      >
        {preview?.type === 'image' && (
          <img
            src={preview.url}
            alt={preview.name}
            style={{
              display: 'block',
              maxWidth: '100%',
              maxHeight: '75vh',
              margin: '0 auto',
            }}
          />
        )}
        {preview?.type === 'pdf' && (
          <iframe
            src={preview.url}
            title={preview.name}
            sandbox=""
            style={{ width: '100%', height: '75vh', border: 0 }}
          />
        )}
      </Modal>
    </>
  );
}

export default AttachmentModal;
