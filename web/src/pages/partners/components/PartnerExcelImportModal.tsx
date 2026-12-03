import {
  DownloadOutlined,
  FileExcelOutlined,
  InboxOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Modal,
  Radio,
  Space,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { UploadFile } from 'antd/es/upload/interface';
import React, { useRef, useState } from 'react';
import { useUnsavedChangesGuard } from '@/components/layout/useUnsavedChangesGuard';
import { ResponsiveTable as Table } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { PartnerImportMode, PartnerRoleType } from '@/enums.generated';
import {
  partnerServiceDownloadPartnerImportTemplate,
  partnerServiceImportPartners,
  partnerServiceParsePartnerImportExcel,
} from '@/services/roncin/partnerService';
import { isWriteResponse } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import { longRequestOptions } from '@/utils/requestTimeout';
import { downloadPartnerExcel } from '../partnerExcelDownload';

const { Text } = Typography;

interface PartnerExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currentRoleType: PartnerRoleType;
  currentRoleLabel: string;
  canOverwrite: boolean;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const roleLabels: Partial<Record<number, string>> = {
  [PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER]: '客户',
  [PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER]: '供应商',
  [PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT]: '国外代理',
};

function readExcelBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('读取 Excel 文件发生错误'));
        return;
      }
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('读取 Excel 文件发生错误'));
    reader.readAsDataURL(file);
  });
}

