import { LinkOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons';
import type { ActionType } from '@ant-design/pro-components';
import { paginationSizeChanger } from '@root/config/pagination';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Alert, Button, Form, Space } from 'antd';
import React, { useRef, useState } from 'react';
import { useAccess } from '@/app/access';
import { BusinessModal, ResponsiveProTable as ProTable } from '@/components/ui';
import {
  enterpriseResourceServiceGetEnterpriseResourceImageAccess,
  enterpriseResourceServiceListEnterpriseResources,
} from '@/services/roncin/enterpriseResourceService';
import { toTableRequest } from '@/utils/api';
import BatchAddressTypeModal from './components/BatchAddressTypeModal';
import BatchAssigneeModal from './components/BatchAssigneeModal';
import BatchAssociationModal from './components/BatchAssociationModal';
import ImageStorageCard from './components/ImageStorageCard';
import ResourceEditorModal from './components/ResourceEditorModal';
import ResourceImportModal from './components/ResourceImportModal';
import {
  type EditorValues,
  partyTypes,
  type ResourceTab,
} from './resourceConstants';
import { useResourceBatchActions } from './useResourceBatchActions';
import { useResourceCandidates } from './useResourceCandidates';
import {
  type ResourceImagePreview,
  useResourceColumns,
} from './useResourceColumns';
import { useResourceEditor } from './useResourceEditor';
import { useResourceImport } from './useResourceImport';

type ResourceTypePanelProps = {
  active: ResourceTab;
  capabilities?: API.GetEnterpriseResourceCapabilitiesResponse;
};

