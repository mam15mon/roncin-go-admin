import { CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import { StatCardGrid } from '../stat-card-grid';
import type { BaseMasterDataItem, MasterDataTemplateProps } from './types';

type MasterDataStatisticsProps = Pick<
  MasterDataTemplateProps,
  'total' | 'activeTotal' | 'disabledTotal' | 'customStats' | 'extraStats'
> & {
  entityName: string;
  items: BaseMasterDataItem[];
  pending?: boolean;
};

export function MasterDataStatistics({
  entityName,
  items,
  pending,
  total,
  activeTotal,
  disabledTotal,
  customStats,
  extraStats = [],
}: MasterDataStatisticsProps) {
  const stats = customStats?.length
    ? customStats
    : [
        {
          label: `全部${entityName}`,
          value: total ?? items.length,
          color: '#262626',
        },
        {
          label: '启用中',
          value: activeTotal ?? items.filter((item) => item.enabled).length,
          color: '#52c41a',
          prefix: <CheckCircleOutlined style={{ fontSize: 14 }} />,
        },
        {
          label: '已停用',
          value: disabledTotal ?? items.filter((item) => !item.enabled).length,
          color: '#8c8c8c',
          prefix: <CloseCircleOutlined style={{ fontSize: 14 }} />,
        },
        ...extraStats,
      ];

  return (
    <StatCardGrid
      pending={pending}
      items={stats.map((stat, index) => ({
        key: stat.label || String(index),
        title: stat.label,
        value: stat.value,
        prefix: stat.prefix,
        valueColor: stat.color,
      }))}
    />
  );
}
