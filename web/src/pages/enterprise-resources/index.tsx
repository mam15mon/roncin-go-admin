import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  ExportOutlined,
  EyeOutlined,
  FileTextOutlined,
  ImportOutlined,
  LinkOutlined,
  NotificationOutlined,
  PictureOutlined,
  PlusOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { paginationSizeChanger } from '@root/config/pagination';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UploadFile } from 'antd';
import {
  Alert,
  App,
  Button,
  Form,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAccess } from '@/app/access';
import {
  AsyncPopconfirm,
  BusinessModal,
  MultiTabCenterTemplate,
  ResponsiveProTable as ProTable,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { defaultSelectFilterOption } from '@/components/ui/searchable-select/utils';
import { useLatestAsync } from '@/hooks/useLatestAsync';
import { getRequestErrorMessage } from '@/requestErrorConfig';
import {
  enterpriseResourceServiceBatchAssignAddressTypes,
  enterpriseResourceServiceBatchAssignAssignees,
  enterpriseResourceServiceBatchCreateAssociations,
  enterpriseResourceServiceBatchDeleteAssociations,
  enterpriseResourceServiceBatchRemoveAddressTypes,
  enterpriseResourceServiceBatchRemoveAssignees,
  enterpriseResourceServiceCommitEnterpriseResourceImport,
  enterpriseResourceServiceCreateEnterpriseResource,
  enterpriseResourceServiceDeleteEnterpriseResource,
  enterpriseResourceServiceGetEnterpriseResourceCapabilities,
  enterpriseResourceServiceGetEnterpriseResourceImageAccess,
  enterpriseResourceServiceGetEnterpriseResourcePartnerPrefill,
  enterpriseResourceServiceListEnterpriseResources,
  enterpriseResourceServicePreviewEnterpriseResourceImport,
  enterpriseResourceServiceSearchEnterpriseResourceAssigneeOptions,
  enterpriseResourceServiceSearchEnterpriseResourcePartnerOptions,
  enterpriseResourceServiceUpdateEnterpriseResource,
} from '@/services/roncin/enterpriseResourceService';
import {
  ensureListResponse,
  isWriteResponse,
  toTableRequest,
  unwrapList,
} from '@/utils/api';
import { longRequestOptions } from '@/utils/requestTimeout';
import BatchAddressTypeModal from './components/BatchAddressTypeModal';
import BatchAssigneeModal from './components/BatchAssigneeModal';
import BatchAssociationModal from './components/BatchAssociationModal';
import ImageStorageCard from './components/ImageStorageCard';
import ResourceEditorModal from './components/ResourceEditorModal';
import ResourceImportModal from './components/ResourceImportModal';
import {
  addressTypes,
  type EditorValues,
  formatStorageSize,
  importHeaders,
  partyTypes,
  type ResourceTab,
  remarkTypes,
  resourceTabs,
} from './resourceConstants';
import { useCountryOptions } from './useCountryOptions';
import { useRegionOptions } from './useRegionOptions';

type CandidateOption = { label: string; value: string };

function toPartnerOptions(
  partners: API.EnterpriseResourcePartnerOption[],
): CandidateOption[] {
  return partners.flatMap(({ id, code, name }) =>
    id
      ? [{ value: id, label: [code, name].filter(Boolean).join(' ') || id }]
      : [],
  );
}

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

/** 只保留已选项的历史名称，不把旧关键词的全部候选混进当前结果。 */
function withSelectedCandidates(
  current: CandidateOption[],
  history: CandidateOption[],
  selected: string[],
): CandidateOption[] {
  const ids = new Set(selected);
  return [
    ...new Map(
      [...history.filter((option) => ids.has(option.value)), ...current].map(
        (option) => [option.value, option],
      ),
    ).values(),
  ];
}

type ResourceTypePanelProps = {
  active: ResourceTab;
  capabilities?: API.GetEnterpriseResourceCapabilitiesResponse;
};

const ResourceTypePanel: React.FC<ResourceTypePanelProps> = ({
  active,
  capabilities,
}) => {
  const access = useAccess();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const actionRef = useRef<ActionType>(undefined);
  const [form] = Form.useForm<EditorValues>();
  const activeTab = active.key;
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<API.EnterpriseResource>();
  const [saving, setSaving] = useState(false);
  const [prefillingPartner, setPrefillingPartner] = useState(false);
  const partnerPrefill = useLatestAsync();
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  const [associationOpen, setAssociationOpen] = useState(false);
  const [associationMode, setAssociationMode] = useState<'link' | 'unlink'>(
    'link',
  );
  const [associationPartners, setAssociationPartners] = useState<string[]>([]);
  const [addressTypeOpen, setAddressTypeOpen] = useState(false);
  const [addressTypeMode, setAddressTypeMode] = useState<'assign' | 'remove'>(
    'assign',
  );
  const [batchAddressTypes, setBatchAddressTypes] = useState<number[]>([]);
  const [assigneeOpen, setAssigneeOpen] = useState(false);
  const [assigneeMode, setAssigneeMode] = useState<'assign' | 'remove'>(
    'assign',
  );
  const [batchAssignees, setBatchAssignees] = useState<string[]>([]);
  const [partnerKeyword, setPartnerKeyword] = useState<string>();
  const [listedPartnerOptions, setListedPartnerOptions] = useState<
    CandidateOption[]
  >([]);
  const [editorPartnerOptions, setEditorPartnerOptions] = useState<
    CandidateOption[]
  >([]);
  const [assigneeKeyword, setAssigneeKeyword] = useState<string>();
  const [partnerFilterId, setPartnerFilterId] = useState<string>();
  const [assigneeFilterId, setAssigneeFilterId] = useState<string>();
  const [imageFiles, setImageFiles] = useState<UploadFile[]>([]);
  const [imagePreview, setImagePreview] = useState<{
    id: string;
    fileName: string;
  }>();
  const [importOpen, setImportOpen] = useState(false);
  const [importFiles, setImportFiles] = useState<UploadFile[]>([]);
  const [importRows, setImportRows] = useState<API.EnterpriseResourceInput[]>(
    [],
  );
  const [importPreview, setImportPreview] =
    useState<API.PreviewEnterpriseResourceImportResponse>();
  const [importLoading, setImportLoading] = useState(false);
  const countryCode = Form.useWatch('countryCode', form);
  const provinceCode = Form.useWatch('provinceCode', form);
  const cityCode = Form.useWatch('cityCode', form);
  const { countryOptions, countryLoading, searchCountries } = useCountryOptions(
    {
      enabled: editorOpen && (active.type === 1 || partyTypes.has(active.type)),
      selectedCode: countryCode,
    },
  );
  const { provinceOptions, cityOptions, districtOptions, hasNoCities } =
    useRegionOptions({
      editorOpen,
      isAddressTab: active.type === 1,
      countryCode,
      provinceCode,
      cityCode,
    });

  useEffect(() => {
    setSelectedKeys([]);
  }, [active.type]);

  const searchPartners = useCallback(
    (keyword = '') => setPartnerKeyword(keyword.trim()),
    [],
  );
  const searchAssignees = useCallback(
    (keyword = '') => setAssigneeKeyword(keyword.trim()),
    [],
  );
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
  const partnerQuery = useQuery({
    queryKey: [
      'enterprise-resources',
      'partner-options',
      { keyword: partnerKeyword },
    ],
    enabled: partnerKeyword !== undefined,
    meta: { errorMessage: '企业候选加载失败' },
    queryFn: async ({ signal }) => {
      const response =
        await enterpriseResourceServiceSearchEnterpriseResourcePartnerOptions(
          { page: 1, pageSize: 50, keyword: partnerKeyword || undefined },
          { signal, skipErrorHandler: true },
        );
      return toPartnerOptions(
        unwrapList(ensureListResponse(response, '企业候选加载失败')),
      );
    },
  });
  const assigneeQuery = useQuery({
    queryKey: [
      'enterprise-resources',
      'assignee-options',
      { keyword: assigneeKeyword },
    ],
    enabled: assigneeKeyword !== undefined,
    meta: { errorMessage: '人员候选加载失败' },
    queryFn: async ({ signal }) => {
      const response =
        await enterpriseResourceServiceSearchEnterpriseResourceAssigneeOptions(
          { page: 1, pageSize: 50, keyword: assigneeKeyword || undefined },
          { signal, skipErrorHandler: true },
        );
      return unwrapList(
        ensureListResponse(response, '人员候选加载失败'),
      ).flatMap((item) =>
        item.id
          ? [
              {
                value: item.id,
                label: item.displayName ?? item.username ?? item.id,
              },
            ]
          : [],
      );
    },
  });
  const editingPartners =
    Form.useWatch('partnerIds', { form, preserve: true }) ?? [];
  const editingAssignees =
    Form.useWatch('assigneeIds', { form, preserve: true }) ?? [];
  const partnerOptions = withSelectedCandidates(
    [
      ...(!partnerKeyword ? listedPartnerOptions : []),
      ...(partnerQuery.data ?? []),
    ],
    [
      ...queryClient
        .getQueriesData<CandidateOption[]>({
          queryKey: ['enterprise-resources', 'partner-options'],
        })
        .flatMap(([, options]) => options ?? []),
      ...listedPartnerOptions,
      ...editorPartnerOptions,
    ],
    [
      ...editingPartners,
      ...associationPartners,
      ...(partnerFilterId ? [partnerFilterId] : []),
    ],
  );
  const assigneeOptions = withSelectedCandidates(
    assigneeQuery.data ?? [],
    queryClient
      .getQueriesData<CandidateOption[]>({
        queryKey: ['enterprise-resources', 'assignee-options'],
      })
      .flatMap(([, options]) => options ?? []),
    [
      ...editingAssignees,
      ...batchAssignees,
      ...(assigneeFilterId ? [assigneeFilterId] : []),
    ],
  );

  const setEditorVisibility: React.Dispatch<React.SetStateAction<boolean>> = (
    next,
  ) => {
    const open = typeof next === 'function' ? next(editorOpen) : next;
    if (!open) {
      partnerPrefill.cancel();
      setPrefillingPartner(false);
    }
    setEditorOpen(open);
  };

  const openEditor = useCallback(
    (record?: API.EnterpriseResource, { duplicate = false } = {}) => {
      setEditing(duplicate ? undefined : record);
      setEditorPartnerOptions(toPartnerOptions(record?.partners ?? []));
      setImageFiles([]);
      form.resetFields();
      if (!record) {
        form.setFieldsValue({
          enabled: true,
          sortOrder: 0,
          countryCode: 'CN',
          partnerIds: [],
        });
      } else {
        const name = record.shortName ?? '';
        const suffix = ' - 副本';
        form.setFieldsValue({
          shortName: duplicate
            ? [...name].slice(0, 200 - suffix.length).join('') + suffix
            : name,
          enabled: Boolean(record.enabled),
          sortOrder: duplicate ? 0 : (record.sortOrder ?? 0),
          partnerIds: record.partnerIds ?? [],
          contactName: record.address?.contactName ?? record.party?.contactName,
          contactPhone:
            record.address?.contactPhone ?? record.party?.contactPhone,
          countryCode:
            record.address?.countryCode ?? record.party?.countryCode ?? 'CN',
          provinceCode: record.address?.provinceCode,
          cityCode: record.address?.cityCode,
          districtCode: record.address?.districtCode,
          addressDetail: record.address?.addressDetail,
          addressRemark: record.address?.remark,
          addressTypes: record.addressTypes,
          assigneeIds: record.assigneeIds,
          remarkType: record.remark?.remarkType,
          content: record.remark?.content,
          companyName: record.party?.companyName,
          businessCode: record.party?.businessCode,
          partyAddress: record.party?.address,
          email: record.party?.email,
          taxIdentifier: record.party?.taxIdentifier,
          aeoCode: record.party?.aeoCode,
          customDisplay: record.party?.customDisplay,
          displayContent: record.party?.displayContent,
          partyRemark: record.party?.remark,
        });
        searchPartners();
      }
      setEditorOpen(true);
    },
    [form, searchPartners],
  );

  const prefillFromPartner = async (
    partnerId: string,
    mode: 'fillEmpty' | 'overwrite',
  ) => {
    if (!editorOpen || (active.type !== 1 && !partyTypes.has(active.type))) {
      return;
    }
    const errorMessage = '获取关联企业资料失败';
    setPrefillingPartner(true);
    try {
      await partnerPrefill.run(
        ({ signal }) =>
          enterpriseResourceServiceGetEnterpriseResourcePartnerPrefill(
            { partnerId },
            { signal, skipErrorHandler: true },
          ),
        (response) => {
          setPrefillingPartner(false);
          if (!form.getFieldValue('partnerIds')?.includes(partnerId)) return;

          const partner = response?.data;
          if (!partner || response.success === false) {
            message.error(response?.message || errorMessage);
            return;
          }
          const address = partner.addressDetail || partner.registeredAddress;
          const common = {
            shortName: partner.legalName,
            countryCode: partner.countryCode || 'CN',
            contactName: partner.contactName,
            contactPhone: partner.contactPhone,
          };
          const fields =
            active.type === 1
              ? {
                  ...common,
                  provinceCode: partner.provinceCode,
                  cityCode: partner.cityCode,
                  districtCode: partner.districtCode,
                  addressDetail: address,
                }
              : {
                  ...common,
                  companyName: partner.legalName,
                  businessCode: partner.code,
                  partyAddress: address,
                  taxIdentifier: partner.unifiedSocialCreditCode,
                  email: partner.email,
                };
          const updates = Object.entries(fields).filter(([name, value]) => {
            if (!value?.trim()) return false;
            if (mode === 'overwrite') return true;
            const current = form.getFieldValue(name as keyof EditorValues);
            return (
              current == null ||
              (typeof current === 'string' && current.trim() === '')
            );
          });
          if (updates.length === 0) return;

          const nextValues: Partial<EditorValues> = Object.fromEntries(updates);
          if (
            active.type === 1 &&
            mode === 'overwrite' &&
            nextValues.countryCode !== 'CN'
          ) {
            nextValues.provinceCode = undefined;
            nextValues.cityCode = undefined;
            nextValues.districtCode = undefined;
          }
          form.setFieldsValue(nextValues);
          message.success(
            mode === 'fillEmpty'
              ? '已自动带入关联企业资料'
              : '已带入关联企业资料',
          );
        },
      );
    } catch (error) {
      setPrefillingPartner(false);
      message.error(getRequestErrorMessage(error, errorMessage));
    }
  };

  const toInput = (values: EditorValues): API.EnterpriseResourceInput => {
    const input: API.EnterpriseResourceInput = {
      resourceType: active.type,
      shortName: values.shortName.trim(),
      enabled: values.enabled,
      sortOrder: editing?.sortOrder ?? 0,
      partnerAssociations: { partnerIds: values.partnerIds ?? [] },
    };
    if (active.type === 1) {
      input.address = {
        contactName: values.contactName,
        contactPhone: values.contactPhone,
        countryCode: values.countryCode,
        provinceCode: values.provinceCode,
        cityCode: values.cityCode,
        districtCode: values.districtCode,
        addressDetail: values.addressDetail,
        remark: values.addressRemark,
      };
      input.addressTypes = { values: values.addressTypes ?? [] };
      input.assigneeIds = { values: values.assigneeIds ?? [] };
    } else if (active.type === 2) {
      input.remark = { remarkType: values.remarkType, content: values.content };
    } else if (partyTypes.has(active.type)) {
      input.party = {
        companyName: values.companyName,
        businessCode: values.businessCode,
        address: values.partyAddress,
        countryCode: values.countryCode,
        contactName: values.contactName,
        contactPhone: values.contactPhone,
        email: values.email,
        taxIdentifier: values.taxIdentifier,
        aeoCode: values.aeoCode,
        customDisplay: values.customDisplay,
        displayContent: values.displayContent,
        remark: values.partyRemark,
      };
    } else if (active.type === 3 && imageFiles[0]) {
      const file = imageFiles[0].originFileObj;
      input.image = {
        fileName: file?.name,
        mimeType: file?.type,
        fileSize: String(file?.size ?? 0),
        objectKey: imageFiles[0].response?.objectKey,
        checksum: imageFiles[0].response?.checksum,
      };
    }
    return input;
  };

  const saveResource = async (
    values: EditorValues,
  ): Promise<false | undefined> => {
    setSaving(true);
    try {
      const input = toInput(values);
      if (editing?.id) {
        const writeResponse1 =
          await enterpriseResourceServiceUpdateEnterpriseResource(
            { id: editing.id },
            { id: editing.id, resource: input },
          );
        if (!isWriteResponse(writeResponse1, true)) return false;
      } else {
        const writeResponse2 =
          await enterpriseResourceServiceCreateEnterpriseResource({
            resource: input,
          });
        if (!isWriteResponse(writeResponse2, true)) return false;
      }
      message.success(editing ? '资源已更新' : '资源已创建');
      setEditorVisibility(false);
      actionRef.current?.reload();
    } catch (error) {
      message.error(getRequestErrorMessage(error, '资源保存失败，请稍后重试'));
      return false;
    } finally {
      setSaving(false);
    }

    return undefined;
  };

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
    active.type,
    assigneeOptions,
    message,
    openEditor,
    partnerOptions,
    searchAssignees,
    searchPartners,
  ]);

  const columnSettings = useColumnSettings<ProColumns<API.EnterpriseResource>>({
    // 各页签列集合不同，偏好按页签隔离，避免跨页签套用错位。
    tableKey: `enterprise-resources:list:${activeTab}`,
    columns,
  });

  const submitAssociation = async (): Promise<false | undefined> => {
    if (!selectedKeys.length || !associationPartners.length) return;
    setBatchSubmitting(true);
    try {
      const body = {
        resourceIds: selectedKeys.map(String),
        partnerIds: associationPartners,
      };
      const response =
        associationMode === 'link'
          ? await enterpriseResourceServiceBatchCreateAssociations(body)
          : await enterpriseResourceServiceBatchDeleteAssociations(body);
      if (!isWriteResponse(response)) return false;
      message.success(associationMode === 'link' ? '已关联企业' : '已解除关联');
      setAssociationOpen(false);
      setSelectedKeys([]);
      actionRef.current?.reload();

      return undefined;
    } finally {
      setBatchSubmitting(false);
    }
  };

  const submitAddressTypes = async (): Promise<false | undefined> => {
    if (!selectedKeys.length || !batchAddressTypes.length) return;
    setBatchSubmitting(true);
    try {
      const body = {
        resourceIds: selectedKeys.map(String),
        addressTypes: batchAddressTypes,
      };
      const response =
        addressTypeMode === 'assign'
          ? await enterpriseResourceServiceBatchAssignAddressTypes(body)
          : await enterpriseResourceServiceBatchRemoveAddressTypes(body);
      if (!isWriteResponse(response)) return false;
      message.success(
        addressTypeMode === 'assign' ? '已分配地址类型' : '已移除地址类型',
      );
      setAddressTypeOpen(false);
      setSelectedKeys([]);
      actionRef.current?.reload();

      return undefined;
    } finally {
      setBatchSubmitting(false);
    }
  };

  const submitAssignees = async (): Promise<false | undefined> => {
    if (!selectedKeys.length || !batchAssignees.length) return;
    setBatchSubmitting(true);
    try {
      const body = {
        resourceIds: selectedKeys.map(String),
        assigneeIds: batchAssignees,
      };
      const response =
        assigneeMode === 'assign'
          ? await enterpriseResourceServiceBatchAssignAssignees(body)
          : await enterpriseResourceServiceBatchRemoveAssignees(body);
      if (!isWriteResponse(response)) return false;
      message.success(
        assigneeMode === 'assign' ? '已关联人员' : '已移除关联人员',
      );
      setAssigneeOpen(false);
      setSelectedKeys([]);
      actionRef.current?.reload();

      return undefined;
    } finally {
      setBatchSubmitting(false);
    }
  };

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
                    onClick={() => {
                      setAssociationMode('link');
                      setAssociationPartners([]);
                      void searchPartners();
                      setAssociationOpen(true);
                    }}
                  >
                    批量关联
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      setAssociationMode('unlink');
                      setAssociationPartners([]);
                      void searchPartners();
                      setAssociationOpen(true);
                    }}
                  >
                    解除关联
                  </Button>
                </>
              )}
            {active.type === 1 && access.canUpdateEnterpriseResources && (
              <>
                <Button
                  size="small"
                  onClick={() => {
                    setAddressTypeMode('assign');
                    setBatchAddressTypes([]);
                    setAddressTypeOpen(true);
                  }}
                >
                  批量设置地址类型
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    setAssigneeMode('assign');
                    setBatchAssignees([]);
                    void searchAssignees();
                    setAssigneeOpen(true);
                  }}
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
        onLoad={(records) =>
          setListedPartnerOptions(
            toPartnerOptions(
              records.flatMap((record) => record.partners ?? []),
            ),
          )
        }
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
                onClick={() => {
                  setImportOpen(true);
                  setImportPreview(undefined);
                  setImportFiles([]);
                  setImportRows([]);
                }}
              >
                批量导入
              </Button>
            ),
          access.canCreateEnterpriseResources && (
            <Button
              key="create"
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => openEditor()}
            >
              新建{active.label.replace('管理', '')}
            </Button>
          ),
        ]}
      />

      <ResourceEditorModal
        active={active}
        open={editorOpen}
        setOpen={setEditorVisibility}
        editing={editing}
        saving={saving}
        form={form}
        onSave={saveResource}
        imageFiles={imageFiles}
        setImageFiles={setImageFiles}
        capabilities={capabilities}
        partnerOptions={partnerOptions}
        searchPartners={searchPartners}
        onPrefillFromPartner={prefillFromPartner}
        prefillingPartner={prefillingPartner}
        assigneeOptions={assigneeOptions}
        searchAssignees={searchAssignees}
        provinceOptions={provinceOptions}
        cityOptions={cityOptions}
        districtOptions={districtOptions}
        hasNoCities={hasNoCities}
        countryOptions={countryOptions}
        countryLoading={countryLoading}
        searchCountries={searchCountries}
        countryCode={countryCode}
        provinceCode={provinceCode}
        cityCode={cityCode}
        message={message}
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
        selectedCount={selectedKeys.length}
        submitting={batchSubmitting}
        open={associationOpen}
        setOpen={setAssociationOpen}
        mode={associationMode}
        partners={associationPartners}
        setPartners={setAssociationPartners}
        partnerOptions={partnerOptions}
        searchPartners={searchPartners}
        onOk={() => void submitAssociation()}
      />
      <BatchAddressTypeModal
        selectedCount={selectedKeys.length}
        submitting={batchSubmitting}
        open={addressTypeOpen}
        setOpen={setAddressTypeOpen}
        mode={addressTypeMode}
        setMode={setAddressTypeMode}
        batchAddressTypes={batchAddressTypes}
        setBatchAddressTypes={setBatchAddressTypes}
        onOk={() => void submitAddressTypes()}
      />
      <BatchAssigneeModal
        selectedCount={selectedKeys.length}
        submitting={batchSubmitting}
        open={assigneeOpen}
        setOpen={setAssigneeOpen}
        mode={assigneeMode}
        setMode={setAssigneeMode}
        batchAssignees={batchAssignees}
        setBatchAssignees={setBatchAssignees}
        assigneeOptions={assigneeOptions}
        searchAssignees={searchAssignees}
        onOk={() => void submitAssignees()}
      />

      <ResourceImportModal
        active={active}
        open={importOpen}
        setOpen={setImportOpen}
        files={importFiles}
        setFiles={setImportFiles}
        rows={importRows}
        setRows={setImportRows}
        preview={importPreview}
        canOverwrite={access.canUpdateEnterpriseResources}
        setPreview={setImportPreview}
        loading={importLoading}
        onPreview={() => void previewImport()}
        onCommit={() => void commitImport()}
        onDownloadTemplate={downloadImportTemplate}
        message={message}
      />
    </>
  );
};

