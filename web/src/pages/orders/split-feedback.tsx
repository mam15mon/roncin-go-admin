import { Alert, Button, Space, Tag, Typography } from 'antd';
import { AsyncPopconfirm, StickyFooterBar } from '@/components/ui';
import { history } from '@/router/history';
import { getErrorMessage } from './splitUtils';
import type { OrderBusinessWritePolicy } from './use-order-lock-state';

const { Text } = Typography;

export function SplitBaselineNotices({
  contextError,
  baselineNeedsRefresh,
  cargoChanged,
  lockWritePolicy,
  handleRefresh,
  refreshLockState,
}: {
  contextError: Error | null;
  baselineNeedsRefresh: boolean;
  cargoChanged: boolean;
  lockWritePolicy: OrderBusinessWritePolicy;
  handleRefresh: () => void;
  refreshLockState: () => Promise<API.OrderLockStateData | null>;
}) {
  return (
    <>
      {contextError && (
        <Alert
          type="error"
          showIcon
          title="拆票数据加载失败"
          description={getErrorMessage(contextError, '请重新加载拆票数据')}
          style={{ marginBottom: 16 }}
        />
      )}
      {baselineNeedsRefresh && (
        <Alert
          type="warning"
          showIcon
          title="拆票数据需要刷新"
          description={
            cargoChanged
              ? '实际货物明细已更新，请刷新拆票数据后重新确认分配。当前编辑暂时保留，刷新前不能执行拆票。'
              : '这个订单已经发生变动，请重新刷新。当前拆票编辑暂时保留，刷新后请重新确认分配。'
          }
          action={<Button onClick={handleRefresh}>刷新拆票数据</Button>}
          style={{ marginBottom: 16 }}
        />
      )}
      {lockWritePolicy.disabled && (
        <Alert
          type={
            lockWritePolicy.reason?.includes('已锁定') ? 'warning' : 'error'
          }
          showIcon
          title="拆票操作当前不可用"
          description={lockWritePolicy.reason}
          action={
            <Button size="small" onClick={() => void refreshLockState()}>
              重试锁状态
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}
    </>
  );
}

export function SplitCargoNotice({
  hasCargo,
  canRecordCargo,
  locked,
  onRecordCargo,
}: {
  hasCargo: boolean;
  canRecordCargo: boolean;
  locked: boolean;
  onRecordCargo: () => void;
}) {
  return (
    <Alert
      type={hasCargo ? 'info' : 'warning'}
      showIcon
      title={
        hasCargo ? '拆票按实际货物明细分配' : '尚未登记可分配的实际货物明细'
      }
      description={
        <>
          拆票以实际货物明细的件数、毛重和体积为守恒依据；委托件重尺和实际箱记录不会自动生成货物明细。请先登记实际货物，再刷新拆票数据并分配到原票和新票。
          {!canRecordCargo && (
            <div>当前没有实际货物录入权限，请联系有权限的操作人员补录。</div>
          )}
        </>
      }
      action={
        <Button disabled={!canRecordCargo || locked} onClick={onRecordCargo}>
          录入实际货物
        </Button>
      }
    />
  );
}

export function SplitSubmitBar({
  orderId,
  resultCount,
  previewData,
  submitting,
  canExecuteSplit,
  handleExecuteSplit,
}: {
  orderId: string;
  resultCount: number;
  previewData: API.SeaOrderSplitPreviewData | null;
  submitting: boolean;
  canExecuteSplit: boolean;
  handleExecuteSplit: () => Promise<false | undefined>;
}) {
  return (
    <StickyFooterBar
      info={
        <Space size="large">
          <Text strong>拆票规划：{resultCount} 票</Text>
          <Text type="secondary">
            分配进度：{previewData?.allocated?.packageCount ?? 0} /{' '}
            {previewData?.baseline?.packageCount ?? 0} 件
          </Text>
          {canExecuteSplit ? (
            <Tag color="success">守恒验证通过</Tag>
          ) : (
            <Tag color="error">等待满足守恒条件</Tag>
          )}
        </Space>
      }
    >
      <Button onClick={() => history.push(`/orders/sea-export/${orderId}`)}>
        返回订单
      </Button>
      <AsyncPopconfirm
        title="确认提交拆票"
        description="拆票将原子锁定订单、分批移转货物、分单与费用并创建新订单。确定提交执行？"
        okText="确认执行"
        cancelText="取消"
        onConfirm={handleExecuteSplit}
        disabled={!canExecuteSplit}
      >
        <Button type="primary" loading={submitting} disabled={!canExecuteSplit}>
          确认执行拆票
        </Button>
      </AsyncPopconfirm>
    </StickyFooterBar>
  );
}
