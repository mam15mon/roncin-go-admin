import { PageContainer } from '@ant-design/pro-components';
import { Button, Card, Empty, Result, Skeleton } from 'antd';
import { SectionCard } from '@/components/ui';
import { TradeDirection } from '@/enums.generated';
import { history } from '@/router/history';
import OrderPageHeader from '../components/OrderPageHeader';
import type { OrderDetailData, OrderDetailTarget } from './types';

type Props = {
  kind?: string;
  target: OrderDetailTarget;
  canAccessPage: boolean;
  data: OrderDetailData;
};

export function OrderDetailLoadState({
  kind,
  target: { definition, orderId },
  canAccessPage,
  data: { loading, error, order, loadData },
}: Props) {
  if (!definition) {
    return (
      <div style={{ padding: 48, background: '#f5f7fa' }}>
        <Result
          status="404"
          title="业务类型不存在"
          subTitle={`未知的业务类型路径 "${kind || ''}"，请选择有效业务入口。`}
          extra={
            <Button
              type="primary"
              onClick={() => history.push('/orders/sea-export')}
            >
              返回海运出口订单
            </Button>
          }
        />
      </div>
    );
  }

  if (!canAccessPage) {
    return (
      <PageContainer title={false}>
        <Result status="403" title="无权访问此业务类型" />
      </PageContainer>
    );
  }

  // 已加载的订单刷新时保留表单实例，避免状态流转后的重查卸载未保存草稿。
  if (loading && !order) {
    // 加载态保持页面结构骨架（与 OrderFormTemplate 内置骨架一致），避免刷新时
    // 整页坍缩成孤立 spinner；页头未取到订单号时兜底「订单详情」，不暴露原始 UUID。
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="detail"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderNo={undefined}
        />
        <div style={{ padding: 'var(--roncin-content-padding-inline)' }}>
          <SectionCard title="业务与客户">
            <Skeleton active paragraph={{ rows: 3 }} />
          </SectionCard>
          <SectionCard
            title={
              definition.tradeDirection ===
              TradeDirection.TRADE_DIRECTION_IMPORT
                ? '承运与运输'
                : '订舱与运输'
            }
          >
            <Skeleton active paragraph={{ rows: 4 }} />
          </SectionCard>
        </div>
      </div>
    );
  }

  if (error && !loading && !order) {
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="detail"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderId={orderId}
          orderNo={orderId}
        />
        <div style={{ padding: 48 }}>
          <Card
            variant="borderless"
            style={{
              borderRadius: 8,
              border: '1px solid #f0f0f0',
              backgroundColor: '#ffffff',
            }}
          >
            <Result
              status="warning"
              title="加载订单详情失败"
              subTitle={
                error.message || '无法获取订单详情数据，请检查网络或重试。'
              }
              extra={
                <Button
                  type="primary"
                  onClick={() => {
                    // 查询错误由详情状态呈现，避免事件回调留下未处理的 rejection。
                    void loadData().catch(() => undefined);
                  }}
                >
                  重新加载
                </Button>
              }
            />
          </Card>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div style={{ background: '#f5f7fa' }}>
        <OrderPageHeader
          page="detail"
          orderKind={definition.kind}
          navigationTitle={definition.navigationTitle}
          orderId={orderId}
          orderNo={orderId}
        />
        <div style={{ padding: 48 }}>
          <Card
            variant="borderless"
            style={{ borderRadius: 8, textAlign: 'center', padding: 32 }}
          >
            <Empty description="未找到对应的订单档案" />
          </Card>
        </div>
      </div>
    );
  }

  return null;
}
