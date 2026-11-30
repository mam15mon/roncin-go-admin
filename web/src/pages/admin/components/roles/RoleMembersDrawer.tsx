import type { ProColumns } from '@ant-design/pro-components';
import { paginationSizeChanger } from '@root/config/pagination';
import { Modal, Space, Tag, Typography } from 'antd';
import { Link } from 'react-router';
import { ResponsiveProTable as ProTable } from '@/components/ui';
import { adminUserStatusMeta, statusTag } from '@/constants/statusMeta';
import { AdminUserStatus } from '@/enums.generated';
import { adminServiceListUsers } from '@/services/roncin/adminService';
import { toTableRequest } from '@/utils/api';
import { roleMembersUrl } from './roleData';

const columns: ProColumns<API.AdminUser>[] = [
  {
    title: '成员姓名',
    dataIndex: 'displayName',
    render: (_, user) => (
      <Typography.Text strong>
        {user.displayName || user.username || '-'}
      </Typography.Text>
    ),
  },
  {
    title: '组织',
    dataIndex: 'organizations',
    render: (_, user) => (
      <Space wrap size={4}>
        {user.organizations?.length
          ? user.organizations.map(({ organizationId, organizationName }) => (
              <Tag key={organizationId} variant="filled">
                {organizationName || '-'}
              </Tag>
            ))
          : '-'}
      </Space>
    ),
  },
  {
    title: '状态',
    dataIndex: 'status',
    width: 96,
    render: (_, user) =>
      statusTag(
        adminUserStatusMeta,
        user.status ??
          (user.enabled
            ? AdminUserStatus.ADMIN_USER_STATUS_ACTIVE
            : AdminUserStatus.ADMIN_USER_STATUS_DISABLED),
      ),
  },
];

export default function RoleMembersDrawer({
  role,
  onClose,
}: {
  role: API.AdminRole & { id: string };
  onClose: () => void;
}) {
  return (
    <Modal
      open
      title={`角色成员 · ${role.name || role.code}`}
      width="min(640px, 100vw)"
      style={{
        top: 0,
        margin: 0,
        marginInlineStart: 'auto',
        padding: 0,
        maxWidth: '100vw',
      }}
      styles={{
        container: { minHeight: '100dvh', borderRadius: 0 },
        body: { overflow: 'auto', maxHeight: 'calc(100dvh - 125px)' },
      }}
      onCancel={onClose}
      footer={<Link to={roleMembersUrl(role.id)}>在用户管理中筛选查看</Link>}
    >
      <ProTable<API.AdminUser>
        rowKey="id"
        columns={columns}
        options={false}
        search={false}
        pagination={{
          defaultPageSize: 20,
          showSizeChanger: paginationSizeChanger,
        }}
        locale={{ emptyText: '该角色暂无已分配成员' }}
        request={async ({ current, pageSize }) => {
          const response = await adminServiceListUsers({
            page: current,
            pageSize,
            roleId: role.id,
          });
          if (!response) throw new Error('读取角色成员失败');
          return toTableRequest(response);
        }}
      />
    </Modal>
  );
}
