import {
  ContactsOutlined,
  DownOutlined,
  EditOutlined,
  FileExcelOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  PlusOutlined,
  PoweroffOutlined,
  ReloadOutlined,
  StopOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { PageContainer } from '@ant-design/pro-components';
import { paginationSizeChanger } from '@root/config/pagination';
import {
  App,
  Button,
  Dropdown,
  type MenuProps,
  Segmented,
  Space,
  Tag,
  Typography,
} from 'antd';
import React, { useRef, useState } from 'react';
import { useLocation } from 'react-router';
import * as XLSX from 'xlsx';
import { useAccess } from '@/app/access';
import {
  ResponsiveProTable as ProTable,
  SearchFilterTemplate,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { useListQueryState } from '@/components/ui/list-query-state';
import { PartnerRoleType } from '@/enums.generated';
import { history } from '@/router/history';
import {
  partnerServiceExportPartners,
  partnerServiceListPartners,
  partnerServiceSetPartnerEnabled,
  partnerServiceSetPartnerRoleBlacklist,
} from '@/services/roncin/partnerService';
import { isWriteResponse, toTableRequest, unwrapList } from '@/utils/api';
import { getErrorMessage } from '@/utils/errorMessage';
import PartnerExcelImportModal from './components/PartnerExcelImportModal';
import RoleSwitchModal from './components/RoleSwitchModal';
import PartnerSecondary from './partner-secondary';

const { Text } = Typography;

const roleOptions = [
  {
    label: '客户',
    value: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
    color: 'blue',
  },
  {
    label: '供应商',
    value: PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER,
    color: 'green',
  },
  {
    label: '国外代理',
    value: PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT,
    color: 'purple',
  },
];

const currentViewMeta: Record<
  string,
  { roleType: PartnerRoleType; title: string; description: string }
> = {
  '/partners/customers': {
    roleType: PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER,
    title: '客户',
    description: '维护客户企业档案、联系人、合同与结算资料',
  },
  '/partners/suppliers': {
    roleType: PartnerRoleType.PARTNER_ROLE_TYPE_SUPPLIER,
    title: '供应商',
    description: '维护供应商企业档案、联系人、合同与结算资料',
  },
  '/partners/foreign-agents': {
    roleType: PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT,
    title: '国外代理',
    description: '维护国外代理企业档案、联系人、合同与结算资料',
  },
};

const roleMap = new Map<number, (typeof roleOptions)[number]>(
  roleOptions.map((option) => [option.value, option]),
);

const roleLabels: Record<number, string> = Object.fromEntries(
  roleOptions.map((option) => [option.value, option.label]),
);

type PartnerListView = 'regular' | 'casual' | 'blacklist';

function roleTags(roles?: API.PartnerRole[]) {
  return (roles ?? []).map((role) => {
    const item = roleMap.get(role.type ?? 0);
    const color = role.blacklisted ? 'error' : item?.color || 'default';
    return (
      <Tag key={role.type} color={color} variant="filled">
        {roleLabels[role.type ?? 0] ?? '未知'}
        {!role.enabled ? ' (停用)' : ''}
        {role.blacklisted ? ' [黑名单]' : ''}
      </Tag>
    );
  });
}

/** 快捷搜索栏提交并暂存于页面状态的往来单位查询参数 */
type PartnerSearchParams = {
  keyword?: string;
  enabled?: boolean;
};

function PartnersContent() {
  const { message, modal } = App.useApp();
  const location = useLocation();
  const access = useAccess();
  const actionRef = useRef<ActionType>(null);
  const blacklistPendingRef = useRef(false);
  const [blacklistPendingId, setBlacklistPendingId] = useState<string>();
  const [secondaryPartner, setSecondaryPartner] = useState<
    API.Partner | undefined
  >(undefined);
  const [roleSwitchPartner, setRoleSwitchPartner] =
    useState<API.Partner | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const queryState = useListQueryState<
    PartnerSearchParams & { view?: PartnerListView }
  >({
    tabKey: location.pathname,
    listId: `partners:${location.pathname}`,
    defaultPageSize: 20,
    defaultFilters: {},
  });
  const [listView, setListView] = useState<PartnerListView>(
    queryState.initial.filters.view ?? 'regular',
  );
  const blacklistView = listView === 'blacklist';

  const currentView =
    currentViewMeta[location.pathname] ||
    currentViewMeta['/partners/customers'];
  const openCreate = () => {
    history.push(`${location.pathname}/create`);
  };

  const openImport = () => {
    setImportModalOpen(true);
  };

  const isCustomerView =
    currentView.roleType === PartnerRoleType.PARTNER_ROLE_TYPE_CUSTOMER;
  const listViewTitle = blacklistView
    ? `黑名单${currentView.title}`
    : isCustomerView
      ? listView === 'casual'
        ? '散客'
        : '正式客户'
      : currentView.title;

  const getRequestFilters = () => {
    const filters = queryState.snapshotRef.current.filters;
    return {
      keyword: filters.keyword,
      role: currentView.roleType,
      enabled: filters.enabled,
      isCasual:
        isCustomerView && filters.view !== 'blacklist'
          ? filters.view === 'casual'
          : undefined,
      blacklisted: filters.view === 'blacklist',
    };
  };

  const handleExport = async () => {
    try {
      setExporting(true);
      const response = await partnerServiceExportPartners(getRequestFilters());
      const data = unwrapList(response);
      if (data.length === 0) {
        message.warning('没有可导出的数据');
        return;
      }
      const headers = [
        '单位编码',
        '企业名称',
        '统一社会信用代码',
        '注册地址',
        '启用状态',
        '业务角色',
        '主要联系人',
        '更新时间',
      ];
      const formatRolesForExcel = (roles?: API.PartnerRole[]): string => {
        if (!roles || roles.length === 0) return '';
        return roles
          .map((r) => {
            const label = roleLabels[r.type ?? 0] ?? '未知';
            const statusSuffix = !r.enabled
              ? '(停用)'
              : r.blacklisted
                ? '(黑名单)'
                : '';
            return `${label}${statusSuffix}`;
          })
          .join(';');
      };
      const rows = data.map((item) => [
        item.code ?? '',
        item.legalName ?? '',
        item.unifiedSocialCreditCode ?? '',
        item.registeredAddress ?? '',
        item.enabled ? '启用' : '停用',
        formatRolesForExcel(item.roles),
        (item.contacts ?? [])
          .map((c) => `${c.name || ''}${c.phone ? `(${c.phone})` : ''}`)
          .filter(Boolean)
          .join('; ') || '',
        item.updatedAt ? new Date(item.updatedAt).toLocaleString() : '',
      ]);

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws['!cols'] = [
        { wch: 14 },
        { wch: 28 },
        { wch: 22 },
        { wch: 32 },
        { wch: 10 },
        { wch: 20 },
        { wch: 24 },
        { wch: 20 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `${listViewTitle}档案`);
      XLSX.writeFile(wb, `${listViewTitle}档案列表.xlsx`);
      message.success(`成功导出 ${data.length} 条数据至 Excel`);
    } catch (err) {
      message.error(getErrorMessage(err, '导出 Excel 失败'));
    } finally {
      setExporting(false);
    }
  };

  const openEdit = (partner: API.Partner) => {
    history.push(`${location.pathname}/${partner.id}`);
  };

  const confirmPartnerEnabled = (partner: API.Partner) => {
    const partnerId = partner.id;
    if (!partnerId) return;
    const enabled = partner.enabled !== true;
    const action = enabled ? '启用' : '停用';
    modal.confirm({
      title: `${action}往来单位主档？`,
      content: enabled
        ? `「${partner.legalName}」所有已启用的业务身份将恢复使用，黑名单限制继续生效。`
        : `「${partner.legalName}」的所有业务身份将从新业务候选中停用，已有单据保留原关联。`,
      okText: action,
      okButtonProps: { danger: !enabled },
      cancelText: '取消',
      onOk: async () => {
        try {
          const response = await partnerServiceSetPartnerEnabled(
            { partnerId },
            { partnerId, enabled },
            { skipErrorHandler: true },
          );
          if (!isWriteResponse(response, true))
            throw new Error(`主档${action}失败`);
          message.success(`主档已${action}`);
          actionRef.current?.reload();
        } catch (error) {
          message.error(getErrorMessage(error, `主档${action}失败`));
          throw error;
        }
      },
    });
  };

  const setBlacklist = async (partner: API.Partner, blacklisted: boolean) => {
    if (!partner.id || blacklistPendingRef.current) return;
    blacklistPendingRef.current = true;
    setBlacklistPendingId(partner.id);
    try {
      const response = await partnerServiceSetPartnerRoleBlacklist(
        { id: partner.id },
        { id: partner.id, roleType: currentView.roleType, blacklisted },
      );
      if (!isWriteResponse(response, true)) return;
      message.success(blacklisted ? '已加入黑名单' : '已移出黑名单');
      const nextView = blacklisted
        ? 'blacklist'
        : isCustomerView && response.data?.isCasual
          ? 'casual'
          : 'regular';
      queryState.commit({
        ...queryState.snapshotRef.current.filters,
        view: nextView,
      });
      setListView(nextView);
      actionRef.current?.reload(true);
    } catch (error) {
      message.error(getErrorMessage(error, '黑名单操作失败'));
    } finally {
      blacklistPendingRef.current = false;
      setBlacklistPendingId(undefined);
    }
  };

  const columns: ProColumns<API.Partner>[] = [
    {
      title: '单位编码',
      dataIndex: 'code',
      width: 140,
      fixed: 'left',
      copyable: true,
      render: (code) => (
        <Text style={{ fontFamily: 'monospace', fontWeight: 600 }}>{code}</Text>
      ),
    },
    {
      title: '法人实体名称',
      dataIndex: 'legalName',
      width: 240,
      ellipsis: true,
      render: (name) => <Text strong>{name}</Text>,
    },
    {
      title: '业务角色身份',
      dataIndex: 'role',
      width: 240,
      search: false,
      render: (_, record) => (
        <Space wrap size={[4, 4]}>
          {roleTags(record.roles)}
        </Space>
      ),
    },
    {
      title: '拉黑信息',
      dataIndex: 'blacklist',
      width: 220,
      search: false,
      hideInTable: !blacklistView,
      render: (_, record) => {
        const role = record.roles?.find(
          (item) => item.type === currentView.roleType,
        );
        const blacklistedAt = role?.blacklistedAt
          ? new Date(role.blacklistedAt).toLocaleString()
          : undefined;
        const reason = role?.blacklistReason;
        // 优先展示联查回填的操作人姓名，缺失时回退用户 UUID
        const operator = role?.blacklistedByName || role?.blacklistedBy;
        if (!reason && !operator && !blacklistedAt) {
          return <Text type="secondary">-</Text>;
        }
        return (
          <Space orientation="vertical" size={2}>
            {reason ? <Text style={{ fontSize: 12 }}>{reason}</Text> : null}
            {operator || blacklistedAt ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {[operator, blacklistedAt].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </Space>
        );
      },
    },
    {
      title: '合作类型',
      dataIndex: 'isCasual',
      width: 100,
      search: false,
      hideInTable: !isCustomerView,
      render: (_, record) =>
        record.isCasual ? (
          <Tag color="warning">散客</Tag>
        ) : (
          <Tag color="default">正式</Tag>
        ),
    },
    {
      title: '联系人',
      dataIndex: 'contacts',
      width: 100,
      search: false,
      render: (_, record) => {
        const count = record.contacts?.length ?? 0;
        return <Tag variant="filled">{count} 位</Tag>;
      },
    },
    {
      title: '常用别名',
      dataIndex: 'aliases',
      width: 90,
      search: false,
      render: (_, record) => {
        const count = record.aliases?.length ?? 0;
        return <Tag variant="filled">{count} 个</Tag>;
      },
    },
    {
      title: '统一社会信用代码',
      dataIndex: 'unifiedSocialCreditCode',
      width: 200,
      search: false,
      copyable: true,
      hideInTable:
        currentView.roleType ===
        PartnerRoleType.PARTNER_ROLE_TYPE_FOREIGN_AGENT,
      render: (code) =>
        code ? (
          <Text style={{ fontFamily: 'monospace', fontSize: 12 }}>{code}</Text>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 90,
      valueType: 'select',
      valueEnum: {
        true: { text: '启用', status: 'Success' },
        false: { text: '停用', status: 'Default' },
      },
      render: (_, record) =>
        record.enabled ? (
          <Tag color="success">启用</Tag>
        ) : (
          <Tag color="default">停用</Tag>
        ),
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      valueType: 'dateTime',
      width: 170,
      search: false,
    },
    {
      title: '操作',
      valueType: 'option',
      width: 160,
      fixed: 'right',
      align: 'right',
      render: (_, record) => {
        const moreItems: MenuProps['items'] = [];
        const canOperate = access.canOperateOrganization(record.organizationId);
        const currentRole = record.roles?.find(
          (role) => role.type === currentView.roleType,
        );

        moreItems.push({
          key: 'secondary',
          icon: <FolderOpenOutlined />,
          label: '账户/合同',
          onClick: () => setSecondaryPartner(record),
        });

        if (canOperate && access.canUpdatePartners) {
          moreItems.push({
            key: 'role-switch',
            icon: <SwapOutlined />,
            label: '业务身份',
            onClick: () => setRoleSwitchPartner(record),
          });
          moreItems.push({
            key: 'partner-enabled',
            icon: <PoweroffOutlined />,
            label: record.enabled ? '停用主档' : '启用主档',
            danger: record.enabled === true,
            onClick: () => confirmPartnerEnabled(record),
          });
        }

        if (
          canOperate &&
          (access.canManagePartners || access.canBlacklistPartners) &&
          currentRole
        ) {
          moreItems.push({
            type: 'divider',
          });
          moreItems.push({
            key: 'blacklist',
            icon: <StopOutlined />,
            label: currentRole.blacklisted ? '移出黑名单' : '加入黑名单',
            danger: !currentRole.blacklisted,
            disabled: Boolean(blacklistPendingId),
            onClick: () => setBlacklist(record, !currentRole.blacklisted),
          });
        }

        return (
          <Space size={8}>
            {canOperate && access.canUpdatePartners && (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                style={{ padding: 0 }}
                onClick={() => openEdit(record)}
              >
                编辑
              </Button>
            )}
            {moreItems.length > 0 && (
              <Dropdown menu={{ items: moreItems }} trigger={['click']}>
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0 }}
                  loading={blacklistPendingId === record.id}
                  onClick={(e) => e.preventDefault()}
                >
                  更多 <DownOutlined style={{ fontSize: 10 }} />
                </Button>
              </Dropdown>
            )}
          </Space>
        );
      },
    },
  ];

  const columnSettings = useColumnSettings<ProColumns<API.Partner>>({
    // 客户/供应商/国外代理与黑名单口径的列集合不同，偏好按业务视图隔离。
    tableKey: `partners:list:${currentView.roleType}${
      blacklistView ? ':blacklist' : ''
    }`,
    columns,
  });

  return (
    <PageContainer
      title={false}
      breadcrumbRender={false}
      header={{
        title: false,
        breadcrumb: undefined,
        style: { padding: 0 },
      }}
      style={{ backgroundColor: '#f5f7fa' }}
    >
      <SearchFilterTemplate<PartnerSearchParams>
        key={listView}
        initialValues={queryState.snapshotRef.current.filters}
        initialLabels={queryState.snapshotRef.current.labels}
        layout="bar"
        keywordPlaceholder={`搜索单位编码、名称、拼音或税号...`}
        quickFilters={[
          {
            name: 'enabled',
            placeholder: '全部状态',
            width: 120,
            options: [
              { label: '启用', value: true },
              { label: '停用', value: false },
            ],
          },
        ]}
        onSearch={(values) => {
          queryState.commit({ ...values, view: listView });
          actionRef.current?.reload(true);
        }}
        onReset={() => {
          queryState.commit({ view: listView }, {});
          actionRef.current?.reload(true);
        }}
        extraRight={
          <Space size={8} wrap style={{ maxWidth: '100%' }}>
            <Button
              key="refresh"
              icon={<ReloadOutlined />}
              onClick={() => actionRef.current?.reload()}
            >
              刷新
            </Button>
            {(access.canManagePartners || access.canExportPartners) && (
              <Button
                key="export"
                icon={<FileExcelOutlined />}
                loading={exporting}
                onClick={handleExport}
              >
                导出 Excel
              </Button>
            )}
            {access.canImportPartners && (
              <Button
                key="import"
                icon={<ImportOutlined />}
                onClick={openImport}
              >
                导入 Excel
              </Button>
            )}
            {(access.canManagePartners || access.canCreatePartners) && (
              <Button
                key="create"
                type="primary"
                icon={<PlusOutlined />}
                onClick={openCreate}
              >
                新增{currentView.title}
              </Button>
            )}
          </Space>
        }
      />
      <ProTable<API.Partner>
        key={location.pathname}
        headerTitle={
          <Space size={8} wrap style={{ maxWidth: '100%' }}>
            <ContactsOutlined style={{ color: '#1677ff' }} />
            <span>{currentView.title}档案列表</span>
            <Segmented<PartnerListView>
              value={listView}
              options={[
                {
                  label: isCustomerView ? '正式客户' : '正常合作',
                  value: 'regular',
                },
                ...(isCustomerView
                  ? [{ label: '散客', value: 'casual' as const }]
                  : []),
                { label: '黑名单', value: 'blacklist' },
              ]}
              onChange={(value) => {
                queryState.commit({
                  ...queryState.snapshotRef.current.filters,
                  view: value,
                });
                setListView(value);
                actionRef.current?.reload(true);
              }}
            />
          </Space>
        }
        rowKey="id"
        actionRef={actionRef}
        columns={columnSettings.columns}
        cardProps={{
          style: {
            borderRadius: 8,
            border: '1px solid #f0f0f0',
          },
        }}
        pagination={{
          ...queryState.pagination,
          showSizeChanger: paginationSizeChanger,
        }}
        request={async (params) => {
          const response = await partnerServiceListPartners({
            page: params.current,
            pageSize: params.pageSize,
            ...getRequestFilters(),
          });
          return toTableRequest(response);
        }}
        search={false}
        options={{ reload: true, density: true, setting: false }}
        toolBarRender={() => [columnSettings.entry]}
      />

      <PartnerExcelImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onSuccess={() => actionRef.current?.reload()}
        currentRoleType={currentView.roleType}
        currentRoleLabel={currentView.title}
        canOverwrite={access.canUpdatePartners}
      />

      <RoleSwitchModal
        open={Boolean(roleSwitchPartner)}
        partner={roleSwitchPartner}
        onClose={() => setRoleSwitchPartner(null)}
        onSuccess={() => actionRef.current?.reload()}
      />

      <PartnerSecondary
        partner={secondaryPartner}
        open={Boolean(secondaryPartner)}
        canReadSettlementRules={access.canReadPartnerSettlementRules}
        canCreateSettlementRules={
          access.canOperateOrganization(secondaryPartner?.organizationId) &&
          access.canCreatePartnerSettlementRules
        }
        canUpdateSettlementRules={
          access.canOperateOrganization(secondaryPartner?.organizationId) &&
          access.canUpdatePartnerSettlementRules
        }
        canReadAccounts={access.canReadPartnerAccounts}
        canCreateAccounts={
          access.canOperateOrganization(secondaryPartner?.organizationId) &&
          access.canCreatePartnerAccounts
        }
        canUpdateAccounts={
          access.canOperateOrganization(secondaryPartner?.organizationId) &&
          access.canUpdatePartnerAccounts
        }
        canManage={
          access.canOperateOrganization(secondaryPartner?.organizationId) &&
          access.canManagePartners
        }
        onClose={() => setSecondaryPartner(undefined)}
      />
    </PageContainer>
  );
}

export default function Partners() {
  const location = useLocation();
  return <PartnersContent key={location.pathname} />;
}
