import { DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd';
import { Alert, Button, Col, Modal, Row, Space, Steps, Upload } from 'antd';
import type { MessageInstance } from 'antd/es/message/interface';
import type { Dispatch, SetStateAction } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { MODAL_SIZE } from '@/components/ui';
import {
  importConflictFieldLabels,
  parseImportFile,
  type ResourceTab,
} from '../resourceConstants';

type ResourceImportModalProps = {
  active: ResourceTab;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  files: UploadFile[];
  setFiles: Dispatch<SetStateAction<UploadFile[]>>;
  rows: API.EnterpriseResourceInput[];
  setRows: Dispatch<SetStateAction<API.EnterpriseResourceInput[]>>;
  preview?: API.PreviewEnterpriseResourceImportResponse;
  setPreview: Dispatch<
    SetStateAction<API.PreviewEnterpriseResourceImportResponse | undefined>
  >;
  canOverwrite: boolean;
  loading: boolean;
  onPreview: () => void;
  onCommit: () => void;
  onDownloadTemplate: () => void;
  message: MessageInstance;
};

/** 企业资源 CSV 批量导入弹窗：文件选择、模板下载与校验结果预览。 */
export default function ResourceImportModal({
  active,
  open,
  setOpen,
  files,
  setFiles,
  rows,
  setRows,
  preview,
  setPreview,
  canOverwrite,
  loading,
  onPreview,
  onCommit,
  onDownloadTemplate,
  message,
}: ResourceImportModalProps) {
  const { markDirty, resetDirty } = useUnsavedChangesGuard({
    enabled: open,
    identity: active.type,
  });
  return (
    <Modal
      title={`批量导入${active.label.replace('管理', '')}`}
      open={open}
      width={MODAL_SIZE.MD}
      okText={
        !preview
          ? '校验数据'
          : (preview.conflictCount ?? 0) > 0
            ? `确认覆盖 ${preview.conflictCount} 条`
            : '确认导入'
      }
      confirmLoading={loading}
      okButtonProps={{
        disabled:
          !rows.length ||
          (preview?.invalidCount ?? 0) > 0 ||
          ((preview?.conflictCount ?? 0) > 0 &&
            (!canOverwrite || preview?.overwriteAllowed !== true)),
      }}
      onOk={() => (preview ? onCommit() : onPreview())}
      onCancel={() => setOpen(false)}
    >
      <Space orientation="vertical" size={12} style={{ width: '100%' }}>
        <Steps
          size="small"
          current={preview ? 2 : rows.length ? 1 : 0}
          items={[
            { title: '上传文件' },
            { title: '校验数据' },
            { title: '确认导入' },
          ]}
        />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '8px 12px',
            background: '#f7faff',
            borderRadius: 4,
          }}
        >
          <span>请使用 CSV 模板填写导入数据</span>
          <Button icon={<DownloadOutlined />} onClick={onDownloadTemplate}>
            下载模板
          </Button>
        </div>
        <Upload.Dragger
          accept=".csv,text/csv"
          maxCount={1}
          fileList={files}
          beforeUpload={async (file) => {
            try {
              const parsedRows = parseImportFile(
                await file.text(),
                active.type,
              );
              if (!parsedRows.length)
                throw new Error('CSV 文件没有可导入的数据行');
              markDirty();
              setRows(parsedRows);
              setPreview(undefined);
            } catch (error) {
              setRows([]);
              setPreview(undefined);
              setFiles([]);
              message.error(
                error instanceof Error ? error.message : 'CSV 文件解析失败',
              );
              return Upload.LIST_IGNORE;
            }
            return false;
          }}
          onChange={({ fileList }) => setFiles(fileList.slice(-1))}
          onRemove={() => {
            resetDirty();
            setFiles([]);
            setRows([]);
            setPreview(undefined);
            return true;
          }}
        >
          <p className="ant-upload-drag-icon">
            <UploadOutlined />
          </p>
          <p className="ant-upload-text">选择 CSV 文件或拖拽文件到此处</p>
          <p className="ant-upload-hint">支持 CSV 格式文件</p>
        </Upload.Dragger>
        {!!rows.length && !preview && (
          <Alert
            type="info"
            showIcon
            title={`已读取 ${rows.length} 条数据，请先校验`}
          />
        )}
        {preview && (
          <>
            <Row gutter={12}>
              {[
                {
                  label: '有效',
                  count: preview.validCount ?? 0,
                  color: '#389e0d',
                  background: '#f6ffed',
                },
                {
                  label: '冲突',
                  count: preview.conflictCount ?? 0,
                  color: '#d46b08',
                  background: '#fff7e6',
                },
                {
                  label: '无效',
                  count: preview.invalidCount ?? 0,
                  color: '#cf1322',
                  background: '#fff1f0',
                },
              ].map((item) => (
                <Col span={8} key={item.label}>
                  <div
                    style={{
                      padding: '8px 12px',
                      background: item.background,
                      color: item.color,
                      borderRadius: 4,
                    }}
                  >
                    {item.label} <strong>{item.count}</strong> 条
                  </div>
                </Col>
              ))}
            </Row>
            <Alert
              type={
                (preview.invalidCount ?? 0) > 0 ||
                ((preview.conflictCount ?? 0) > 0 &&
                  (!canOverwrite || preview.overwriteAllowed !== true))
                  ? 'error'
                  : (preview.conflictCount ?? 0) > 0
                    ? 'warning'
                    : 'success'
              }
              showIcon
              title={`有效 ${preview.validCount ?? 0} 条，无效 ${preview.invalidCount ?? 0} 条，冲突 ${preview.conflictCount ?? 0} 条`}
              description={
                <Space orientation="vertical" size={4}>
                  {(preview.conflictCount ?? 0) > 0 &&
                    (!canOverwrite || preview.overwriteAllowed !== true) && (
                      <span>
                        {canOverwrite
                          ? '存在一行匹配多个资源的歧义，请先修正企业名称或企业代码后重新上传。'
                          : '覆盖已有资源需要编辑资源权限，请联系有权限的人员处理。'}
                      </span>
                    )}
                  <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                    {preview.rows
                      ?.filter((row) => row.errors?.length)
                      .map((row) => (
                        <div key={`error-${row.rowNumber}`}>
                          第 {row.rowNumber} 行：{row.errors?.join('；')}
                        </div>
                      ))}
                    {preview.rows
                      ?.filter((row) => row.conflicts?.length)
                      .map((row) => (
                        <div key={`conflict-${row.rowNumber}`}>
                          第 {row.rowNumber} 行与“
                          {row.conflicts
                            ?.map((item) => item.existingShortName)
                            .join('、')}
                          ”冲突（
                          {row.conflicts
                            ?.flatMap((item) => item.matchedFields ?? [])
                            .map(
                              (field) =>
                                importConflictFieldLabels[field] ?? field,
                            )
                            .join('、')}
                          ）
                          {(preview.conflictCount ?? 0) > 0 &&
                          (!canOverwrite || preview.overwriteAllowed !== true)
                            ? ''
                            : '，确认后将覆盖该资源'}
                        </div>
                      ))}
                  </div>
                </Space>
              }
            />
          </>
        )}
      </Space>
    </Modal>
  );
}