const EnterpriseResourcesPage: React.FC = () => {
  const capabilitiesQuery = useQuery({
    queryKey: ['enterprise-resources', 'capabilities', {}],
    meta: { silent: true },
    queryFn: async ({ signal }) => {
      const response =
        await enterpriseResourceServiceGetEnterpriseResourceCapabilities({
          signal,
          skipErrorHandler: true,
        });
      if (!response || response.success === false)
        throw new Error('企业资源能力加载失败');
      return response;
    },
  });
  const capabilities = capabilitiesQuery.data;
  const tabDetails: Record<number, { icon: React.ReactNode; tooltip: string }> =
    {
      1: {
        icon: <EnvironmentOutlined aria-hidden="true" />,
        tooltip: '维护常用地址及关联人员',
      },
      2: {
        icon: <FileTextOutlined aria-hidden="true" />,
        tooltip: '维护业务常用备注',
      },
      3: {
        icon: <PictureOutlined aria-hidden="true" />,
        tooltip: '维护企业图片资源',
      },
      6: {
        icon: <ImportOutlined aria-hidden="true" />,
        tooltip: '维护收货人信息',
      },
      5: {
        icon: <ExportOutlined aria-hidden="true" />,
        tooltip: '维护发货人信息',
      },
      7: {
        icon: <NotificationOutlined aria-hidden="true" />,
        tooltip: '维护通知人信息',
      },
    };

  return (
    <MultiTabCenterTemplate
      title="配置管理"
      subTitle={
        capabilities?.imageEnabled
          ? '集中维护组织级地址、备注、图片及收发货人、通知人等企业资源'
          : '集中维护组织级地址、备注及收发货人、通知人等企业资源'
      }
      defaultActiveKey="addresses"
      syncUrlQuery
      extra={
        capabilitiesQuery.isError && (
          <Alert
            type="error"
            showIcon
            title="企业资源能力加载失败"
            action={
              <Button onClick={() => void capabilitiesQuery.refetch()}>
                重试
              </Button>
            }
          />
        )
      }
      items={resourceTabs.map((tab) => ({
        ...tab,
        ...tabDetails[tab.type],
        visible: tab.type !== 3 || Boolean(capabilities?.imageEnabled),
        children: (
          <ResourceTypePanel
            key={tab.type}
            active={tab}
            capabilities={capabilities}
          />
        ),
      }))}
    />
  );
};

export default EnterpriseResourcesPage;
