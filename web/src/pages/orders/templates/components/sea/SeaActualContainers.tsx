import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Space, Typography } from 'antd';
import { useRef } from 'react';
import { HintTip } from '@/components/ui';
import { ShipmentType } from '@/enums.generated';
import { orderContainerServiceListContainers } from '@/services/roncin/orderContainerService';
import { trimDecimal } from '@/utils/format';
import ContainerModal, {
  type ContainerModalRef,
} from '../../../components/dialogs/ContainerModal';
import type { OrderDetailFeaturesContext } from '../../../order-kinds/types';

/** 实际箱仅维护独占箱摘要；共享箱不混入本票总量，不触发整票表单回填。 */
export function SeaActualContainers({
  context,
  onOpenShared,
}: {
  context: OrderDetailFeaturesContext;
  onOpenShared: () => void;
}) {
  const {
    order,
    orderId,
    canOrder,
    businessWritesDisabled,
    businessWriteBlockedReason,
    containerSpecOptions,
  } = context;
  const client = useQueryClient();
  const containerModalRef = useRef<ContainerModalRef | null>(null);
  const canRead = canOrder('container.read');
  const queryKey = [
    'orders',
    'actual-containers',
    { orderId, organizationId: order.organizationId },
  ];
  const query = useQuery({
    queryKey,
    enabled: canRead && Boolean(orderId),
    queryFn: async () => {
      const response = await orderContainerServiceListContainers(
        { orderId },
        { skipErrorHandler: true },
      );
      if (
        !response ||
        response.success === false ||
        !(
          Array.isArray(response.data) ||
          (response.success === true && response.data === undefined)
        )
      )
        throw new Error('实际箱资料读取失败，请重试');
      return response.data ?? [];
    },
    meta: { silent: true },
  });
  const rows = query.data;
  const summary = rows?.reduce(
    (total, row) => ({
      packages: total.packages + (row.packageCount ?? 0),
      weight: total.weight + (row.grossWeightKg ?? 0),
      volume: total.volume + (row.volumeCbm ?? 0),
    }),
    { packages: 0, weight: 0, volume: 0 },
  );
  const supportsExclusive =
    order.shipmentType === ShipmentType.SHIPMENT_TYPE_FCL;
  const writable = !businessWritesDisabled && supportsExclusive;
  const specs = containerSpecOptions.map((option) => ({
    label: option.label,
    value: String(option.value),
  }));
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '4px 12px',
        padding: '8px 12px',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        backgroundColor: '#fafafa',
      }}
    >
      <Typography.Text strong style={{ whiteSpace: 'nowrap' }}>
        实际装箱
        <HintTip
          label="实际装箱说明"
          content={
            <>
              <div>普通独占箱用于本票整箱；跨订单共箱请进入共享箱工作台。</div>
              {!supportsExclusive && (
                <div>
                  普通独占箱仅支持整箱订单；拼箱请使用跨订单共享箱，散杂货不维护集装箱。
                </div>
              )}
              <div>共享箱单独维护，不计入以上独占箱摘要。</div>
              {businessWritesDisabled && businessWriteBlockedReason && (
                <div>{businessWriteBlockedReason}</div>
              )}
            </>
          }
        />
      </Typography.Text>
      {!canRead ? (
        <Typography.Text type="secondary">
          暂无实际箱查看权限，请联系管理员。
        </Typography.Text>
      ) : (
        <>
          {query.isError ? (
            <Space>
              <Typography.Text type="danger" role="alert">
                实际箱摘要加载失败
              </Typography.Text>
              <Button
                // 查询重试不写业务数据，审核锁仍允许读取。
                disabled={false}
                size="small"
                onClick={() => void query.refetch()}
              >
                重试
              </Button>
            </Space>
          ) : query.isPending ? (
            <Typography.Text type="secondary">正在读取实际箱…</Typography.Text>
          ) : summary ? (
            <Typography.Text>
              独占箱 {rows?.length} 箱 · {summary.packages} 件 ·{' '}
              {trimDecimal(summary.weight)} KG · {trimDecimal(summary.volume)}{' '}
              CBM
            </Typography.Text>
          ) : null}
          <Space wrap style={{ marginInlineStart: 'auto' }}>
            <Button
              // 只打开查看入口；箱写入能力由集装箱弹窗权限独立约束。
              disabled={false}
              size="small"
              onClick={() => containerModalRef.current?.open(order)}
            >
              普通实际箱
            </Button>
            <Button
              disabled={
                !order.seaMasterBill?.transportExecutionId ||
                order.shipmentType === ShipmentType.SHIPMENT_TYPE_BREAK_BULK
              }
              size="small"
              onClick={onOpenShared}
            >
              跨订单共享箱
            </Button>
          </Space>
          <ContainerModal
            ref={containerModalRef}
            canCreate={writable && canOrder('container.create')}
            canUpdate={writable && canOrder('container.update')}
            canRemove={writable && canOrder('container.delete')}
            containerSpecOptions={specs}
            containerSpecMap={Object.fromEntries(
              specs.map((option) => [option.value, option.label]),
            )}
            hideSharedEntry
            onChanged={() => {
              void client.invalidateQueries({ queryKey });
            }}
          />
        </>
      )}
    </div>
  );
}