const ResourceTypePanel: React.FC<ResourceTypePanelProps> = ({
  active,
  capabilities,
}) => {
  const access = useAccess();
  const actionRef = useRef<ActionType>(undefined);
  const [form] = Form.useForm<EditorValues>();
  const [imagePreview, setImagePreview] = useState<ResourceImagePreview>();
  const batch = useResourceBatchActions(active.type, actionRef);
  const { selectedKeys, setSelectedKeys } = batch;
  const {
    partnerOptions,
    assigneeOptions,
    searchPartners,
    searchAssignees,
    setPartnerFilterId,
    setAssigneeFilterId,
    setEditorPartnerOptions,
    captureListedPartners,
  } = useResourceCandidates({
    form,
    associationPartners: batch.associationPartners,
    batchAssignees: batch.batchAssignees,
  });
  const editor = useResourceEditor({
    active,
    form,
    actionRef,
    searchPartners,
    setEditorPartnerOptions,
  });
  const resourceImport = useResourceImport(active, actionRef);
  const imagePreviewQuery = useQuery({
    queryKey: ['enterprise-resources', 'image-preview', imagePreview?.id],
    queryFn: imagePreview
      ? async ({ signal }) => {
          const response =
            await enterpriseResourceServiceGetEnterpriseResourceImageAccess(
              { id: imagePreview.id },
              { signal, skipErrorHandler: true },
            );
          if (!response?.url || response.success === false) {
            throw new Error('图片预览加载失败');
          }
          return response.url;
        }
      : skipToken,
    gcTime: 0,
    meta: { silent: true },
  });
  const columnSettings = useResourceColumns({
    active,
    actionRef,
    partnerOptions,
    assigneeOptions,
    searchPartners,
    searchAssignees,
    setPartnerFilterId,
    setAssigneeFilterId,
    openEditor: editor.openEditor,
    setImagePreview,
  });

  return (
    <>
      {active.type === 3 && <ImageStorageCard capabilities={capabilities} />}
      <ProTable<API.EnterpriseResource>
        actionRef={actionRef}
        rowKey="id"
        columns={columnSettings.columns}
        search={{ labelWidth: 'auto' }}
        cardProps={{ style: { borderRadius: 8, border: '1px solid #f0f0f0' } }}
        tableAlertRender={() => (
          <Space>
            已选择 {selectedKeys.length} 条{' '}
            <Button
              type="link"
              size="small"
              onClick={() => setSelectedKeys([])}
            >
              取消选择
            </Button>
          </Space>
        )}
        tableAlertOptionRender={() => (
          <Space>
            {active.type !== 2 &&
              active.type !== 3 &&
              access.canUpdateEnterpriseResources && (
                <>
                  <Button
                    size="small"
                    icon={<LinkOutlined />}
                    onClick={() =>
                      batch.openAssociation('link', searchPartners)
                    }
                  >
                    批量关联
                  </Button>
                  <Button
                    size="small"
                    onClick={() =>
                      batch.openAssociation('unlink', searchPartners)
                    }
                  >
                    解除关联
                  </Button>
                </>
              )}
            {active.type === 1 && access.canUpdateEnterpriseResources && (
              <>
                <Button size="small" onClick={batch.openAddressType}>
                  批量设置地址类型
                </Button>
                <Button
                  size="small"
                  onClick={() => batch.openAssignee(searchAssignees)}
                >
                  批量关联人员
                </Button>
              </>
            )}
          </Space>
        )}
        rowSelection={{
          selectedRowKeys: selectedKeys,
          preserveSelectedRowKeys: true,
          onChange: setSelectedKeys,
        }}
        request={async (params, sort) => {
          const sortEntry = Object.entries(sort ?? {})[0];
          const sortBy =
            sortEntry?.[0] === 'shortName'
              ? 'short_name'
              : sortEntry?.[0] === 'updatedAt'
                ? 'updated_at'
                : undefined;
          const response =
            await enterpriseResourceServiceListEnterpriseResources({
              resourceType: active.type,
              page: params.current,
              pageSize: params.pageSize,
              keyword: params.keyword as string | undefined,
              linked:
                params.linked === 'true'
                  ? true
                  : params.linked === 'false'
                    ? false
                    : undefined,
              enabled:
                params.enabled === 'true'
                  ? true
                  : params.enabled === 'false'
                    ? false
                    : undefined,
              partnerId: params.partnerId as string | undefined,
              addressType: params.addressType as number | undefined,
              assigneeId: params.assigneeId as string | undefined,
              sortBy,
              sortOrder:
                sortEntry?.[1] === 'descend'
                  ? 'desc'
                  : sortEntry
                    ? 'asc'
                    : undefined,
            });
          return toTableRequest(response);
        }}
        onLoad={captureListedPartners}
        pagination={{
          defaultPageSize: 20,
          showSizeChanger: paginationSizeChanger,
        }}
        options={{ reload: true, density: true, setting: false }}
        toolBarRender={() => [
          columnSettings.entry,
          partyTypes.has(active.type) &&
            access.canCreateEnterpriseResources && (
              <Button
                key="import"
                icon={<UploadOutlined />}
                onClick={resourceImport.openImport}
              >
                批量导入
              </Button>
            ),
          access.canCreateEnterpriseResources && (
            <Button
              key="create"
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => editor.openEditor()}
            >
              新建{active.label.replace('管理', '')}
            </Button>
          ),
        ]}
      />

      <ResourceEditorModal
        {...editor.modalProps}
        capabilities={capabilities}
        partnerOptions={partnerOptions}
        searchPartners={searchPartners}
        assigneeOptions={assigneeOptions}
        searchAssignees={searchAssignees}
      />

      {active.type === 3 && (
        <BusinessModal
          open={Boolean(imagePreview)}
          title={imagePreview?.fileName}
          size="FULL"
          loading={imagePreviewQuery.isLoading}
          onClose={() => setImagePreview(undefined)}
          footer={
            imagePreviewQuery.data && (
              <Button
                type="primary"
                href={imagePreviewQuery.data}
                target="_blank"
                rel="noopener noreferrer"
              >
                新窗口打开
              </Button>
            )
          }
        >
          {imagePreviewQuery.isError && (
            <Alert type="error" showIcon title="图片预览加载失败" />
          )}
          {imagePreview && imagePreviewQuery.data && (
            <img
              src={imagePreviewQuery.data}
              alt={imagePreview.fileName}
              style={{
                display: 'block',
                marginInline: 'auto',
                maxWidth: '100%',
                maxHeight: '65vh',
              }}
            />
          )}
        </BusinessModal>
      )}

      <BatchAssociationModal
        {...batch.associationProps}
        partnerOptions={partnerOptions}
        searchPartners={searchPartners}
      />
      <BatchAddressTypeModal {...batch.addressTypeProps} />
      <BatchAssigneeModal
        {...batch.assigneeProps}
        assigneeOptions={assigneeOptions}
        searchAssignees={searchAssignees}
      />
      <ResourceImportModal {...resourceImport.modalProps} />
    </>
  );
};

export default ResourceTypePanel;
