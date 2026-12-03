import { Descriptions, Space, Tag, Typography } from 'antd';
import { BusinessModal } from '@/components/ui';

export default function AccountInfoModal({
  user,
  open,
  onClose,
}: {
  user?: API.CurrentUser;
  open: boolean;
  onClose: () => void;
}) {
  const roles = user?.roleScopes ?? [];
  return (
    <BusinessModal
      open={open}
      title="账号与数据边界"
      size="MD"
      onClose={onClose}
    >
      <Descriptions
        column={{ xs: 1, sm: 2 }}
        size="small"
        items={[
          {
            key: 'username',
            label: '用户登录名',
            children: (
              <Typography.Text copyable={Boolean(user?.username)}>
                {user?.username || '-'}
              </Typography.Text>
            ),
          },
          {
            key: 'displayName',
            label: '显示名称',
            children: user?.displayName || '-',
          },
          {
            key: 'organizationCode',
            label: '组织统一编码',
            children: (
              <Typography.Text
                copyable={Boolean(user?.currentOrganization?.code)}
              >
                {user?.currentOrganization?.code || '-'}
              </Typography.Text>
            ),
          },
          {
            key: 'permissionCount',
            label: '功能权限授权数',
            children: `${user?.permissions?.length ?? 0} 项`,
          },
          {
            key: 'roles',
            label: '已分配角色',
            span: 'filled',
            children:
              roles.length > 0 ? (
                <Space wrap size={[6, 4]}>
                  {roles.map((role) => (
                    <Tag key={role.roleCode} variant="filled">
                      {role.roleName || role.roleCode}
                    </Tag>
                  ))}
                </Space>
              ) : (
                <Typography.Text type="secondary">
                  暂无已分配角色
                </Typography.Text>
              ),
          },
        ]}
      />
    </BusinessModal>
  );
}
