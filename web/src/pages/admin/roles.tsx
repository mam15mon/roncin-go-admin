import {
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import type { ActionType, ProColumns } from '@ant-design/pro-components';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Space, Tag, Tooltip, Typography } from 'antd';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAccess } from '@/app/access';
import {
  AsyncPopconfirm,
  ResponsiveProTable as ProTable,
  SearchFilterTemplate,
} from '@/components/ui';
import { useColumnSettings } from '@/components/ui/column-settings';
import { history } from '@/router/history';
import { adminServiceDeleteRole } from '@/services/roncin/adminService';
import { isWriteResponse } from '@/utils/api';
import { matchesSearch } from '@/utils/search';
import { isSensitivePermission } from './components/permissionGrouping';
import RoleMembersDrawer from './components/roles/RoleMembersDrawer';
import {
  permissionCatalogQuery,
  roleListQuery,
  roleWorkspaceUrl,
} from './components/roles/roleData';
import { getPermissionSummary } from './components/roles/roleTemplates';

type RoleSearchParams = { keyword?: string };

export default function RolesPanel() {
  const access = useAccess();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const actionRef = useRef<ActionType | undefined>(undefined);
  const [memberRole, setMemberRole] = useState<
    API.AdminRole & { id: string }
  >();
  const [searchParams, setSearchParams] = useState<RoleSearchParams>({});
  const canConfigureRoles =
    access.canReadPermissions && access.canReadOrganizations;
  const permissionQuery = useQuery({
    ...permissionCatalogQuery,
    enabled: access.canReadPermissions,
  });
  const names = useMemo(
    () => new Map(permissionQuery.data?.map(({ key, name }) => [key, name])),
    [permissionQuery.data],
  );
  const reloadPermissions = () => {
    if (access.canReadPermissions) void permissionQuery.refetch();
  };

  const handleDeleteRole = async (
    role: API.AdminRole,
  ): Promise<false | undefined> => {
    if (!role.id) return false;
    const response = await adminServiceDeleteRole({ id: role.id });
    if (!isWriteResponse(response)) return false;
    message.success(`角色「${role.name || role.code}」已删除`);
    actionRef.current?.reload();
    return undefined;
  };

  const columns: ProColumns<API.AdminRole>[] = [
    {
      title: '角色名称',
      dataIndex: 'name',
      width: 180,
      render: (_, role) => (
        <Typography.Text strong>{role.name || role.code}</Typography.Text>
      ),
    },
    {
      title: '能力模块',
      dataIndex: 'permissionKeys',
      render: (_, role) => {
        const keys = role.permissionKeys ?? [];
        const summary = getPermissionSummary(keys, permissionQuery.data ?? []);
        return (
          <Space size={[4, 4]} wrap>
            <Tag color="blue" variant="filled">
              共 {keys.length} 项
            </Tag>
            {summary.map((module) => (
              <Tag key={module} variant="filled">
                {module}
              </Tag>
            ))}
          </Space>
        );
      },
    },
    {
      title: '高危权限',
      key: 'sensitiveCount',
      width: 96,
      render: (_, role) => {
        const count = (role.permissionKeys ?? []).filter((key) =>
          isSensitivePermission(key, names.get(key)),
        ).length;
        return (
          <Tag color={count ? 'error' : 'default'} variant="filled">
            {count} 项
          </Tag>
        );
      },
    },
    {
      title: '已分配人数',
      dataIndex: 'assignedUsersCount',
      width: 112,
      render: (_, role) => {
        const count = role.assignedUsersCount ?? 0;
        const id = role.id;
        return access.canReadUsers && id ? (
          <Button
            type="link"
            size="small"
            aria-label={`查看${role.name || role.code}成员，已分配 ${count} 人`}
            onClick={() => setMemberRole({ ...role, id })}
          >
            {count} 人
          </Button>
        ) : (
          <span>{count} 人</span>
        );
      },
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 80,
      render: (_, role) => (
        <Tag color={role.enabled ? 'success' : 'default'} variant="filled">
          {role.enabled ? '启用' : '停用'}
        </Tag>
      ),
    },
    {
      title: '操作',
      valueType: 'option',
      width: 280,
      align: 'right',
      render: (_, role) => {
        const id = role.id;
        if (!id) return null;
        const canDelete =
          access.canDeleteRoles &&
          canConfigureRoles &&
          role.code !== 'administrator';
        const assigned = (role.assignmentsCount ?? 0) > 0;
        const deleteButton = (
          <Button type="link" size="small" danger disabled={assigned}>
            删除
          </Button>
        );
        return [
          access.canUpdateRoles && canConfigureRoles ? (
            <Link key="edit" to={roleWorkspaceUrl({ mode: 'edit', id })}>
              编辑权限
            </Link>
          ) : null,
          access.canCreateRoles && canConfigureRoles ? (
            <Link key="copy" to={roleWorkspaceUrl({ mode: 'copy', id })}>
              复制角色
            </Link>
          ) : null,
          access.canReadUsers ? (
            <Button
              key="members"
              type="link"
              size="small"
              onClick={() => setMemberRole({ ...role, id })}
            >
              查看成员
            </Button>
          ) : null,
          canDelete && assigned ? (
            <Tooltip key="delete" title="该角色已分配成员，请先移除后重试">
              <span>{deleteButton}</span>
            </Tooltip>
          ) : canDelete ? (
            <AsyncPopconfirm
              key="delete"
              title="删除角色"
              description={`确认删除角色「${role.name || role.code}」？删除后不可恢复。`}
              okText="确认删除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => handleDeleteRole(role)}
            >
              {deleteButton}
            </AsyncPopconfirm>
          ) : null,
        ];
      },
    },
  ];

  const columnSettings = useColumnSettings<ProColumns<API.AdminRole>>({
    tableKey: 'admin:roles',
    columns,
  });
  return (
    <>
      <SearchFilterTemplate<RoleSearchParams>
        layout="bar"
        keywordPlaceholder="搜索角色名称或角色编码..."
        onSearch={setSearchParams}
        onReset={() => setSearchParams({})}
        extraRight={
          <Space size={8}>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              onClick={() => {
                actionRef.current?.reload();
                reloadPermissions();
              }}
            >
              刷新
            </Button>
            {access.canCreateRoles && canConfigureRoles && (
              <Button
                type="primary"
                icon={<PlusOutlined aria-hidden="true" />}
                onClick={() =>
                  history.push(roleWorkspaceUrl({ mode: 'create' }))
                }
              >
                新建角色
              </Button>
            )}
          </Space>
        }
      />
      <ProTable<API.AdminRole, RoleSearchParams>
        headerTitle={
          <Space size={8}>
            <SafetyCertificateOutlined style={{ color: '#1677ff' }} />
            角色与权限方案列表
          </Space>
        }
        rowKey="id"
        actionRef={actionRef}
        columns={columnSettings.columns}
        bordered
        search={false}
        pagination={false}
        params={searchParams}
        request={async ({ keyword }) => {
          const roles = await queryClient.fetchQuery(roleListQuery);
          const data = roles.filter(({ name, code }) =>
            matchesSearch(keyword ?? '', name, code),
          );
          return { data, total: data.length, success: true };
        }}
        options={{ reload: false, density: true, setting: false }}
        toolBarRender={() => [columnSettings.entry]}
      />
      {access.canReadUsers && memberRole && (
        <RoleMembersDrawer
          key={memberRole.id}
          role={memberRole}
          onClose={() => setMemberRole(undefined)}
        />
      )}
    </>
  );
}
