import { PictureOutlined } from '@ant-design/icons';
import { Card, Progress, Tag } from 'antd';
import { formatStorageSize } from '../resourceConstants';

type ImageStorageCardProps = {
  capabilities?: API.GetEnterpriseResourceCapabilitiesResponse;
};

/** 图片管理页签顶部的组织图片存储空间用量展示卡片。 */
export default function ImageStorageCard({
  capabilities,
}: ImageStorageCardProps) {
  const quota = Number(capabilities?.imageStorageQuotaBytes) || 0;
  const used = Number(capabilities?.imageUsedStorageBytes) || 0;
  const percent = quota > 0 ? (used / quota) * 100 : 0;
  const color =
    percent >= 95 ? '#ff4d4f' : percent >= 80 ? '#faad14' : '#1677ff';

  return (
    <Card
      styles={{ body: { padding: '12px 16px' } }}
      style={{
        marginBottom: 12,
        borderRadius: 8,
        border: '1px solid #f0f0f0',
        background: '#fff',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px 24px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            whiteSpace: 'nowrap',
            fontWeight: 500,
          }}
        >
          <PictureOutlined style={{ color: '#1677ff', fontSize: 18 }} />
          组织图片存储空间
        </div>
        {quota > 0 ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flex: '1 1 300px',
              flexWrap: 'wrap',
              gap: '4px 16px',
              minWidth: 0,
            }}
          >
            <Progress
              percent={Math.min(percent, 100)}
              showInfo={false}
              strokeColor={color}
              style={{ flex: '1 1 160px', minWidth: 100 }}
            />
            <span style={{ whiteSpace: 'nowrap' }}>
              {formatStorageSize(capabilities?.imageUsedStorageBytes)} /{' '}
              {formatStorageSize(capabilities?.imageStorageQuotaBytes)}（
              {percent.toFixed(2)}%）
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>
              已用 {formatStorageSize(capabilities?.imageUsedStorageBytes)}
            </span>
            <Tag>不限额</Tag>
          </div>
        )}
      </div>
    </Card>
  );
}
