import { CopyOutlined, DiffOutlined, ReloadOutlined } from '@ant-design/icons';
import type { MenuProps } from 'antd';
import { history } from '@/router/history';
import OrderDetailHeader from '../components/detail/OrderDetailHeader';
import { buildOrderCopyCreatePath } from '../order-copy-context';
import type {
  OrderDetailFeatureContribution,
  OrderDetailFeaturesContext,
  OrderKindDefinition,
} from '../order-kinds/types';
import type {
  OrderDetailApp,
  OrderDetailLockState,
  OrderDetailModalRefs,
} from './types';
import type { OrderDetailFormState } from './useOrderDetailFormState';

type Props = {
  definition: OrderKindDefinition;
  orderId?: string;
  order: API.Order;
  features: OrderDetailFeatureContribution;
  form: Pick<OrderDetailFormState, 'formRef' | 'dirty' | 'resetEditableForm'>;
  panels: OrderDetailModalRefs;
  canOrder: OrderDetailFeaturesContext['canOrder'];
  hasAction: (action: number) => boolean;
  ensureBusinessWriteAllowed: () => boolean;
  onOpenDeleteDraft: () => void;
  onRefresh: () => void;
  message: OrderDetailApp['message'];
  saving: boolean;
  lock: OrderDetailLockState;
  lockStateLoading: boolean;
  businessWritesDisabled: boolean;
  businessWriteBlockedReason?: string;
  onSynchronizeLockChange: () => Promise<void>;
};

export function OrderDetailHeaderActions({
  definition,
  orderId,
  order,
  features,
  form: { dirty, formRef, resetEditableForm },
  panels: { releasePodPanelRef, abnormalCasePanelRef, attachmentModalRef },
  canOrder,
  hasAction,
  ensureBusinessWriteAllowed,
  onOpenDeleteDraft,
  onRefresh,
  message,
  saving,
  lock: { state, error, refresh },
  lockStateLoading,
  businessWritesDisabled,
  businessWriteBlockedReason,
  onSynchronizeLockChange,
}: Props) {
  const moreMenuItems: MenuProps['items'] = [
    ...(features.moreMenuItems ?? []),
    ...(orderId && canOrder('create')
      ? [
          {
            key: 'copy-order-create',
            icon: <DiffOutlined />,
            label: '复制订单新建',
            onClick: () =>
              history.push(buildOrderCopyCreatePath(definition.kind, orderId)),
          },
        ]
      : []),
    {
      key: 'copy-orderno',
      icon: <CopyOutlined />,
      label: '复制订单号',
      onClick: () => {
        if (order.orderNo) {
          navigator.clipboard.writeText(order.orderNo);
          message.success('已复制订单号');
        }
      },
    },
    {
      key: 'reload-data',
      icon: <ReloadOutlined />,
      label: '刷新',
      onClick: onRefresh,
    },
  ];
  return (
    <OrderDetailHeader
      kind={definition.kind}
      navigationTitle={definition.navigationTitle}
      orderId={orderId || ''}
      order={order}
      saving={saving}
      dirty={dirty}
      canManageFee={canOrder('fee.read')}
      canReadAttachments={canOrder('attachment.read')}
      canCreatePod={canOrder('release_pod.create')}
      canReadAbnormal={canOrder('abnormal_case.read')}
      businessMenuItems={features.actionMenuItems}
      documentMenuItems={features.documentMenuItems}
      moreMenuItems={moreMenuItems}
      hasAction={hasAction}
      onSave={() => formRef.current?.submit()}
      onReset={resetEditableForm}
      onOpenDeleteDraft={onOpenDeleteDraft}
      onOpenReleasePod={() => {
        if (ensureBusinessWriteAllowed()) {
          releasePodPanelRef.current?.open(order);
        }
      }}
      onOpenAbnormalCase={() => {
        abnormalCasePanelRef.current?.open(order);
      }}
      onOpenAttachments={() => {
        attachmentModalRef.current?.open(order);
      }}
      lockState={state}
      lockStateLoading={lockStateLoading}
      lockStateError={error}
      businessWritesDisabled={businessWritesDisabled}
      businessWriteBlockedReason={businessWriteBlockedReason}
      onRetryLockState={refresh}
      onSynchronizeLockChange={onSynchronizeLockChange}
    />
  );
}
