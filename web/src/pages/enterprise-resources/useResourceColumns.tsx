import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { App, Button, Tag, Tooltip, Typography } from 'antd';
import React, { useMemo } from 'react';
import { useAccess } from '@/app/access';
import { AsyncPopconfirm } from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import { enterpriseResourceServiceDeleteEnterpriseResource } from '@/services/roncin/enterpriseResourceService';
import { isWriteResponse } from '@/utils/api';
import {
  addressTypes,
  formatStorageSize,
  partyTypes,
  type ResourceTab,
  remarkTypes,
} from './resourceConstants';
import type { CandidateOption } from './useResourceCandidates';

function formatResourceAddress(address?: API.EnterpriseResourceAddress) {
  if (!address) return '';
  const { countryCode, provinceName, cityName, districtName, addressDetail } =
    address;
  if (countryCode && countryCode !== 'CN') {
    return [countryCode, addressDetail].filter(Boolean).join(' ');
  }
  return [provinceName, cityName, districtName, addressDetail]
    .filter(Boolean)
    .join('');
}

export type ResourceImagePreview = {
  id: string;
  fileName: string;
};

export function useResourceColumns({
  active,
  actionRef,
  partnerOptions,
  assigneeOptions,
  searchPartners,
  searchAssignees,
  setPartnerFilterId,
  setAssigneeFilterId,
  openEditor,
  setImagePreview,
}: {
  active: ResourceTab;
  actionRef: React.RefObject<ActionType | undefined>;
  partnerOptions: CandidateOption[];
  assigneeOptions: CandidateOption[];
  searchPartners: (keyword?: string) => void;
  searchAssignees: (keyword?: string) => void;
  setPartnerFilterId: (id?: string) => void;
  setAssigneeFilterId: (id?: string) => void;
  openEditor: (
    record?: API.EnterpriseResource,
    options?: { duplicate?: boolean },
  ) => void;
  setImagePreview: (preview: ResourceImagePreview) => void;
}) {
  const access = useAccess();
  const { message } = App.useApp();
  const activeTab = active.key;
  const columns = useMemo<ProColumns<API.EnterpriseResource>[]>(() => {
    const detailColumns: ProColumns<API.EnterpriseResource>[] = [];
    if (active.type === 1)
      detailColumns.push(
        {
          title: '详细地址',
          dataIndex: ['address', 'addressDetail'],
          ellipsis: true,
          render: (_, record) => {
            const address = formatResourceAddress(record.address);
            return address ? (
              <Typography.Text
                style={{ display: 'block' }}
                ellipsis={{ tooltip: address }}
                copyable={{ text: address }}
              >
                {address}
              </Typography.Text>
            ) : (
              '-'
            );
          },
        },
        { title: '联系人', dataIndex: ['address', 'contactName'], width: 110 },
        {
          title: '联系电话',
          dataIndex: ['address', 'contactPhone'],
          width: 130,
        },
        {
          title: '地址类型',
          key: 'addressTypes',
          render: (_, record) =>
            record.addressTypes?.length
              ? record.addressTypes.map((value) => {
                  const item = addressTypes.find(
                    (option) => option.value === value,
                  );
                  return item ? (
                    <Tag key={value} color={value === 1 ? 'blue' : 'cyan'}>
                      {item.label}
                    </Tag>
                  ) : null;
                })
              : '-',
        },
      );
    if (active.type === 2)
      detailColumns.push(
        {
          title: '备注类型',
          key: 'remarkType',
          render: (_, record) => {
            const label = remarkTypes.find(
              (item) => item.value === record.remark?.remarkType,
            )?.label;
            return label ? <Tag color="blue">{label}</Tag> : '-';
          },
        },
        {
          title: '备注内容',
          dataIndex: ['remark', 'content'],
          ellipsis: true,
          copyable: true,
        },
      );
    if (partyTypes.has(active.type))
      detailColumns.push(
        {
          title: '企业名称',
          dataIndex: ['party', 'companyName'],
          ellipsis: true,
          copyable: true,
        },
        { title: '企业代码', dataIndex: ['party', 'businessCode'], width: 140 },
        {
          title: '国家',
          dataIndex: ['party', 'countryCode'],
          width: 90,
          render: (_, record) =>
            record.party?.countryCode ? (
              <Tag>{record.party.countryCode}</Tag>
            ) : (
              '-'
            ),
        },
        { title: '联系人', dataIndex: ['party', 'contactName'], width: 110 },
      );
    if (active.type === 3)
      detailColumns.push(
        {
          title: '文件',
          key: 'fileName',
          render: (_, record) => (
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined />}
              style={{ paddingInline: 0 }}
              onClick={() => {
                if (!record.id) return;
                setImagePreview({
                  id: record.id,
                  fileName: record.image?.fileName || '图片预览',
                });
              }}
            >
              {record.image?.fileName ?? '预览'}
            </Button>
          ),
        },
        {
          title: '大小',
          key: 'fileSize',
          render: (_, record) =>
            record.image?.fileSize
              ? formatStorageSize(record.image.fileSize)
              : '-',
        },
      );
    return [
      { title: '关键词', dataIndex: 'keyword', hideInTable: true },
      {
        title: '关联状态',
        dataIndex: 'linked',
        hideInTable: true,
        valueType: 'select',
        fieldProps: {
          filterOption: defaultSelectFilterOption,
          options: [
            { label: '已关联', value: 'true' },
            { label: '独立资源', value: 'false' },
          ],
        },
      },
      {
        title: '关联企业',
        dataIndex: 'partnerId',
        hideInTable: true,
        valueType: 'select',
        fieldProps: {
          showSearch: {
            filterOption: false,
            onSearch: (value: string) => void searchPartners(value),
          },
          onFocus: () => void searchPartners(),
          options: partnerOptions,
          onChange: (value?: string) => setPartnerFilterId(value),
        },
      },
      ...(active.type === 1
        ? [
            {
              title: '地址类型',
              dataIndex: 'addressType',
              hideInTable: true,
              valueType: 'select' as const,
              fieldProps: {
                options: addressTypes,
                filterOption: defaultSelectFilterOption,
              },
            },
            {
              title: '关联人员',
              dataIndex: 'assigneeId',
              hideInTable: true,
              valueType: 'select' as const,
              fieldProps: {
                showSearch: {
                  filterOption: false,
                  onSearch: (value: string) => void searchAssignees(value),
                },
                onFocus: () => void searchAssignees(),
                options: assigneeOptions,
                onChange: (value?: string) => setAssigneeFilterId(value),
              },
            },
          ]
        : []),
      {
        title: '简称/名称',
        dataIndex: 'shortName',
        ellipsis: true,
        hideInSearch: true,
        sorter: true,
      },
      ...detailColumns,
      {
        title: '关联企业',
        dataIndex: 'partnerIds',
        render: (_, record) => {
          const partners = record.partners;
          if (!partners) {
            return record.partnerIds?.length ? (
              <Tag color="blue">{record.partnerIds.length} 家</Tag>
            ) : (
              <Tag>独立资源</Tag>
            );
          }
          const names = partners.map(
            ({ name, code, id }) => name || code || id || '未命名企业',
          );
          if (names.length === 0) return <Tag>独立资源</Tag>;
          if (names.length === 1) return <Tag color="blue">{names[0]}</Tag>;
          return (
            <Tooltip title={names.join('、')}>
              <span>
                <Tag color="blue">{names[0]}</Tag>
                <Tag>+{names.length - 1}</Tag>
              </span>
            </Tooltip>
          );
        },
      },
      {
        title: '状态',
        dataIndex: 'enabled',
        width: 80,
        valueType: 'select',
        fieldProps: {
          filterOption: defaultSelectFilterOption,
          options: [
            { label: '启用', value: 'true' },
            { label: '停用', value: 'false' },
          ],
        },
        render: (_, record) => (
          <Tag color={record.enabled ? 'success' : 'default'}>
            {record.enabled ? '启用' : '停用'}
          </Tag>
        ),
      },
      {
        title: '更新时间',
        dataIndex: 'updatedAt',
        valueType: 'dateTime',
        width: 170,
        sorter: true,
      },
      {
        title: '操作',
        valueType: 'option',
        fixed: 'right',
        width: active.type === 3 ? 120 : 195,
        render: (_, record) => [
          access.canUpdateEnterpriseResources && active.type !== 3 && (
            <Button
              key="edit"
              type="link"
              size="small"
              icon={<EditOutlined />}
              onClick={() => openEditor(record)}
            >
              编辑
            </Button>
          ),
          access.canCreateEnterpriseResources && active.type !== 3 && (
            <Button
              key="copy"
              type="link"
              size="small"
              icon={<CopyOutlined />}
              onClick={() => openEditor(record, { duplicate: true })}
            >
              复制
            </Button>
          ),
          access.canDeleteEnterpriseResources && (
            <AsyncPopconfirm
              key="delete"
              title="确认删除此资源？"
              onConfirm={async (): Promise<false | undefined> => {
                if (!record.id) return false;
                const writeResponse3 =
                  await enterpriseResourceServiceDeleteEnterpriseResource({
                    id: record.id,
                  });
                if (!isWriteResponse(writeResponse3)) return false;
                message.success('资源已删除');
                actionRef.current?.reload();

                return undefined;
              }}
            >
              <Button type="link" danger size="small" icon={<DeleteOutlined />}>
                删除
              </Button>
            </AsyncPopconfirm>
          ),
        ],
      },
    ];
  }, [
    access,
    actionRef,
    active.type,
    assigneeOptions,
    message,
    openEditor,
    partnerOptions,
    searchAssignees,
    searchPartners,
    setAssigneeFilterId,
    setImagePreview,
    setPartnerFilterId,
  ]);

  const columnSettings = useColumnSettings<ProColumns<API.EnterpriseResource>>({
    // 各页签列集合不同，偏好按页签隔离，避免跨页签套用错位。
    tableKey: `enterprise-resources:list:${activeTab}`,
    columns,
  });

  return columnSettings;
}
