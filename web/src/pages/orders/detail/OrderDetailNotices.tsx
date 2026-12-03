import { Alert, Button } from 'antd';
import type { OrderDetailApp } from './types';
import type { OrderDetailExternalSync } from './useOrderDetailExternalSync';

type Props = {
  isSea: boolean;
  refreshing: boolean;
  changed: boolean;
  seaSave: OrderDetailExternalSync['seaSave'];
  onRefresh: () => void;
  message: OrderDetailApp['message'];
};

export function OrderDetailNotices({
  isSea,
  refreshing,
  changed,
  seaSave,
  onRefresh,
  message,
}: Props) {
  return (
    <>
      {changed ? (
        <Alert
          style={{ marginBottom: 12 }}
          type="warning"
          showIcon
          title="这个订单已经发生变动，请重新刷新。"
          action={
            <Button
              disabled={seaSave.frozen || refreshing}
              loading={refreshing}
              onClick={onRefresh}
            >
              刷新
            </Button>
          }
        />
      ) : null}
      {isSea &&
      (seaSave.status === 'unknown' || seaSave.status === 'refresh') ? (
        <Alert
          style={{ marginBottom: 12 }}
          type="warning"
          showIcon
          title={
            seaSave.status === 'refresh'
              ? '订单已保存，最新数据读取失败'
              : '保存结果尚未确认，输入已保留'
          }
          action={
            <Button
              onClick={async () => {
                try {
                  if (await seaSave.submit()) message.success('订单数据已同步');
                } catch (error) {
                  message.error(
                    error instanceof Error ? error.message : '重试失败',
                  );
                }
              }}
            >
              {seaSave.status === 'refresh' ? '重试读取' : '重试保存'}
            </Button>
          }
        />
      ) : null}
    </>
  );
}
