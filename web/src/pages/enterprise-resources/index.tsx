import {
  EnvironmentOutlined,
  ExportOutlined,
  FileTextOutlined,
  ImportOutlined,
  NotificationOutlined,
  PictureOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button } from 'antd';
import React from 'react';
import { MultiTabCenterTemplate } from '@/components/ui';
import { enterpriseResourceServiceGetEnterpriseResourceCapabilities } from '@/services/roncin/enterpriseResourceService';
import ResourceTypePanel from './ResourceTypePanel';
import { resourceTabs } from './resourceConstants';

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
