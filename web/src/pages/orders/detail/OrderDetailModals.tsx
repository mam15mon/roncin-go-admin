import AbnormalCasePanel from '../abnormal-case-panel';
import AttachmentModal from '../components/dialogs/AttachmentModal';
import type { OrderDetailFeaturesContext } from '../order-kinds/types';
import ReleasePodPanel from '../release-pod-panel';
import type { OrderBusinessWritePolicy } from '../use-order-lock-state';
import type { OrderDetailModalRefs } from './types';

type Props = {
  panels: OrderDetailModalRefs;
  orderFormIdentity?: string;
  draftScope?: string;
  canOrder: OrderDetailFeaturesContext['canOrder'];
  canOperateOrderWorkspace: boolean;
  lockWritePolicy: OrderBusinessWritePolicy;
};

export function OrderDetailModals({
  panels: { releasePodPanelRef, abnormalCasePanelRef, attachmentModalRef },
  orderFormIdentity,
  draftScope,
  canOrder,
  canOperateOrderWorkspace,
  lockWritePolicy,
}: Props) {
  const businessWritesDisabled = lockWritePolicy.disabled;
  return (
    <>
      {canOrder('attachment.read') && (
        <AttachmentModal
          key={`${orderFormIdentity}:${draftScope}:attachments`}
          ref={attachmentModalRef}
          canRegister={
            canOperateOrderWorkspace &&
            !businessWritesDisabled &&
            canOrder('attachment.register')
          }
        />
      )}
      <ReleasePodPanel
        ref={releasePodPanelRef}
        canManage={!businessWritesDisabled && canOrder('release_pod.create')}
      />
      <AbnormalCasePanel
        ref={abnormalCasePanelRef}
        key={`${orderFormIdentity}:abnormal`}
        canRead={canOrder('abnormal_case.read')}
        canCreate={canOrder('abnormal_case.create')}
        canResolve={canOrder('abnormal_case.resolve')}
        canDelete={canOrder('abnormal_case.delete')}
        businessWriteBlockedReason={
          businessWritesDisabled ? lockWritePolicy.reason : undefined
        }
      />
    </>
  );
}
