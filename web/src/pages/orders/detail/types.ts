import type { App } from 'antd';
import type { RefObject } from 'react';
import type { AbnormalCasePanelRef } from '../abnormal-case-panel';
import type { AttachmentModalRef } from '../components/dialogs/AttachmentModal';
import type { OrderKindDefinition } from '../order-kinds/types';
import type { ReleasePodPanelRef } from '../release-pod-panel';
import type { useOrderDetailData } from '../use-order-detail-data';
import type { useOrderLockState } from '../use-order-lock-state';

export type OrderDetailTarget = {
  orderId?: string;
  orderFormIdentity?: string;
  definition?: OrderKindDefinition;
};

export type OrderDetailData = ReturnType<typeof useOrderDetailData>;
export type OrderDetailLockState = ReturnType<typeof useOrderLockState>;
export type OrderDetailApp = ReturnType<typeof App.useApp>;

export type OrderDetailModalRefs = {
  releasePodPanelRef: RefObject<ReleasePodPanelRef | null>;
  abnormalCasePanelRef: RefObject<AbnormalCasePanelRef | null>;
  attachmentModalRef: RefObject<AttachmentModalRef | null>;
};