export default function PartnerExcelImportModal({
  open,
  onClose,
  onSuccess,
  currentRoleType,
  currentRoleLabel,
  canOverwrite,
}: PartnerExcelImportModalProps) {
  const { markDirty, resetDirty } = useUnsavedChangesGuard({
    enabled: open,
    identity: currentRoleType,
  });
  const { message } = App.useApp();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [importing, setImporting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const parseController = useRef<AbortController | null>(null);
  const [importMode, setImportMode] = useState<PartnerImportMode>(
    PartnerImportMode.PARTNER_IMPORT_MODE_CREATE_ONLY,
  );
  const overwrite =
    canOverwrite && importMode === PartnerImportMode.PARTNER_IMPORT_MODE_UPSERT;
  const [parsedItems, setParsedItems] = useState<API.PartnerImportItemInput[]>(
    [],
  );
  const [parseErrors, setParseErrors] = useState<string[]>([]);

  const reset = () => {
    parseController.current?.abort();
    setParsing(false);
    resetDirty();
    setFileList([]);
    setParsedItems([]);
    setParseErrors([]);
    setImporting(false);
    setImportMode(PartnerImportMode.PARTNER_IMPORT_MODE_CREATE_ONLY);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    setDownloading(true);
    try {
      const response = await partnerServiceDownloadPartnerImportTemplate();
      if (!response?.success) return;
      downloadPartnerExcel(response);
      message.success('导入模板下载成功');
    } catch (error) {
      message.error(getErrorMessage(error, '下载导入模板失败'));
    } finally {
      setDownloading(false);
    }
  };

  const parseExcelFile = async (file: File) => {
    parseController.current?.abort();
    const controller = new AbortController();
    parseController.current = controller;
    setParsing(true);
    setParsedItems([]);
    setParseErrors([]);
    try {
      const fileContent = await readExcelBase64(file);
      if (controller.signal.aborted) return;
      const response = await partnerServiceParsePartnerImportExcel(
        { fileName: file.name, fileContent },
        { ...longRequestOptions, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (!response) {
        setParseErrors(['解析 Excel 文件失败，请确认文件格式为有效 .xlsx']);
        return;
      }
      if (!response.success) {
        throw new Error(response.message || '解析 Excel 文件失败');
      }
      const items = response.items ?? [];
      const errors = response.errors ?? [];
      if (items.length) markDirty();
      setParsedItems(items);
      setParseErrors(errors);
      if (items.length === 0 && errors.length > 0) {
        message.error(`解析失败，共发现 ${errors.length} 处错误`);
      } else if (errors.length > 0) {
        message.warning(
          `成功解析 ${items.length} 条，但有 ${errors.length} 行数据有误已跳过`,
        );
      } else {
        message.success(`成功解析 ${items.length} 条数据`);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setParseErrors([getErrorMessage(error, '读取 Excel 文件发生错误')]);
      message.error('解析 Excel 文件失败，请确认文件格式为有效 .xlsx');
    } finally {
      if (!controller.signal.aborted) {
        parseController.current = null;
        setParsing(false);
      }
    }
  };

  const handleImport = async (): Promise<false | undefined> => {
    if (parsedItems.length === 0) {
      message.warning('当前没有可导入的有效数据');
      return;
    }
    if (parsedItems.length > 500) {
      message.error(
        `单次最多支持导入 500 条数据，当前共 ${parsedItems.length} 条`,
      );
      return;
    }

    setImporting(true);
    try {
      const res = await partnerServiceImportPartners(
        {
          source: 'EXCEL',
          mode: overwrite
            ? PartnerImportMode.PARTNER_IMPORT_MODE_UPSERT
            : PartnerImportMode.PARTNER_IMPORT_MODE_CREATE_ONLY,
          defaultRole: currentRoleType,
          items: parsedItems,
        },
        longRequestOptions,
      );
      if (!isWriteResponse(res)) return false;

      message.success(
        `导入完成: 新增 ${res.createdCount ?? 0} 条，更新 ${res.updatedCount ?? 0} 条`,
      );
      onSuccess();
      handleClose();
    } catch (e) {
      message.error(getErrorMessage(e, '导入数据失败'));
    } finally {
      setImporting(false);
    }

    return undefined;
  };

  const previewColumns = [
    {
      title: '单位编码',
      dataIndex: 'code',
      width: 120,
      render: (v: string) => (
        <Text style={{ fontFamily: 'monospace' }}>{v}</Text>
      ),
    },
    {
      title: '企业名称',
      dataIndex: 'legalName',
      width: 220,
      ellipsis: true,
    },
    {
      title: '统一信用代码',
      dataIndex: 'unifiedSocialCreditCode',
      width: 180,
      render: (v?: string) => v || <Text type="secondary">-</Text>,
    },
    {
      title: '业务角色',
      dataIndex: 'roles',
      width: 160,
      render: (roles?: API.PartnerRoleInput[]) => (
        <Space size={4} wrap>
          {(roles ?? []).map((r) => {
            const label = roleLabels[r.type ?? 0] ?? '未知';
            return (
              <Tag key={r.type} color="blue">
                {label}
              </Tag>
            );
          })}
        </Space>
      ),
    },
    {
      title: '注册地址',
      dataIndex: 'registeredAddress',
      ellipsis: true,
      render: (v?: string) => v || <Text type="secondary">-</Text>,
    },
  ];

  const columnSettings = useColumnSettings<(typeof previewColumns)[number]>({
    tableKey: 'partners:excel-import-preview',
    columns: previewColumns,
  });

  return (
    <Modal
      title={
        <Space size={8}>
          <FileExcelOutlined style={{ color: '#52c41a' }} />
          <span>导入往来单位 Excel ({currentRoleLabel})</span>
        </Space>
      }
      open={open}
      onCancel={handleClose}
      width={780}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={handleClose} disabled={importing}>
          取消
        </Button>,
        <Button
          key="submit"
          type="primary"
          onClick={handleImport}
          loading={importing}
          disabled={parsing || parsedItems.length === 0}
        >
          {importing
            ? '正在导入...'
            : parsing
              ? '正在解析...'
              : `确认导入 (${parsedItems.length} 条数据)`}
        </Button>,
      ]}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          marginTop: 16,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 16px',
            backgroundColor: '#f5f7fa',
            borderRadius: 6,
          }}
        >
          <div>
            <Text strong>导入格式说明：</Text>
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              支持 .xlsx 格式，单次最多导入 500
              条数据。新建档案未填写角色时，默认归入「{currentRoleLabel}」。
            </div>
          </div>
          <Button
            icon={<DownloadOutlined />}
            loading={downloading}
            onClick={handleDownloadTemplate}
          >
            下载 Excel 导入模板
          </Button>
        </div>

        <div>
          <div style={{ marginBottom: 8, fontWeight: 500 }}>
            <span>导入模式：</span>
          </div>
          <Radio.Group
            value={
              overwrite
                ? PartnerImportMode.PARTNER_IMPORT_MODE_UPSERT
                : PartnerImportMode.PARTNER_IMPORT_MODE_CREATE_ONLY
            }
            disabled={importing}
            onChange={(e) => {
              markDirty();
              setImportMode(e.target.value);
            }}
          >
            <Radio value={PartnerImportMode.PARTNER_IMPORT_MODE_CREATE_ONLY}>
              仅新建（不覆盖）
            </Radio>
            <Radio
              value={PartnerImportMode.PARTNER_IMPORT_MODE_UPSERT}
              disabled={!canOverwrite}
            >
              按单位编码更新或新建
            </Radio>
          </Radio.Group>
          {overwrite ? (
            <Alert
              type="warning"
              showIcon
              title="请确认覆盖范围"
              description="已有档案只更新企业名称及填写的信用代码、注册地址和主联系人字段。填写的角色只补充缺少的身份。空白选填项及启停、扩展档案、别名、其他联系人、责任人员均保留。"
            />
          ) : (
            <div>
              <Text type="secondary">
                编码已存在时整批不导入。
                {!canOverwrite && '按编码更新需具备编辑往来单位权限。'}
              </Text>
            </div>
          )}
        </div>

        <Upload.Dragger
          accept=".xlsx"
          disabled={importing}
          fileList={fileList}
          beforeUpload={(file) => {
            if (!file.name.toLowerCase().endsWith('.xlsx')) {
              message.error('只支持上传 .xlsx 格式的 Excel 文件');
              return Upload.LIST_IGNORE;
            }
            if (file.size > MAX_FILE_BYTES) {
              message.error('Excel 文件大小不得超过 10 MB');
              return Upload.LIST_IGNORE;
            }
            setFileList([file]);
            void parseExcelFile(file);
            return false;
          }}
          onRemove={() => {
            reset();
          }}
          maxCount={1}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined style={{ color: '#1677ff' }} />
          </p>
          <p className="ant-upload-text">点击或将 Excel 文件拖拽至此区域</p>
          <p className="ant-upload-hint">仅支持标准 .xlsx 格式文件</p>
        </Upload.Dragger>

        {parseErrors.length > 0 && (
          <Alert
            type="warning"
            showIcon
            title={`解析提示 (${parseErrors.length} 条)`}
            description={
              <div style={{ maxHeight: 80, overflowY: 'auto' }}>
                {parseErrors.slice(0, 10).map((err) => (
                  <div key={err}>{err}</div>
                ))}
                {parseErrors.length > 10 && (
                  <div>...以及更多 {parseErrors.length - 10} 处</div>
                )}
              </div>
            }
          />
        )}

        {parsedItems.length > 0 && (
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <Text strong>
                数据预览 (前 5 条 / 共 {parsedItems.length} 条)：
              </Text>
              {columnSettings.entry}
            </div>
            <Table
              dataSource={parsedItems.slice(0, 5).map((item, i) => ({
                key: item.code || i,
                ...item,
              }))}
              columns={columnSettings.columns}
              pagination={false}
              size="small"
              bordered
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
