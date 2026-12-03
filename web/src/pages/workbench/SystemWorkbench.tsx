import {
  ApartmentOutlined,
  DatabaseOutlined,
  TeamOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Typography } from 'antd';
import { Link } from 'react-router';
import { useAccess } from '@/app/access';
import { SectionCard } from '@/components/ui';

export default function SystemWorkbench() {
  const access = useAccess();
  const entries = [
    {
      visible: access.canReadMasterData,
      title: '公共基础资料',
      path: '/master-data',
      icon: <DatabaseOutlined aria-hidden="true" />,
      description: '维护共享字典与行业参考资料。',
    },
    {
      visible: access.canReadOrganizations,
      title: '公司管理',
      path: '/admin?tab=organizations',
      icon: <ApartmentOutlined aria-hidden="true" />,
      description: '维护组织架构与公司档案。',
    },
    {
      visible: access.canAuthorizeDingTalkUsers,
      title: '人员分配',
      path: '/admin?tab=users',
      icon: <TeamOutlined aria-hidden="true" />,
      description: '同步钉钉人员并分配公司与角色。',
    },
    {
      visible: access.canReadFeeSettings,
      title: '初始费用目录',
      path: '/finance/fee-settings',
      icon: <UnorderedListOutlined aria-hidden="true" />,
      description: '维护供公司初始化使用的费用科目。',
    },
  ].filter(({ visible }) => visible);
  return (
    <PageContainer title="系统管理工作台">
      <div className="workbench-stack">
        <Typography.Text type="secondary">
          办理公司业务请通过右上角切换工作台。
        </Typography.Text>
        <div className="workbench-system-grid">
          {entries.map(({ title, icon, path, description }) => (
            <SectionCard
              key={path}
              title={
                <Link className="workbench-system-link" to={path}>
                  {icon}
                  {title}
                </Link>
              }
            >
              <Typography.Text type="secondary">{description}</Typography.Text>
            </SectionCard>
          ))}
        </div>
      </div>
    </PageContainer>
  );
}
