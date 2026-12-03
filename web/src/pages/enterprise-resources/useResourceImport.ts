import type { ActionType } from '@ant-design/pro-components';
import type { UploadFile } from 'antd';
import { App } from 'antd';
import React, { useState } from 'react';
import { useAccess } from '@/app/access';
import {
  enterpriseResourceServiceCommitEnterpriseResourceImport,
  enterpriseResourceServicePreviewEnterpriseResourceImport,
} from '@/services/roncin/enterpriseResourceService';
import { isWriteResponse } from '@/utils/api';
import { longRequestOptions } from '@/utils/requestTimeout';
import { importHeaders, type ResourceTab } from './resourceConstants';

export function useResourceImport(
  active: ResourceTab,
  actionRef: React.RefObject<ActionType | undefined>,
) {
  const access = useAccess();
  const { message } = App.useApp();
  const [importOpen, setImportOpen] = useState(false);
  const [importFiles, setImportFiles] = useState<UploadFile[]>([]);
  const [importRows, setImportRows] = useState<API.EnterpriseResourceInput[]>(
    [],
  );
  const [importPreview, setImportPreview] =
    useState<API.PreviewEnterpriseResourceImportResponse>();
  const [importLoading, setImportLoading] = useState(false);
  const previewImport = async () => {
    setImportLoading(true);
    try {
      setImportPreview(
        await enterpriseResourceServicePreviewEnterpriseResourceImport(
          { resourceType: active.type, rows: importRows },
          longRequestOptions,
        ),
      );
    } finally {
      setImportLoading(false);
    }
  };

  const commitImport = async (): Promise<false | undefined> => {
    const overwriteConflicts = (importPreview?.conflictCount ?? 0) > 0;
    if (
      !access.canCreateEnterpriseResources ||
      (overwriteConflicts &&
        (!access.canUpdateEnterpriseResources ||
          importPreview?.overwriteAllowed !== true))
    ) {
      message.warning('覆盖已有资源需要编辑资源权限，且每行只能匹配一个资源');
      return false;
    }
    setImportLoading(true);
    try {
      const response =
        await enterpriseResourceServiceCommitEnterpriseResourceImport(
          {
            resourceType: active.type,
            rows: importRows,
            overwriteConflicts,
          },
          longRequestOptions,
        );
      if (!isWriteResponse(response)) return false;
      message.success(
        `已新增 ${response.createdCount ?? 0} 条，更新 ${response.updatedCount ?? 0} 条资源`,
      );
      setImportOpen(false);
      setImportPreview(undefined);
      setImportFiles([]);
      setImportRows([]);
      actionRef.current?.reload();
    } finally {
      setImportLoading(false);
    }

    return undefined;
  };

  const downloadImportTemplate = () => {
    const content = `\uFEFF${importHeaders.join(',')}\r\n示例主体,上海示例公司,SAMPLE001,上海市浦东新区,CN,张三,13800000000,example@example.com,,`;
    const url = URL.createObjectURL(
      new Blob([content], { type: 'text/csv;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${active.label.replace('管理', '')}导入模板.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return {
    openImport() {
      setImportOpen(true);
      setImportPreview(undefined);
      setImportFiles([]);
      setImportRows([]);
    },
    modalProps: {
      active,
      open: importOpen,
      setOpen: setImportOpen,
      files: importFiles,
      setFiles: setImportFiles,
      rows: importRows,
      setRows: setImportRows,
      preview: importPreview,
      canOverwrite: access.canUpdateEnterpriseResources,
      setPreview: setImportPreview,
      loading: importLoading,
      onPreview: () => void previewImport(),
      onCommit: () => void commitImport(),
      onDownloadTemplate: downloadImportTemplate,
      message,
    },
  };
}
